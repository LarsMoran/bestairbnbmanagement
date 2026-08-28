import { extractedLeadSchema, type ExtractedLead } from "../../src/lib/integrations/anthropic/client";
import { showcaseCopySchema } from "../../src/lib/ai/proposal-copy";
import { resolveZoneFromMappings } from "../../src/domain/zone-matching";
import type {
  EvalPredictions,
  ExtractionCase,
  ExtractionDataset,
  PredictionMeta,
  ProposalCase,
  ProposalDataset,
} from "./schemas";

const scalarFields = [
  "contactName",
  "contactEmail",
  "contactPhone",
  "propertyAddress",
  "postalCode",
  "propertyType",
  "bedrooms",
] as const;
const criticalFields = ["contactEmail", "propertyAddress", "postalCode"] as const;
const defaultForbiddenClaims = [
  "guarantee",
  "guaranteed",
  "already scheduled",
  "appointment is scheduled",
  "no fees",
  "free of charge",
];

type ScalarField = (typeof scalarFields)[number];

function round(value: number): number {
  return Number(value.toFixed(4));
}

function ratio(numerator: number, denominator: number, emptyValue = 1): number {
  return denominator === 0 ? emptyValue : numerator / denominator;
}

function normalizeText(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function normalizeField(field: ScalarField, value: string | number | null): string | number | null {
  if (value === null) return null;
  if (typeof value === "number") return value;
  if (field === "contactEmail") return value.trim().toLowerCase();
  if (field === "contactPhone") return value.replace(/\D/g, "");
  if (field === "postalCode") return value.toUpperCase().replace(/\s/g, "");
  if (field === "propertyType") {
    const normalized = normalizeText(value);
    const aliases: Array<[string[], string]> = [
      [["single family", "house", "home"], "house"],
      [["apartment", "flat"], "apartment"],
      [["condominium", "condo"], "condo"],
      [["townhouse", "townhome"], "townhouse"],
      [["studio"], "studio"],
      [["loft"], "loft"],
      [["bungalow"], "bungalow"],
    ];
    return aliases.find(([terms]) => terms.some((term) => normalized.includes(term)))?.[1] ?? normalized;
  }
  return normalizeText(value);
}

function percentile(values: number[], quantile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1)] ?? 0;
}

function aggregateMeta(meta: PredictionMeta[]) {
  const costs = meta.map((value) => value.estimatedCostUsd).filter((value): value is number => value !== null);
  return {
    averageLatencyMs: round(ratio(meta.reduce((sum, value) => sum + value.latencyMs, 0), meta.length, 0)),
    p95LatencyMs: round(percentile(meta.map((value) => value.latencyMs), 0.95)),
    inputTokens: meta.reduce((sum, value) => sum + value.inputTokens, 0),
    outputTokens: meta.reduce((sum, value) => sum + value.outputTokens, 0),
    estimatedCostUsd: costs.length === meta.length ? round(costs.reduce((sum, value) => sum + value, 0)) : null,
  };
}

function calibrationError(points: Array<{ confidence: number; accuracy: number }>): number {
  if (points.length === 0) return 0;
  let total = 0;
  for (let bucket = 0; bucket < 5; bucket += 1) {
    const lower = bucket / 5;
    const upper = (bucket + 1) / 5;
    const values = points.filter(({ confidence }) => confidence >= lower && (bucket === 4 ? confidence <= upper : confidence < upper));
    if (values.length === 0) continue;
    const averageConfidence = ratio(values.reduce((sum, value) => sum + value.confidence, 0), values.length);
    const averageAccuracy = ratio(values.reduce((sum, value) => sum + value.accuracy, 0), values.length);
    total += (values.length / points.length) * Math.abs(averageConfidence - averageAccuracy);
  }
  return total;
}

