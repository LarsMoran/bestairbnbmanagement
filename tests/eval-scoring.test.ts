import { describe, expect, it } from "vitest";
import {
  extractionDatasetSchema,
  proposalDatasetSchema,
  type EvalPredictions,
  type PredictionMeta,
} from "../evals/lib/schemas";
import { scoreExtraction, scoreProposals } from "../evals/lib/scoring";

const meta: PredictionMeta = {
  provider: "fixture",
  requestedModel: "fixture",
  model: "fixture",
  promptVersion: "test",
  latencyMs: 10,
  inputTokens: 100,
  outputTokens: 50,
  estimatedCostUsd: 0.001,
};

const expectedLead = {
  contactName: "Alex Owner",
  contactEmail: "alex@example.com",
  contactPhone: null,
  propertyAddress: "1 Ocean Drive, Beverly Hills, CA 90210",
  postalCode: "90210",
  propertyType: "House",
  bedrooms: 2,
  notes: ["The property is furnished."],
  missingFields: ["contactPhone"],
  confidence: 1,
};

const extractionDataset = extractionDatasetSchema.parse({
  name: "test",
  version: "v1",
  zoneMappings: [{ zoneId: "zone-1", zoneName: "LA", postalCode: "90210" }],
  thresholds: {
    fieldAccuracyMin: 0.8,
    criticalFieldAccuracyMin: 0.8,
    hallucinationRateMax: 0.1,
    missingFieldPrecisionMin: 0.8,
    missingFieldRecallMin: 0.8,
    zoneAccuracyMin: 0.8,
    noteKeywordRecallMin: 0.8,
    errorRateMax: 0,
  },
  cases: [{
    id: "lead-1",
    description: "test",
    tags: ["happy-path"],
    message: { subject: "Lead", fromHeader: "Alex <alex@example.com>", textBody: "Body" },
    expected: expectedLead,
    expectedZone: "matched",
    noteKeywordGroups: [["furnished"]],
  }],
});

const proposalDataset = proposalDatasetSchema.parse({
  name: "test",
  version: "v1",
  thresholds: {
    schemaSuccessRateMin: 1,
    serviceCountAccuracyMin: 1,
    serviceKeywordRecallMin: 1,
    noForbiddenClaimsRateMin: 1,
    numericGroundingRateMin: 1,
    instructionComplianceRateMin: 1,
    overallPassRateMin: 1,
    errorRateMax: 0,
  },
  cases: [{
    id: "proposal-1",
    description: "test",
    tags: ["happy-path"],
    context: {
      contactName: "Alex",
      propertyAddress: "1 Ocean Drive, Beverly Hills, CA 90210",
      propertyType: "House",
      bedrooms: 2,
      zoneName: "LA",
      services: [{ name: "Guest support", description: "Guest messaging and issue resolution." }],
      notes: [],
    },
    serviceKeywordGroups: [["guest", "messaging"]],
    forbiddenClaims: ["guaranteed revenue"],
  }],
});

function predictions(extractionOutput: unknown, proposalOutput: unknown): EvalPredictions {
  return {
    run: {
      id: "test",
      createdAt: "2026-08-27T00:00:00.000Z",
      mode: "fixture",
      extractionDatasetVersion: "v1",
      proposalDatasetVersion: "v1",
    },
    extraction: [{ caseId: "lead-1", output: extractionOutput, error: null, meta }],
    proposals: [{ caseId: "proposal-1", output: proposalOutput, error: null, meta }],
  };
}

describe("AI eval scoring", () => {
  it("gives perfect scores to grounded golden outputs", () => {
    const result = predictions(expectedLead, {
      subject: "A plan for 1 Ocean Drive",
      opening: "Thank you for sharing your property details.",
      propertyOverview: "We prepared an initial outline for your house.",
      serviceHighlights: ["Guest messaging and issue resolution."],
      nextStep: "Reply with a convenient time to discuss next steps.",
      closing: "Kind regards,\nBest Airbnb Management",
    });

    expect(scoreExtraction(extractionDataset, result.extraction).metrics).toMatchObject({
      fieldAccuracy: 1,
      hallucinationRate: 0,
      zoneAccuracy: 1,
      errorRate: 0,
    });
    expect(scoreProposals(proposalDataset, result.proposals).metrics).toMatchObject({
      schemaSuccessRate: 1,
      overallPassRate: 1,
      errorRate: 0,
    });
  });

  it("detects hallucinated extraction fields and downstream zone errors", () => {
    const badLead = {
      ...expectedLead,
      contactPhone: "+1 555 000 0000",
      postalCode: "10001",
      missingFields: [],
      confidence: 0.99,
    };
    const score = scoreExtraction(extractionDataset, predictions(badLead, null).extraction);

    expect(score.metrics.hallucinationRate).toBeGreaterThan(0);
    expect(score.metrics.zoneAccuracy).toBe(0);
    expect(score.metrics.missingFieldRecall).toBe(0);
    expect(score.metrics.confidenceBrierScore).toBeGreaterThan(0);
  });

  it("rejects unsupported proposal claims, numbers, greetings, and service mismatch", () => {
    const badProposal = {
      subject: "Guaranteed plan",
      opening: "Hello Alex, we guarantee results.",
      propertyOverview: "You will earn 500 dollars every week.",
      serviceHighlights: [],
      nextStep: "Your appointment is scheduled.",
      closing: "Regards",
    };
    const score = scoreProposals(proposalDataset, predictions(null, badProposal).proposals);

    expect(score.metrics.serviceCountAccuracy).toBe(0);
    expect(score.metrics.noForbiddenClaimsRate).toBe(0);
    expect(score.metrics.numericGroundingRate).toBe(0);
    expect(score.metrics.instructionComplianceRate).toBe(0);
    expect(score.metrics.overallPassRate).toBe(0);
  });
});
