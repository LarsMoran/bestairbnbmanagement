import { beforeEach, describe, expect, it, vi } from "vitest";
import { auditEvents, leads, proposals } from "@/lib/db/schema";

type LeadState = {
  id: string;
  processingAttempts: number;
  processingStatus: "analyzed" | "failed";
};

const state: LeadState = {
  id: "11111111-1111-4111-8111-111111111111",
  processingAttempts: 0,
  processingStatus: "analyzed",
};
const auditValues: Array<Record<string, unknown>> = [];

function selectionResult(table: unknown, fields: Record<string, unknown> | undefined) {
  if (table === proposals) return [];
  if (fields && "name" in fields && "description" in fields) {
    return [{ name: "Guest management", description: "Guest communication and support." }];
  }
  if (fields && "output" in fields) return [{ output: { notes: [] } }];
  if (fields && "leadId" in fields) {
    return [{
      leadId: state.id,
      contactName: "Owner",
      contactEmail: "owner@example.com",
      propertyAddress: "123 Ocean Drive",
      propertyType: "Apartment",
      bedrooms: 2,
      zoneId: "22222222-2222-4222-8222-222222222222",
      zoneName: "Coastal",
    }];
  }
  if (table === leads && fields && "id" in fields) {
    return state.processingStatus === "analyzed" && state.processingAttempts < 3
      ? [{ id: state.id }]
      : [];
  }
  return [];
}

function queryBuilder(fields?: Record<string, unknown>) {
  let table: unknown;
  const builder = {
    from(value: unknown) { table = value; return builder; },
    leftJoin() { return builder; },
    innerJoin() { return builder; },
    where() { return builder; },
    orderBy() { return builder; },
    limit() { return Promise.resolve(selectionResult(table, fields)); },
    then<TResult1 = unknown, TResult2 = never>(
      onfulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(selectionResult(table, fields)).then(onfulfilled, onrejected);
    },
  };
  return builder;
}

const fakeDatabase = {
  select: vi.fn((fields?: Record<string, unknown>) => queryBuilder(fields)),
  update: vi.fn((table: unknown) => {
    const builder = {
      set(values: Record<string, unknown>) {
        if (table === leads && values.processingStatus === "failed") {
          state.processingStatus = "failed";
        }
        return builder;
      },
      where() { return builder; },
      returning() {
        if (table === leads) {
          state.processingAttempts += 1;
          if (state.processingAttempts >= 3) state.processingStatus = "failed";
          return Promise.resolve([{
            attempt: state.processingAttempts,
            processingStatus: state.processingStatus,
          }]);
        }
        return Promise.resolve([]);
      },
    };
    return builder;
  }),
  insert: vi.fn((table: unknown) => ({
    values(value: Record<string, unknown>) {
      if (table === auditEvents) auditValues.push(value);
      return Promise.resolve();
    },
  })),
  transaction: vi.fn(async (operation: (database: Record<string, unknown>) => Promise<unknown>) =>
    operation(fakeDatabase)),
};

vi.mock("@/lib/db/client", () => ({ getDb: () => fakeDatabase }));

describe("proposal processing attempts", () => {
  beforeEach(() => {
    state.processingAttempts = 0;
    state.processingStatus = "analyzed";
    auditValues.length = 0;
    vi.clearAllMocks();
  });

  it("dead-letters a deterministic generation failure after three attempts", async () => {
    const { generateAndSyncProposal, listProposalCandidateLeadIds } = await import(
      "@/services/proposal-generation"
    );
    const copyGenerator = vi.fn().mockRejectedValue(new Error("invalid structured output"));

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await expect(generateAndSyncProposal(state.id, { copyGenerator })).rejects.toThrow(
        "invalid structured output",
      );
    }

    expect(state).toMatchObject({ processingAttempts: 3, processingStatus: "failed" });
    expect(await listProposalCandidateLeadIds()).toEqual([]);
    expect(copyGenerator).toHaveBeenCalledTimes(3);
    expect(auditValues).toHaveLength(3);
    expect(auditValues[2]).toMatchObject({ action: "ai.call_failed" });
  });

  it("rejects an ungrounded proposal without creating a Gmail draft", async () => {
    const { generateAndSyncProposal } = await import("@/services/proposal-generation");
    const createDraft = vi.fn();
    const result = await generateAndSyncProposal(state.id, {
      gmail: { createDraft, updateDraft: vi.fn() },
      copyGenerator: async () => ({
        copy: {
          subject: "Guaranteed returns",
          opening: "We guarantee 30% more revenue.",
          propertyOverview: "We prepared a management outline for your property.",
          serviceHighlights: ["We coordinate guest communication and support."],
          nextStep: "Reply to discuss the details.",
          closing: "Kind regards,\nBest Airbnb Management",
        },
        provider: "fixture",
        requestedModel: "fixture",
        model: "fixture",
        inputTokens: 0,
        outputTokens: 0,
      }),
    });

    expect(result).toEqual({ status: "skipped", reason: "grounding" });
    expect(createDraft).not.toHaveBeenCalled();
    expect(state.processingStatus).toBe("failed");
    expect(auditValues).toContainEqual(expect.objectContaining({
      action: "proposal.grounding_rejected",
    }));
  });
});