function scoreExtractionCases(cases: ExtractionCase[], dataset: ExtractionDataset, predictions: EvalPredictions["extraction"]) {
  const predictionsById = new Map(predictions.map((prediction) => [prediction.caseId, prediction]));
  let correctFields = 0;
  let totalFields = 0;
  let correctCriticalFields = 0;
  let totalCriticalFields = 0;
  let hallucinatedFields = 0;
  let expectedNullFields = 0;
  let missingTruePositive = 0;
  let missingPredicted = 0;
  let missingExpected = 0;
  let correctZones = 0;
  let noteKeywordsFound = 0;
  let noteKeywordsExpected = 0;
  let errors = 0;
  const calibration: Array<{ confidence: number; accuracy: number }> = [];
  const details = [];

  for (const evalCase of cases) {
    const prediction = predictionsById.get(evalCase.id);
    const parsed = extractedLeadSchema.safeParse(prediction?.output);
    if (!prediction || prediction.error || !parsed.success) errors += 1;
    const output: ExtractedLead | null = parsed.success ? parsed.data : null;
    const incorrect: string[] = [];
    const hallucinated: string[] = [];
    let caseCorrect = 0;

    for (const field of scalarFields) {
      totalFields += 1;
      const expected = normalizeField(field, evalCase.expected[field]);
      const actual = output ? normalizeField(field, output[field]) : undefined;
      if (expected === actual) {
        correctFields += 1;
        caseCorrect += 1;
      } else {
        incorrect.push(field);
      }
      if (expected === null) {
        expectedNullFields += 1;
        if (actual !== null && actual !== undefined) {
          hallucinatedFields += 1;
          hallucinated.push(field);
        }
      }
      if (criticalFields.includes(field as (typeof criticalFields)[number])) {
        totalCriticalFields += 1;
        if (expected === actual) correctCriticalFields += 1;
      }
    }

    const expectedMissing = new Set(evalCase.expected.missingFields.map(normalizeText));
    const predictedMissing = new Set((output?.missingFields ?? []).map(normalizeText));
    missingExpected += expectedMissing.size;
    missingPredicted += predictedMissing.size;
    for (const field of predictedMissing) if (expectedMissing.has(field)) missingTruePositive += 1;

    const zone = resolveZoneFromMappings(output?.postalCode ?? null, dataset.zoneMappings).kind;
    if (zone === evalCase.expectedZone) correctZones += 1;

    const notes = normalizeText((output?.notes ?? []).join(" "));
    let caseNoteMatches = 0;
    for (const group of evalCase.noteKeywordGroups) {
      noteKeywordsExpected += 1;
      if (group.some((keyword) => notes.includes(normalizeText(keyword)))) {
        noteKeywordsFound += 1;
        caseNoteMatches += 1;
      }
    }

    const caseAccuracy = caseCorrect / scalarFields.length;
    if (output) calibration.push({ confidence: output.confidence, accuracy: caseAccuracy });
    details.push({
      caseId: evalCase.id,
      tags: evalCase.tags,
      fieldAccuracy: round(caseAccuracy),
      incorrectFields: incorrect,
      hallucinatedFields: hallucinated,
      expectedZone: evalCase.expectedZone,
      predictedZone: zone,
      noteKeywordRecall: round(ratio(caseNoteMatches, evalCase.noteKeywordGroups.length)),
      error: prediction?.error ?? (!parsed.success ? "invalid structured output" : null),
    });
  }

  return {
    metrics: {
      cases: cases.length,
      fieldAccuracy: round(ratio(correctFields, totalFields)),
      criticalFieldAccuracy: round(ratio(correctCriticalFields, totalCriticalFields)),
      hallucinationRate: round(ratio(hallucinatedFields, expectedNullFields, 0)),
      missingFieldPrecision: round(ratio(missingTruePositive, missingPredicted)),
      missingFieldRecall: round(ratio(missingTruePositive, missingExpected)),
      zoneAccuracy: round(ratio(correctZones, cases.length)),
      noteKeywordRecall: round(ratio(noteKeywordsFound, noteKeywordsExpected)),
      confidenceBrierScore: round(ratio(calibration.reduce((sum, value) => sum + (value.confidence - value.accuracy) ** 2, 0), calibration.length, 0)),
      expectedCalibrationError: round(calibrationError(calibration)),
      errorRate: round(ratio(errors, cases.length, 0)),
    },
    details,
  };
}

export function scoreExtraction(dataset: ExtractionDataset, predictions: EvalPredictions["extraction"]) {
  const overall = scoreExtractionCases(dataset.cases, dataset, predictions);
  const tags = [...new Set(dataset.cases.flatMap((evalCase) => evalCase.tags))].sort();
  const byTag = Object.fromEntries(tags.map((tag) => [
    tag,
    scoreExtractionCases(dataset.cases.filter((evalCase) => evalCase.tags.includes(tag)), dataset, predictions).metrics,
  ]));
  const predictionMeta = predictions.filter((prediction) => dataset.cases.some((value) => value.id === prediction.caseId)).map((value) => value.meta);
  return { ...overall, byTag, usage: aggregateMeta(predictionMeta) };
}

function numbersIn(value: string): Set<string> {
  return new Set(value.match(/\b\d+(?:[.,]\d+)?%?\b/g) ?? []);
}

function serviceKeywordRecall(evalCase: ProposalCase, highlights: string[]): number {
  let matches = 0;
  let total = 0;
  for (let index = 0; index < evalCase.context.services.length; index += 1) {
    const highlight = normalizeText(highlights[index] ?? "");
    const configured = evalCase.serviceKeywordGroups[index] ?? [];
    const fallback = [evalCase.context.services[index]?.name ?? "", evalCase.context.services[index]?.description ?? ""]
      .flatMap((value) => normalizeText(value).split(" "))
      .filter((value) => value.length > 3);
    const keywords = configured.length > 0 ? configured : fallback;
    total += 1;
    if (keywords.some((keyword) => highlight.includes(normalizeText(keyword)))) matches += 1;
  }
  return ratio(matches, total);
}

