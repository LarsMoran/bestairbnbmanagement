import { desc, eq } from "drizzle-orm";
import {
  buildDemoFixture,
  buildDemoShowcaseCopy,
  type DemoDelivery,
  type DemoScenario,
} from "@/domain/demo-fixtures";
import { getDb } from "@/lib/db/client";
import { leads, proposals } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { parseGmailMessage, type ParsedGmailMessage } from "@/lib/integrations/google/mime";
import {
  getOrCreateMailbox,
  persistAnalyzedMessage,
  type PersistAnalyzedMessageResult,
} from "@/services/gmail-sync";
import type { LeadAnalysisResult } from "@/services/lead-analysis";
import {
  generateAndSyncProposal,
  type ProposalGenerationContext,
  type ProposalSyncResult,
} from "@/services/proposal-generation.server";

export type DemoInjectionInput = {
  scenario: DemoScenario;
  fixtureId: string;
  delivery: DemoDelivery;
};

type DemoLeadSnapshot = {
  status: "incoming" | "scheduled" | "warm" | "cold";
  processingStatus: "queued" | "parsing" | "analyzed" | "drafted" | "failed";
  coldReason: string | null;
  proposalId: string | null;
  proposalStatus: "generated" | "synced" | "edited" | "failed" | null;
};

export type DemoInjectionDependencies = {
  mailboxAddress: () => string;
  getMailbox: (email: string) => Promise<{ id: string }>;
  persist: (
    mailboxAccountId: string,
    message: ParsedGmailMessage,
    analysis: LeadAnalysisResult,
  ) => Promise<PersistAnalyzedMessageResult>;
  generateProposal: (
    leadId: string,
    options: Parameters<typeof generateAndSyncProposal>[1],
  ) => Promise<ProposalSyncResult>;
  loadLead: (leadId: string) => Promise<DemoLeadSnapshot>;
};

async function loadDemoLead(leadId: string): Promise<DemoLeadSnapshot> {
  const [row] = await getDb()
    .select({
      status: leads.status,
      processingStatus: leads.processingStatus,
      coldReason: leads.coldReason,
      proposalId: proposals.id,
      proposalStatus: proposals.status,
    })
    .from(leads)
    .leftJoin(proposals, eq(proposals.leadId, leads.id))
    .where(eq(leads.id, leadId))
    .orderBy(desc(proposals.updatedAt))
    .limit(1);

  if (!row) throw new Error("Injected demo lead could not be loaded");
  return row;
}

const defaultDependencies: DemoInjectionDependencies = {
  mailboxAddress: () => getEnv().GOOGLE_MAILBOX_ADDRESS || "demo@bestairbnbmanagement.test",
  getMailbox: getOrCreateMailbox,
  persist: persistAnalyzedMessage,
  generateProposal: generateAndSyncProposal,
  loadLead: loadDemoLead,
};

function demoCopyGenerator(context: ProposalGenerationContext) {
  return {
    copy: buildDemoShowcaseCopy(
      context.propertyAddress,
      context.services.map((service) => service.description),
    ),
    provider: "fixture",
    requestedModel: "demo-fixture-v1",
    model: "demo-fixture-v1",
    inputTokens: 0,
    outputTokens: 0,
  };
}

export async function injectDemoLead(
  input: DemoInjectionInput,
  dependencies: DemoInjectionDependencies = defaultDependencies,
) {
  const mailboxAddress = dependencies.mailboxAddress().trim().toLowerCase();
  const fixture = buildDemoFixture(input.scenario, input.fixtureId, mailboxAddress);
  const parsed = parseGmailMessage(fixture.rawMessage);
  const mailbox = await dependencies.getMailbox(mailboxAddress);
  const persisted = await dependencies.persist(mailbox.id, parsed, fixture.analysis);

  if (!persisted.analyzed) {
    return {
      status: "duplicate" as const,
      scenario: input.scenario,
      fixtureId: input.fixtureId,
      gmailMessageId: parsed.gmailMessageId,
      leadId: persisted.leadId,
      lead: await dependencies.loadLead(persisted.leadId),
      proposal: null,
    };
  }

  const proposal = await dependencies.generateProposal(persisted.leadId, {
    regenerate: true,
    delivery: input.delivery,
    copyGenerator: demoCopyGenerator,
  });

  return {
    status: "injected" as const,
    scenario: input.scenario,
    fixtureId: input.fixtureId,
    gmailMessageId: parsed.gmailMessageId,
    leadId: persisted.leadId,
    lead: await dependencies.loadLead(persisted.leadId),
    proposal,
  };
}
