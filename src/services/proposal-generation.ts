import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import {
  normalizeEmailSubject,
  renderEditedProposalHtml,
  renderShowcaseProposal,
  type ProposalRenderContext,
} from "@/domain/proposal";
import { checkProposalGrounding } from "@/domain/proposal-guardrails";
import {
  generateProposalCopy,
  SHOWCASE_PROMPT_VERSION,
  type ProposalGeneration,
} from "@/lib/ai/proposal-copy";
import { getDb } from "@/lib/db/client";
import {
  analysisRuns,
  auditEvents,
  leads,
  properties,
  proposals,
  services,
  zoneServices,
  zones,
} from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { GmailGateway, type DraftInput } from "@/lib/integrations/google/gmail";

export { buildProposalGenerationInput, SHOWCASE_PROMPT_VERSION } from "@/lib/ai/proposal-copy";

export type ProposalGenerationContext = ProposalRenderContext & {
  leadId: string;
  contactEmail: string;
  notes: string[];
};

export type ProposalCopyGenerator = (
  context: ProposalGenerationContext,
) => ProposalGeneration | Promise<ProposalGeneration>;

type DraftGateway = Pick<GmailGateway, "createDraft" | "updateDraft">;

export const MAX_PROCESSING_ATTEMPTS = 3;

export type ProposalSyncResult =
  | { status: "synced"; proposalId: string; gmailDraftId: string }
  | { status: "generated"; proposalId: string }
  | { status: "skipped"; reason: string };

