import { and, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  findLeadCrossReferences,
  normalizeContactEmail,
  normalizeContactPhone,
} from "@/domain/lead-cross-reference";
import { lifecycleAfterZoneResolution } from "@/domain/zone-matching";
import { getDb } from "@/lib/db/client";
import {
  analysisRuns,
  auditEvents,
  gmailMessages,
  jobs,
  leadMessages,
  leads,
  mailboxAccounts,
  properties,
} from "@/lib/db/schema";
import { integrationReadiness } from "@/lib/env";
import { NonRetryableAIError } from "@/lib/ai/structured-output";
import { GmailGateway } from "@/lib/integrations/google/gmail";
import { parseGmailMessage, type ParsedGmailMessage } from "@/lib/integrations/google/mime";
import { analyzeLeadMessage, type LeadAnalysisResult } from "@/services/lead-analysis";
import {
  generateAndSyncProposal,
  listProposalCandidateLeadIds,
} from "@/services/proposal-generation";
import { backfillLeadZones, resolveActiveZone } from "@/services/zone-matching";

const INITIAL_SYNC_LIMIT = 50;

export type GmailSyncResult =
  | { status: "skipped"; reason: string }
  | {
      status: "completed" | "partial";
      jobId: string;
      mode: "initial" | "incremental" | "history-reset";
      discovered: number;
      processed: number;
      analyzed: number;
      backlog: number;
      zoneMatched: number;
      outsideZone: number;
      drafted: number;
      proposalSkipped: number;
      duplicates: number;
      failed: number;
    };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isExpiredHistoryId(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: number | string; response?: { status?: number } };
  return Number(candidate.code ?? candidate.response?.status) === 404;
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_NETWORK_CODES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);

function isTransientError(error: unknown): boolean {
  if (error instanceof NonRetryableAIError) return false;
  if (!error || typeof error !== "object") return false;

  const candidate = error as {
    code?: number | string;
    status?: number;
    response?: { status?: number };
    cause?: unknown;
    name?: string;
  };
  const status = Number(candidate.code ?? candidate.response?.status ?? candidate.status);
  if (RETRYABLE_HTTP_STATUSES.has(status)) return true;

  if (typeof candidate.code === "string" && RETRYABLE_NETWORK_CODES.has(candidate.code)) {
    return true;
  }

  if (candidate.name === "APIConnectionError" || candidate.name === "APIConnectionTimeoutError") {
    return true;
  }

  return candidate.cause ? isTransientError(candidate.cause) : false;
}

export async function withTransientRetries<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientError(error) || attempt >= maxAttempts) throw error;

      const delayMs = 250 * 2 ** (attempt - 1) * (0.5 + Math.random() * 0.5);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

export async function getOrCreateMailbox(email: string) {
  const database = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  await database.insert(mailboxAccounts).values({ email: normalizedEmail }).onConflictDoNothing();
  const [account] = await database
    .select()
    .from(mailboxAccounts)
    .where(eq(mailboxAccounts.email, normalizedEmail))
    .limit(1);

  if (!account) throw new Error(`Mailbox account ${normalizedEmail} could not be loaded`);
  return account;
}

function normalizedAddress(value: string): string {
  return value.trim().toLocaleLowerCase("en-US");
}

async function listUnanalyzedMessageIds(mailboxAccountId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ gmailMessageId: gmailMessages.gmailMessageId })
    .from(gmailMessages)
    .leftJoin(analysisRuns, eq(analysisRuns.gmailMessageId, gmailMessages.id))
    .where(and(eq(gmailMessages.mailboxAccountId, mailboxAccountId), isNull(analysisRuns.id)))
    .orderBy(gmailMessages.createdAt)
    .limit(INITIAL_SYNC_LIMIT);

  return rows.map((row) => row.gmailMessageId);
}

async function messageAlreadyAnalyzed(mailboxAccountId: string, gmailMessageId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: analysisRuns.id })
    .from(gmailMessages)
    .innerJoin(analysisRuns, eq(analysisRuns.gmailMessageId, gmailMessages.id))
    .where(
      and(
        eq(gmailMessages.mailboxAccountId, mailboxAccountId),
        eq(gmailMessages.gmailMessageId, gmailMessageId),
      ),
    )
    .limit(1);

  return Boolean(row);
}

