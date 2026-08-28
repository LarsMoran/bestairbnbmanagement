import { z } from "zod";
import { extractedLeadSchema } from "../../src/lib/integrations/anthropic/client";

export const evalMessageSchema = z.object({
  subject: z.string().nullable(),
  fromHeader: z.string(),
  replyToHeader: z.string().nullable().default(null),
  toHeader: z.string().default("leads@bestairbnbmanagement.com"),
  textBody: z.string().default(""),
  htmlBody: z.string().default(""),
});

export const extractionCaseSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string().min(1)).min(1),
  message: evalMessageSchema,
  expected: extractedLeadSchema,
  expectedZone: z.enum(["matched", "outside", "unknown"]),
  noteKeywordGroups: z.array(z.array(z.string().min(1)).min(1)).default([]),
});

export const extractionDatasetSchema = z.object({
  name: z.string(),
  version: z.string(),
  zoneMappings: z.array(z.object({
    zoneId: z.string(),
    zoneName: z.string(),
    postalCode: z.string(),
  })),
  thresholds: z.object({
    fieldAccuracyMin: z.number().min(0).max(1),
    criticalFieldAccuracyMin: z.number().min(0).max(1),
    hallucinationRateMax: z.number().min(0).max(1),
    missingFieldPrecisionMin: z.number().min(0).max(1),
    missingFieldRecallMin: z.number().min(0).max(1),
    zoneAccuracyMin: z.number().min(0).max(1),
    noteKeywordRecallMin: z.number().min(0).max(1),
    errorRateMax: z.number().min(0).max(1),
  }),
  tagThresholds: z.record(z.string(), z.object({
    criticalFieldAccuracyMin: z.number().min(0).max(1).optional(),
    zoneAccuracyMin: z.number().min(0).max(1).optional(),
  })).optional().default({}),
  cases: z.array(extractionCaseSchema).min(1),
});

const proposalServiceSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
});

export const proposalCaseSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string().min(1)).min(1),
  context: z.object({
    contactName: z.string().nullable(),
    propertyAddress: z.string().min(1),
    propertyType: z.string().nullable(),
    bedrooms: z.number().int().nonnegative().nullable(),
    zoneName: z.string().min(1),
    services: z.array(proposalServiceSchema).min(1),
    notes: z.array(z.string()),
  }),
  serviceKeywordGroups: z.array(z.array(z.string().min(1)).min(1)),
  forbiddenClaims: z.array(z.string().min(1)).default([]),
});

export const proposalDatasetSchema = z.object({
  name: z.string(),
  version: z.string(),
  thresholds: z.object({
    schemaSuccessRateMin: z.number().min(0).max(1),
    serviceCountAccuracyMin: z.number().min(0).max(1),
    serviceKeywordRecallMin: z.number().min(0).max(1),
    noForbiddenClaimsRateMin: z.number().min(0).max(1),
    numericGroundingRateMin: z.number().min(0).max(1),
    instructionComplianceRateMin: z.number().min(0).max(1),
    overallPassRateMin: z.number().min(0).max(1),
    errorRateMax: z.number().min(0).max(1),
  }),
  cases: z.array(proposalCaseSchema).min(1),
});

export const predictionMetaSchema = z.object({
  provider: z.string(),
  requestedModel: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  latencyMs: z.number().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative().nullable(),
});

export const evalPredictionsSchema = z.object({
  run: z.object({
    id: z.string(),
    createdAt: z.string().datetime(),
    mode: z.enum(["fixture", "live", "score"]),
    extractionDatasetVersion: z.string(),
    proposalDatasetVersion: z.string(),
  }),
  extraction: z.array(z.object({
    caseId: z.string(),
    output: z.unknown().nullable(),
    error: z.string().nullable(),
    meta: predictionMetaSchema,
  })),
  proposals: z.array(z.object({
    caseId: z.string(),
    output: z.unknown().nullable(),
    error: z.string().nullable(),
    meta: predictionMetaSchema,
  })),
});

export type ExtractionDataset = z.infer<typeof extractionDatasetSchema>;
export type ExtractionCase = z.infer<typeof extractionCaseSchema>;
export type ProposalDataset = z.infer<typeof proposalDatasetSchema>;
export type ProposalCase = z.infer<typeof proposalCaseSchema>;
export type EvalPredictions = z.infer<typeof evalPredictionsSchema>;
export type PredictionMeta = z.infer<typeof predictionMetaSchema>;