export class ProposalNotFoundError extends Error {
  constructor() {
    super("Proposal not found");
    this.name = "ProposalNotFoundError";
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function googleStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { code?: number | string; response?: { status?: number } };
  const status = Number(candidate.code ?? candidate.response?.status);
  return Number.isFinite(status) ? status : null;
}

function configuredProposalModel() {
  const env = getEnv();
  return env.AI_PROVIDER === "openrouter"
    ? { provider: "openrouter", requestedModel: env.OPENROUTER_MODEL }
    : { provider: "anthropic", requestedModel: env.ANTHROPIC_MODEL };
}

async function recordProposalGenerationFailure(leadId: string, error: unknown) {
  const database = getDb();
  const [updatedLead] = await database
    .update(leads)
    .set({
      processingAttempts: sql`${leads.processingAttempts} + 1`,
      processingStatus: sql`case
        when ${leads.processingAttempts} + 1 >= ${MAX_PROCESSING_ATTEMPTS}
          then 'failed'::processing_status
        else ${leads.processingStatus}
      end`,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId))
    .returning({
      attempt: leads.processingAttempts,
      processingStatus: leads.processingStatus,
    });

  const model = configuredProposalModel();
  await database.insert(auditEvents).values({
    leadId,
    actor: "ai",
    action: "ai.call_failed",
    metadata: {
      ...model,
      promptVersion: SHOWCASE_PROMPT_VERSION,
      attempt: updatedLead?.attempt ?? null,
      processingStatus: updatedLead?.processingStatus ?? null,
      error: error instanceof Error ? error.message.slice(0, 1_000) : String(error).slice(0, 1_000),
    },
  });
}

async function loadProposalContext(leadId: string): Promise<ProposalGenerationContext | null> {
  const database = getDb();
  const [lead] = await database
    .select({
      leadId: leads.id,
      contactName: leads.contactName,
      contactEmail: leads.contactEmail,
      propertyAddress: properties.displayAddress,
      propertyType: properties.propertyType,
      bedrooms: properties.bedrooms,
      zoneId: zones.id,
      zoneName: zones.name,
    })
    .from(leads)
    .leftJoin(properties, eq(properties.id, leads.propertyId))
    .leftJoin(zones, eq(zones.id, leads.zoneId))
    .where(eq(leads.id, leadId))
    .limit(1);

  if (!lead?.contactEmail || !lead.propertyAddress || !lead.zoneId || !lead.zoneName) return null;

  const [availableServices, latestAnalysis] = await Promise.all([
    database
      .select({ name: services.name, description: services.description })
      .from(zoneServices)
      .innerJoin(services, eq(services.id, zoneServices.serviceId))
      .where(and(eq(zoneServices.zoneId, lead.zoneId), eq(services.active, true)))
      .orderBy(services.name),
    database
      .select({ output: analysisRuns.output })
      .from(analysisRuns)
      .where(eq(analysisRuns.leadId, leadId))
      .orderBy(desc(analysisRuns.createdAt))
      .limit(1),
  ]);
  if (availableServices.length === 0) return null;

  return {
    leadId: lead.leadId,
    contactName: lead.contactName,
    contactEmail: lead.contactEmail,
    propertyAddress: lead.propertyAddress,
    propertyType: lead.propertyType,
    bedrooms: lead.bedrooms,
    zoneName: lead.zoneName,
    services: availableServices,
    notes: stringArray(latestAnalysis[0]?.output.notes),
  };
}

async function syncGmailDraft(gmail: DraftGateway, draftId: string | null, input: DraftInput) {
  if (draftId) {
    try {
      const updated = await gmail.updateDraft(draftId, input);
      return updated.id ?? draftId;
    } catch (error) {
      if (googleStatus(error) !== 404) throw error;
    }
  }

  const created = await gmail.createDraft(input);
  if (!created.id) throw new Error("Gmail did not return a draft id");
  return created.id;
}

export async function generateAndSyncProposal(
  leadId: string,
  options: {
    gmail?: DraftGateway;
    regenerate?: boolean;
    delivery?: "gmail" | "local";
    copyGenerator?: ProposalCopyGenerator;
  } = {},
): Promise<ProposalSyncResult> {
  const database = getDb();
  const [existing] = await database
    .select()
    .from(proposals)
    .where(eq(proposals.leadId, leadId))
    .orderBy(desc(proposals.updatedAt))
    .limit(1);

  if (existing?.status === "edited") {
    await database
      .update(leads)
      .set({ processingStatus: "drafted", updatedAt: new Date() })
      .where(eq(leads.id, leadId));
    return { status: "skipped", reason: "operator-edited" };
  }

  const context = await loadProposalContext(leadId);
  if (!context) {
    return { status: "skipped", reason: "missing recipient, property, zone, or active services" };
  }

  let proposal = existing;
  if (!proposal || options.regenerate || proposal.status === "synced") {
    let generation: ProposalGeneration;
    try {
      generation = await (options.copyGenerator ?? generateProposalCopy)(context);
    } catch (error) {
      await recordProposalGenerationFailure(leadId, error);
      throw error;
    }
    const grounding = checkProposalGrounding(generation.copy, context);
    if (!grounding.ok) {
      await database.transaction(async (tx) => {
        await tx
          .update(leads)
          .set({ processingStatus: "failed", updatedAt: new Date() })
          .where(eq(leads.id, leadId));
        await tx.insert(auditEvents).values({
          leadId,
          actor: "security",
          action: "proposal.grounding_rejected",
          metadata: {
            violations: grounding.violations,
            provider: generation.provider,
            requestedModel: generation.requestedModel,
            model: generation.model,
            promptVersion: SHOWCASE_PROMPT_VERSION,
          },
        });
      });
      return { status: "skipped", reason: "grounding" };
    }
    const rendered = renderShowcaseProposal(generation.copy, context);

    if (proposal) {
      const [updated] = await database
        .update(proposals)
        .set({
          ...rendered,
          version: sql`${proposals.version} + 1`,
          status: "generated",
          updatedAt: new Date(),
        })
        .where(eq(proposals.id, proposal.id))
        .returning();
      proposal = updated;
    } else {
      const [created] = await database
        .insert(proposals)
        .values({ leadId, ...rendered, status: "generated" })
        .returning();
      proposal = created;
    }

    if (!proposal) throw new Error("Proposal could not be persisted");

    await database.insert(auditEvents).values({
      leadId,
      actor: "ai",
      action: "proposal.generated",
      metadata: {
        proposalId: proposal.id,
        promptVersion: SHOWCASE_PROMPT_VERSION,
        provider: generation.provider,
        requestedModel: generation.requestedModel,
        model: generation.model,
        inputTokens: generation.inputTokens,
        outputTokens: generation.outputTokens,
        serviceCount: context.services.length,
      },
    });
    await database
      .update(leads)
      .set({ processingAttempts: 0, updatedAt: new Date() })
      .where(eq(leads.id, leadId));
  }

  if (!proposal) throw new Error("Proposal could not be loaded");

  if (options.delivery === "local") {
    const now = new Date();
    await database.transaction(async (tx) => {
      await tx
        .update(leads)
        .set({ processingStatus: "drafted", updatedAt: now })
        .where(eq(leads.id, leadId));
      await tx.insert(auditEvents).values({
        leadId,
        actor: "demo",
        action: "proposal.local_preview_ready",
        metadata: { proposalId: proposal.id },
      });
    });
    return { status: "generated", proposalId: proposal.id };
  }

  const gmail = options.gmail ?? (await GmailGateway.create());
  try {
    const gmailDraftId = await syncGmailDraft(gmail, proposal.gmailDraftId, {
      to: context.contactEmail,
      subject: proposal.subject,
      html: proposal.htmlBody,
      text: proposal.textBody,
    });
    const now = new Date();

    await database.transaction(async (tx) => {
      await tx
        .update(proposals)
        .set({ gmailDraftId, status: "synced", updatedAt: now })
        .where(eq(proposals.id, proposal.id));
      await tx
        .update(leads)
        .set({ processingStatus: "drafted", updatedAt: now })
        .where(eq(leads.id, leadId));
      await tx.insert(auditEvents).values({
        leadId,
        actor: "gmail",
        action: "proposal.gmail_draft_synced",
        metadata: { proposalId: proposal.id, gmailDraftId },
      });
    });

    return { status: "synced", proposalId: proposal.id, gmailDraftId };
  } catch (error) {
    await database.transaction(async (tx) => {
      await tx
        .update(proposals)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(proposals.id, proposal.id));
      await tx.insert(auditEvents).values({
        leadId,
        actor: "gmail",
        action: "proposal.gmail_draft_failed",
        metadata: {
          proposalId: proposal.id,
          error: error instanceof Error ? error.message.slice(0, 1_000) : String(error).slice(0, 1_000),
        },
      });
    });
    throw error;
  }
}