function serializablePayload(message: ParsedGmailMessage): Record<string, unknown> {
  return {
    historyId: message.historyId,
    toAddress: message.toAddress,
    replyTo: message.replyTo,
    textBody: message.textBody,
    htmlBody: message.htmlBody,
    snippet: message.snippet,
    labelIds: message.labelIds,
    sizeEstimate: message.sizeEstimate,
    headers: message.headers,
  };
}

export function trustedEnvelopeContact(
  parsed: Pick<ParsedGmailMessage, "from" | "replyTo">,
  extractedEmail: string | null | undefined,
) {
  const contactEmail = normalizeContactEmail(parsed.replyTo.email ?? parsed.from.email);
  const modelEmail = normalizeContactEmail(extractedEmail);

  return {
    contactEmail,
    mismatch: modelEmail && modelEmail !== contactEmail
      ? { envelopeEmail: contactEmail, modelEmail }
      : null,
  };
}

export type PersistAnalyzedMessageResult = {
  inserted: boolean;
  analyzed: boolean;
  leadId: string;
};

export async function persistAnalyzedMessage(
  mailboxAccountId: string,
  parsed: ParsedGmailMessage,
  analysis: LeadAnalysisResult,
): Promise<PersistAnalyzedMessageResult> {
  const database = getDb();
  const extracted = analysis.extracted;
  const trustedContact = trustedEnvelopeContact(parsed, extracted.contactEmail);
  const zoneResolution = await resolveActiveZone(extracted.postalCode);

  return database.transaction(async (tx) => {
    const [insertedMessage] = await tx
      .insert(gmailMessages)
      .values({
        mailboxAccountId,
        gmailMessageId: parsed.gmailMessageId,
        gmailThreadId: parsed.gmailThreadId,
        fromAddress: trustedContact.contactEmail,
        subject: parsed.subject,
        receivedAt: parsed.receivedAt,
        rawPayload: serializablePayload(parsed),
      })
      .onConflictDoNothing()
      .returning({ id: gmailMessages.id });

    let storedMessage = insertedMessage;
    let linkedLead:
      | {
          id: string;
          contactName: string | null;
          contactEmail: string | null;
          contactPhone: string | null;
          propertyId: string | null;
          zoneId: string | null;
          status: "incoming" | "scheduled" | "warm" | "cold";
          coldReason: string | null;
        }
      | undefined;

    if (!storedMessage) {
      const [existingMessage] = await tx
        .select({
          messageId: gmailMessages.id,
          leadId: leads.id,
          contactName: leads.contactName,
          contactEmail: leads.contactEmail,
          contactPhone: leads.contactPhone,
          propertyId: leads.propertyId,
          zoneId: leads.zoneId,
          status: leads.status,
          coldReason: leads.coldReason,
        })
        .from(gmailMessages)
        .innerJoin(leadMessages, eq(leadMessages.gmailMessageId, gmailMessages.id))
        .innerJoin(leads, eq(leads.id, leadMessages.leadId))
        .where(
          and(
            eq(gmailMessages.mailboxAccountId, mailboxAccountId),
            eq(gmailMessages.gmailMessageId, parsed.gmailMessageId),
          ),
        )
        .limit(1);

      if (!existingMessage) throw new Error("Stored Gmail message is not linked to a lead");

      const [existingAnalysis] = await tx
        .select({ id: analysisRuns.id })
        .from(analysisRuns)
        .where(eq(analysisRuns.gmailMessageId, existingMessage.messageId))
        .limit(1);

      if (existingAnalysis) {
        return { inserted: false, analyzed: false, leadId: existingMessage.leadId };
      }

      storedMessage = { id: existingMessage.messageId };
      linkedLead = {
        id: existingMessage.leadId,
        contactName: existingMessage.contactName,
        contactEmail: existingMessage.contactEmail,
        contactPhone: existingMessage.contactPhone,
        propertyId: existingMessage.propertyId,
        zoneId: existingMessage.zoneId,
        status: existingMessage.status,
        coldReason: existingMessage.coldReason,
      };

      await tx
        .update(gmailMessages)
        .set({ fromAddress: trustedContact.contactEmail })
        .where(eq(gmailMessages.id, existingMessage.messageId));
    }

    let propertyId: string | null = null;
    if (extracted.propertyAddress) {
      const addressKey = normalizedAddress(extracted.propertyAddress);
      const [existingProperty] = await tx
        .select()
        .from(properties)
        .where(eq(properties.normalizedAddress, addressKey))
        .limit(1);

      if (existingProperty) {
        propertyId = existingProperty.id;
        await tx
          .update(properties)
          .set({
            displayAddress: extracted.propertyAddress,
            postalCode: zoneResolution.postalCode ?? existingProperty.postalCode,
            propertyType: extracted.propertyType ?? existingProperty.propertyType,
            bedrooms: extracted.bedrooms ?? existingProperty.bedrooms,
            updatedAt: new Date(),
          })
          .where(eq(properties.id, existingProperty.id));
      } else {
        const [createdProperty] = await tx
          .insert(properties)
          .values({
            normalizedAddress: addressKey,
            displayAddress: extracted.propertyAddress,
            postalCode: zoneResolution.postalCode,
            propertyType: extracted.propertyType,
            bedrooms: extracted.bedrooms,
            metadata: { source: "claude-extraction" },
          })
          .returning({ id: properties.id });
        propertyId = createdProperty?.id ?? null;
      }
    }

    const [threadLead] = linkedLead
      ? []
      : await tx
      .select({
        id: leads.id,
        contactName: leads.contactName,
        contactEmail: leads.contactEmail,
        contactPhone: leads.contactPhone,
        propertyId: leads.propertyId,
        zoneId: leads.zoneId,
        status: leads.status,
        coldReason: leads.coldReason,
      })
      .from(leads)
      .innerJoin(leadMessages, eq(leadMessages.leadId, leads.id))
      .innerJoin(gmailMessages, eq(gmailMessages.id, leadMessages.gmailMessageId))
      .where(
        and(
          eq(gmailMessages.mailboxAccountId, mailboxAccountId),
          eq(gmailMessages.gmailThreadId, parsed.gmailThreadId),
        ),
      )
      .orderBy(desc(leads.updatedAt))
      .limit(1);

    const crossReferenceConditions: SQL[] = [];
    const normalizedEmail = trustedContact.contactEmail;
    const normalizedPhone = normalizeContactPhone(extracted.contactPhone);
    if (normalizedEmail) {
      crossReferenceConditions.push(sql`lower(${leads.contactEmail}) = ${normalizedEmail}`);
    }
    if (normalizedPhone) {
      crossReferenceConditions.push(
        sql`regexp_replace(coalesce(${leads.contactPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
      );
    }
    if (propertyId) crossReferenceConditions.push(eq(leads.propertyId, propertyId));

    const crossReferenceCondition = or(...crossReferenceConditions);
    const relatedCandidates = crossReferenceCondition
      ? await tx
          .select({
            id: leads.id,
            contactEmail: leads.contactEmail,
            contactPhone: leads.contactPhone,
            propertyId: leads.propertyId,
          })
          .from(leads)
          .where(crossReferenceCondition)
          .orderBy(desc(leads.updatedAt))
          .limit(50)
      : [];

    // A lead represents one Gmail conversation. Identity/property matches in other
    // conversations are cross-references, not destructive merge keys.
    const existingLead = linkedLead ?? threadLead;
    let leadId: string;

    if (existingLead) {
      leadId = existingLead.id;
      const lifecycle = lifecycleAfterZoneResolution(
        existingLead.status,
        existingLead.coldReason,
        zoneResolution,
      );
      await tx
        .update(leads)
        .set({
          contactName: extracted.contactName ?? existingLead.contactName,
          contactEmail: existingLead.contactEmail ?? trustedContact.contactEmail,
          contactPhone: extracted.contactPhone ?? existingLead.contactPhone,
          propertyId: propertyId ?? existingLead.propertyId,
          zoneId:
            zoneResolution.kind === "unknown"
              ? existingLead.zoneId
              : zoneResolution.kind === "matched"
                ? zoneResolution.zoneId
                : null,
          status: lifecycle.status,
          coldReason: lifecycle.coldReason,
          processingStatus: "analyzed",
          analysisConfidence: Math.round(extracted.confidence * 100),
          updatedAt: new Date(),
        })
        .where(eq(leads.id, leadId));
    } else {
      const lifecycle = lifecycleAfterZoneResolution("incoming", null, zoneResolution);
      const [createdLead] = await tx
        .insert(leads)
        .values({
          contactName: extracted.contactName,
          contactEmail: trustedContact.contactEmail,
          contactPhone: extracted.contactPhone,
          propertyId,
          zoneId: zoneResolution.kind === "matched" ? zoneResolution.zoneId : null,
          status: lifecycle.status,
          coldReason: lifecycle.coldReason,
          processingStatus: "analyzed",
          analysisConfidence: Math.round(extracted.confidence * 100),
        })
        .returning({ id: leads.id });

      if (!createdLead) throw new Error("Lead could not be created");
      leadId = createdLead.id;
    }

    const crossReferences = findLeadCrossReferences(
      {
        id: leadId,
        contactEmail: trustedContact.contactEmail,
        contactPhone: extracted.contactPhone,
        propertyId,
      },
      relatedCandidates,
    );

    await tx.insert(leadMessages).values({ leadId, gmailMessageId: storedMessage.id }).onConflictDoNothing();
    await tx
      .insert(analysisRuns)
      .values({
        leadId,
        gmailMessageId: storedMessage.id,
        model: analysis.model,
        promptVersion: analysis.promptVersion,
        inputHash: analysis.inputHash,
        output: {
          ...extracted,
          _meta: {
            provider: analysis.provider,
            requestedModel: analysis.requestedModel,
            resolvedModel: analysis.model,
          },
        },
        inputTokens: analysis.inputTokens,
        outputTokens: analysis.outputTokens,
      })
      .onConflictDoNothing();
    await tx.insert(auditEvents).values({
      leadId,
      actor: "claude",
      action: "lead.message_analyzed",
      metadata: {
        gmailMessageId: parsed.gmailMessageId,
        gmailThreadId: parsed.gmailThreadId,
        subject: parsed.subject,
        provider: analysis.provider,
        requestedModel: analysis.requestedModel,
        model: analysis.model,
        promptVersion: analysis.promptVersion,
        confidence: extracted.confidence,
        postalCode: zoneResolution.postalCode,
        zoneResult: zoneResolution.kind,
        zoneId: zoneResolution.zoneId,
        zoneName: zoneResolution.zoneName,
        consolidatedBy: linkedLead
          ? "existing-message"
          : threadLead
            ? "thread"
            : "new-lead",
        crossReferences,
      },
    });

    if (trustedContact.mismatch) {
      await tx.insert(auditEvents).values({
        leadId,
        actor: "security",
        action: "lead.contact_mismatch",
        metadata: trustedContact.mismatch,
      });
    }

    if (crossReferences.length > 0) {
      await tx.insert(auditEvents).values({
        leadId,
        actor: "cross-reference",
        action: "lead.cross_referenced",
        metadata: { relatedLeads: crossReferences },
      });
    }

    return { inserted: Boolean(insertedMessage), analyzed: true, leadId };
  });
}

async function markJobFailed(jobId: string, message: string) {
  await getDb()
    .update(jobs)
    .set({
      status: "failed",
      lastError: message.slice(0, 4_000),
      runAfter: new Date(Date.now() + 60_000),
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, jobId));
}

export async function runGmailSync(): Promise<GmailSyncResult> {
  const readiness = integrationReadiness();

  if (!readiness.google) {
    return { status: "skipped", reason: "Google OAuth is not configured" };
  }
  if (!readiness.ai) {
    return { status: "skipped", reason: `${readiness.aiProvider} is not configured` };
  }

  const database = getDb();
  const [job] = await database
    .insert(jobs)
    .values({ type: "gmail_sync", status: "running", attempts: 1 })
    .returning({ id: jobs.id });

  if (!job) throw new Error("Gmail sync job could not be created");

  try {
    const gmail = await GmailGateway.create();
    const profile = await gmail.getProfile();
    if (!profile.emailAddress) throw new Error("Gmail profile did not return an email address");

    const account = await getOrCreateMailbox(profile.emailAddress);
    let mode: "initial" | "incremental" | "history-reset" = account.lastHistoryId ? "incremental" : "initial";
    let messageIds: string[];
    let nextHistoryId = profile.historyId ?? account.lastHistoryId;

    if (account.lastHistoryId) {
      try {
        const history = await gmail.listInboxHistory(account.lastHistoryId);
        messageIds = history.messageIds;
        nextHistoryId = history.latestHistoryId || nextHistoryId;
      } catch (error) {
        if (!isExpiredHistoryId(error)) throw error;
        mode = "history-reset";
        const inbox = await gmail.listInboxMessages(INITIAL_SYNC_LIMIT);
        messageIds = inbox.flatMap((message) => (message.id ? [message.id] : []));
      }
    } else {
      const inbox = await gmail.listInboxMessages(INITIAL_SYNC_LIMIT);
      messageIds = inbox.flatMap((message) => (message.id ? [message.id] : []));
    }

    const discovered = messageIds.length;
    const backlogMessageIds = await listUnanalyzedMessageIds(account.id);
    messageIds = [...new Set([...messageIds, ...backlogMessageIds])];

    let processed = 0;
    let analyzed = 0;
    let duplicates = 0;
    const failures: string[] = [];
    const blockingFailures: string[] = [];
    const proposalLeads = new Map<string, boolean>();

    for (const messageId of [...new Set(messageIds)]) {
      if (await messageAlreadyAnalyzed(account.id, messageId)) {
        duplicates += 1;
        continue;
      }

      let parsed: ParsedGmailMessage;
      try {
        const rawMessage = await withTransientRetries(() => gmail.getMessage(messageId));
        parsed = parseGmailMessage(rawMessage);
      } catch (error) {
        const failure = `${messageId}: ${errorMessage(error)}`;
        failures.push(failure);
        blockingFailures.push(failure);
        continue;
      }

      let analysis: LeadAnalysisResult;
      try {
        analysis = await withTransientRetries(() => analyzeLeadMessage(parsed));
      } catch (error) {
        failures.push(`${messageId}: ${errorMessage(error)}`);
        continue;
      }

      try {
        const result = await withTransientRetries(() => persistAnalyzedMessage(account.id, parsed, analysis));
        if (result.inserted) processed += 1;
        if (result.analyzed) {
          analyzed += 1;
          proposalLeads.set(result.leadId, true);
        } else {
          duplicates += 1;
        }
      } catch (error) {
        const failure = `${messageId}: ${errorMessage(error)}`;
        failures.push(failure);
        blockingFailures.push(failure);
      }
    }

    const zoneBackfill = await backfillLeadZones();
    const proposalCandidates = await listProposalCandidateLeadIds(INITIAL_SYNC_LIMIT);
    for (const leadId of proposalCandidates) {
      if (!proposalLeads.has(leadId)) proposalLeads.set(leadId, false);
    }

    let drafted = 0;
    let proposalSkipped = 0;
    for (const [leadId, regenerate] of proposalLeads) {
      try {
        const proposalResult = await generateAndSyncProposal(leadId, { gmail, regenerate });
        if (proposalResult.status === "synced") drafted += 1;
        else proposalSkipped += 1;
      } catch (error) {
        failures.push(`proposal:${leadId}: ${errorMessage(error)}`);
      }
    }

    const now = new Date();
    await database
      .update(mailboxAccounts)
      .set({
        ...(blockingFailures.length === 0 && nextHistoryId ? { lastHistoryId: nextHistoryId } : {}),
        lastSyncedAt: now,
        updatedAt: now,
      })
      .where(eq(mailboxAccounts.id, account.id));

    if (failures.length > 0) {
      await markJobFailed(job.id, failures.join("\n"));
    } else {
      await database
        .update(jobs)
        .set({ status: "completed", lastError: null, updatedAt: now })
        .where(eq(jobs.id, job.id));
    }

    return {
      status: failures.length > 0 ? "partial" : "completed",
      jobId: job.id,
      mode,
      discovered,
      processed,
      analyzed,
      backlog: backlogMessageIds.length,
      zoneMatched: zoneBackfill.matched,
      outsideZone: zoneBackfill.outside,
      drafted,
      proposalSkipped,
      duplicates,
      failed: failures.length,
    };
  } catch (error) {
    await markJobFailed(job.id, errorMessage(error));
    throw error;
  }
}
