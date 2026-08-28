import { describe, expect, it, vi } from "vitest";
import type { DemoInjectionDependencies } from "@/services/demo-injection";
import { injectDemoLead } from "@/services/demo-injection";

function dependencies() {
  const seen = new Set<string>();
  let extractedPostalCode: string | null = null;
  const generateProposal = vi.fn<DemoInjectionDependencies["generateProposal"]>(async () => ({
    status: "generated",
    proposalId: "proposal-1",
  }));

  const value: DemoInjectionDependencies = {
    mailboxAddress: () => "leads@example.com",
    getMailbox: async () => ({ id: "mailbox-1" }),
    persist: async (_mailboxId, message, analysis) => {
      extractedPostalCode = analysis.extracted.postalCode;
      const analyzed = !seen.has(message.gmailMessageId);
      seen.add(message.gmailMessageId);
      return { inserted: analyzed, analyzed, leadId: `lead-${message.gmailMessageId}` };
    },
    generateProposal,
    loadLead: async () => ({
      status: extractedPostalCode === "10001" ? "cold" : "incoming",
      processingStatus: "drafted",
      coldReason: extractedPostalCode === "10001" ? "outside_service_area" : null,
      proposalId: extractedPostalCode === "10001" ? null : "proposal-1",
      proposalStatus: extractedPostalCode === "10001" ? null : "generated",
    }),
  };

  return { value, generateProposal, getPostalCode: () => extractedPostalCode };
}

describe("demo injection workflow", () => {
  it("runs a new fixture once and treats replay as an idempotent duplicate", async () => {
    const deps = dependencies();
    const input = { scenario: "in-zone" as const, fixtureId: "same-message", delivery: "local" as const };

    const first = await injectDemoLead(input, deps.value);
    const replay = await injectDemoLead(input, deps.value);

    expect(first.status).toBe("injected");
    expect(first.lead.proposalStatus).toBe("generated");
    expect(replay.status).toBe("duplicate");
    expect(deps.generateProposal).toHaveBeenCalledTimes(1);
    expect(deps.generateProposal.mock.calls[0]?.[1]).toMatchObject({
      regenerate: true,
      delivery: "local",
    });
  });

  it("passes outside-zone fixture data into the shared persistence boundary", async () => {
    const deps = dependencies();
    deps.generateProposal.mockResolvedValueOnce({ status: "skipped", reason: "missing zone" });

    const result = await injectDemoLead(
      { scenario: "outside-zone", fixtureId: "outside", delivery: "local" },
      deps.value,
    );

    expect(deps.getPostalCode()).toBe("10001");
    expect(result.lead.status).toBe("cold");
    expect(result.lead.coldReason).toBe("outside_service_area");
    expect(result.proposal).toEqual({ status: "skipped", reason: "missing zone" });
  });
});