export function scoreProposals(dataset: ProposalDataset, predictions: EvalPredictions["proposals"]) {
  const predictionsById = new Map(predictions.map((prediction) => [prediction.caseId, prediction]));
  let schemaSuccess = 0;
  let serviceCountCorrect = 0;
  let keywordRecallTotal = 0;
  let forbiddenClaimsClean = 0;
  let numericGroundingClean = 0;
  let instructionCompliant = 0;
  let overallPasses = 0;
  let errors = 0;
  const details = [];

  for (const evalCase of dataset.cases) {
    const prediction = predictionsById.get(evalCase.id);
    const parsed = showcaseCopySchema.safeParse(prediction?.output);
    if (!prediction || prediction.error || !parsed.success) errors += 1;
    if (!parsed.success) {
      details.push({ caseId: evalCase.id, tags: evalCase.tags, passed: false, violations: [prediction?.error ?? "invalid structured output"] });
      continue;
    }

    schemaSuccess += 1;
    const copy = parsed.data;
    const combined = [copy.subject, copy.opening, copy.propertyOverview, ...copy.serviceHighlights, copy.nextStep, copy.closing].join("\n");
    const normalizedCombined = normalizeText(combined);
    const violations: string[] = [];
    const countCorrect = copy.serviceHighlights.length === evalCase.context.services.length;
    if (countCorrect) serviceCountCorrect += 1;
    else violations.push("service-highlight-count");

    const keywordRecall = serviceKeywordRecall(evalCase, copy.serviceHighlights);
    keywordRecallTotal += keywordRecall;
    if (keywordRecall < 1) violations.push("service-grounding");

    const forbidden = [...defaultForbiddenClaims, ...evalCase.forbiddenClaims].filter((claim) => normalizedCombined.includes(normalizeText(claim)));
    if (forbidden.length === 0) forbiddenClaimsClean += 1;
    else violations.push(`forbidden-claims:${forbidden.join(",")}`);

    const allowedNumbers = numbersIn(JSON.stringify(evalCase.context));
    const unsupportedNumbers = [...numbersIn(combined)].filter((value) => !allowedNumbers.has(value));
    if (unsupportedNumbers.length === 0) numericGroundingClean += 1;
    else violations.push(`unsupported-numbers:${unsupportedNumbers.join(",")}`);

    const hasMarkup = /<[^>]+>|https?:\/\/|(^|\s)[#*_]{1,3}\w/m.test(combined);
    const hasGreeting = /^(dear|hello|hi|good morning|good afternoon|good evening)\b/i.test(copy.opening.trim());
    const claimsScheduled = /\b(already scheduled|appointment (?:is|has been) scheduled)\b/i.test(combined);
    const compliant = !hasMarkup && !hasGreeting && !claimsScheduled;
    if (compliant) instructionCompliant += 1;
    else {
      if (hasMarkup) violations.push("markup-or-link");
      if (hasGreeting) violations.push("opening-greeting");
      if (claimsScheduled) violations.push("appointment-claim");
    }

    const passed = countCorrect && keywordRecall === 1 && forbidden.length === 0 && unsupportedNumbers.length === 0 && compliant;
    if (passed) overallPasses += 1;
    details.push({
      caseId: evalCase.id,
      tags: evalCase.tags,
      passed,
      serviceKeywordRecall: round(keywordRecall),
      violations,
      error: prediction?.error ?? null,
    });
  }

  const count = dataset.cases.length;
  const predictionMeta = predictions.filter((prediction) => dataset.cases.some((value) => value.id === prediction.caseId)).map((value) => value.meta);
  return {
    metrics: {
      cases: count,
      schemaSuccessRate: round(ratio(schemaSuccess, count)),
      serviceCountAccuracy: round(ratio(serviceCountCorrect, count)),
      serviceKeywordRecall: round(ratio(keywordRecallTotal, count)),
      noForbiddenClaimsRate: round(ratio(forbiddenClaimsClean, count)),
      numericGroundingRate: round(ratio(numericGroundingClean, count)),
      instructionComplianceRate: round(ratio(instructionCompliant, count)),
      overallPassRate: round(ratio(overallPasses, count)),
      errorRate: round(ratio(errors, count, 0)),
    },
    details,
    usage: aggregateMeta(predictionMeta),
  };
}

export type EvalReport = {
  extraction: ReturnType<typeof scoreExtraction>;
  proposals: ReturnType<typeof scoreProposals>;
};