export async function listProposalCandidateLeadIds(limit = 50): Promise<string[]> {
  const rows = await getDb()
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.processingStatus, "analyzed"),
        lt(leads.processingAttempts, MAX_PROCESSING_ATTEMPTS),
        isNotNull(leads.contactEmail),
        isNotNull(leads.propertyId),
        isNotNull(leads.zoneId),
      ),
    )
    .orderBy(desc(leads.updatedAt))
    .limit(limit);

  return rows.map((row) => row.id);
}

export async function getProposalForReview(proposalId: string) {
  const [proposal] = await getDb()
    .select({
      id: proposals.id,
      recipient: leads.contactEmail,
      subject: proposals.subject,
      htmlBody: proposals.htmlBody,
      textBody: proposals.textBody,
      status: proposals.status,
      version: proposals.version,
      updatedAt: proposals.updatedAt,
    })
    .from(proposals)
    .innerJoin(leads, eq(leads.id, proposals.leadId))
    .where(eq(proposals.id, proposalId))
    .limit(1);

  if (!proposal) throw new ProposalNotFoundError();
  return { ...proposal, updatedAt: proposal.updatedAt.toISOString() };
}

export async function editAndSyncProposal(
  proposalId: string,
  input: { subject: string; textBody: string },
) {
  const database = getDb();
  const [proposal] = await database
    .select({
      id: proposals.id,
      leadId: proposals.leadId,
      gmailDraftId: proposals.gmailDraftId,
      recipient: leads.contactEmail,
    })
    .from(proposals)
    .innerJoin(leads, eq(leads.id, proposals.leadId))
    .where(eq(proposals.id, proposalId))
    .limit(1);

  if (!proposal) throw new ProposalNotFoundError();
  if (!proposal.recipient) throw new Error("Lead does not have a recipient email address");

  const subject = normalizeEmailSubject(input.subject);
  const textBody = input.textBody.trim();
  const htmlBody = renderEditedProposalHtml(textBody);
  const gmail = await GmailGateway.create();
  const gmailDraftId = await syncGmailDraft(gmail, proposal.gmailDraftId, {
    to: proposal.recipient,
    subject,
    html: htmlBody,
    text: textBody,
  });
  const now = new Date();

  await database.transaction(async (tx) => {
    await tx
      .update(proposals)
      .set({
        subject,
        htmlBody,
        textBody,
        gmailDraftId,
        version: sql`${proposals.version} + 1`,
        status: "edited",
        updatedAt: now,
      })
      .where(eq(proposals.id, proposalId));
    await tx
      .update(leads)
      .set({ processingStatus: "drafted", updatedAt: now })
      .where(eq(leads.id, proposal.leadId));
    await tx.insert(auditEvents).values({
      leadId: proposal.leadId,
      actor: "operator",
      action: "proposal.edited",
      metadata: { proposalId, gmailDraftId },
    });
  });

  return getProposalForReview(proposalId);
}
