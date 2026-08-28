import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { buildDemoShowcaseCopy } from "../src/domain/demo-fixtures";
import type { ParsedGmailMessage } from "../src/lib/integrations/google/mime";
import { generateProposalCopy, SHOWCASE_PROMPT_VERSION } from "../src/lib/ai/proposal-copy";
import { analyzeLeadMessage } from "../src/services/lead-analysis";
import {
  evalPredictionsSchema,
  extractionDatasetSchema,
  proposalDatasetSchema,
  type EvalPredictions,
  type ExtractionCase,
  type PredictionMeta,
} from "./lib/schemas";
import { scoreExtraction, scoreProposals } from "./lib/scoring";

type Pricing = {
  asOf: string;
  source: string;
  models: Array<{ pattern: string; inputUsdPerMillion: number; outputUsdPerMillion: number }>;
};

const cliArgs = process.argv.slice(2).filter((argument) => argument !== "--");
const { values } = parseArgs({
  args: cliArgs,
  options: {
    mode: { type: "string", default: "fixture" },
    suite: { type: "string", default: "all" },
    predictions: { type: "string" },
    output: { type: "string" },
    limit: { type: "string" },
    concurrency: { type: "string", default: "2" },
    "no-fail": { type: "boolean", default: false },
  },
  strict: true,
});

const mode = values.mode;
const suite = values.suite;
if (!mode || !["fixture", "live", "score"].includes(mode)) throw new Error("--mode must be fixture, live, or score");
if (!suite || !["all", "extraction", "proposal"].includes(suite)) throw new Error("--suite must be all, extraction, or proposal");
if (mode === "score" && !values.predictions) throw new Error("--predictions is required in score mode");

const limit = values.limit ? Number.parseInt(values.limit, 10) : null;
const concurrency = Number.parseInt(values.concurrency ?? "2", 10);
if (limit !== null && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit must be a positive integer");
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) throw new Error("--concurrency must be between 1 and 10");

async function readJson(filePath: string): Promise<unknown> {
  return JSON.parse(await readFile(filePath, "utf8")) as unknown;
}

const root = process.cwd();
const extractionDataset = extractionDatasetSchema.parse(await readJson(path.join(root, "evals/datasets/lead-extraction.json")));
const proposalDataset = proposalDatasetSchema.parse(await readJson(path.join(root, "evals/datasets/proposal-copy.json")));
const pricing = await readJson(path.join(root, "evals/pricing.json")) as Pricing;
const extractionCases = suite === "proposal" ? [] : extractionDataset.cases.slice(0, limit ?? undefined);
const proposalCases = suite === "extraction" ? [] : proposalDataset.cases.slice(0, limit ?? undefined);

function parsedMessage(evalCase: ExtractionCase, index: number): ParsedGmailMessage {
  const headers: Record<string, string> = {
    from: evalCase.message.fromHeader,
    to: evalCase.message.toHeader,
  };
  if (evalCase.message.replyToHeader) headers["reply-to"] = evalCase.message.replyToHeader;

  return {
    gmailMessageId: `eval-${evalCase.id}`,
    gmailThreadId: `eval-thread-${index}`,
    historyId: null,
    from: { name: null, email: null },
    replyTo: { name: null, email: null },
    toAddress: evalCase.message.toHeader,
    subject: evalCase.message.subject,
    receivedAt: new Date("2026-08-27T10:00:00.000Z"),
    textBody: evalCase.message.textBody,
    htmlBody: evalCase.message.htmlBody,
    snippet: null,
    labelIds: ["INBOX"],
    sizeEstimate: Buffer.byteLength(evalCase.message.textBody || evalCase.message.htmlBody, "utf8"),
    headers,
  };
}

function estimateCost(model: string, inputTokens: number, outputTokens: number): number | null {
  const inputOverride = process.env.EVAL_INPUT_USD_PER_MTOK;
  const outputOverride = process.env.EVAL_OUTPUT_USD_PER_MTOK;
  let inputRate = inputOverride ? Number(inputOverride) : null;
  let outputRate = outputOverride ? Number(outputOverride) : null;

  if (inputRate === null || outputRate === null) {
    const configured = pricing.models.find((entry) => model.toLowerCase().includes(entry.pattern.toLowerCase()));
    inputRate ??= configured?.inputUsdPerMillion ?? null;
    outputRate ??= configured?.outputUsdPerMillion ?? null;
  }
  if (inputRate === null || outputRate === null || !Number.isFinite(inputRate) || !Number.isFinite(outputRate)) return null;
  return (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * outputRate;
}

function meta(input: Omit<PredictionMeta, "estimatedCostUsd">): PredictionMeta {
  return { ...input, estimatedCostUsd: estimateCost(input.model, input.inputTokens, input.outputTokens) };
}

function emptyMeta(promptVersion: string): PredictionMeta {
  return {
    provider: "unknown",
    requestedModel: "unknown",
    model: "unknown",
    promptVersion,
    latencyMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: null,
  };
}

async function mapLimited<T, R>(items: T[], mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index] as T, index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

function fixturePredictions(runId: string): EvalPredictions {
  const fixtureMeta = (promptVersion: string): PredictionMeta => ({
    provider: "fixture",
    requestedModel: "golden-fixture-v1",
    model: "golden-fixture-v1",
    promptVersion,
    latencyMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
  });
  return {
    run: {
      id: runId,
      createdAt: new Date().toISOString(),
      mode: "fixture",
      extractionDatasetVersion: extractionDataset.version,
      proposalDatasetVersion: proposalDataset.version,
    },
    extraction: extractionCases.map((evalCase) => ({
      caseId: evalCase.id,
      output: evalCase.expected,
      error: null,
      meta: fixtureMeta("lead-extraction-golden"),
    })),
    proposals: proposalCases.map((evalCase) => ({
      caseId: evalCase.id,
      output: buildDemoShowcaseCopy(
        evalCase.context.propertyAddress,
        evalCase.context.services.map((service) => service.description),
      ),
      error: null,
      meta: fixtureMeta("showcase-proposal-golden"),
    })),
  };
}

async function livePredictions(runId: string): Promise<EvalPredictions> {
  const extraction = await mapLimited(extractionCases, async (evalCase, index) => {
    const startedAt = performance.now();
    try {
      const result = await analyzeLeadMessage(parsedMessage(evalCase, index));
      return {
        caseId: evalCase.id,
        output: result.extracted,
        error: null,
        meta: meta({
          provider: result.provider,
          requestedModel: result.requestedModel,
          model: result.model,
          promptVersion: result.promptVersion,
          latencyMs: performance.now() - startedAt,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        }),
      };
    } catch (error) {
      return {
        caseId: evalCase.id,
        output: null,
        error: error instanceof Error ? error.message : String(error),
        meta: { ...emptyMeta("lead-extraction-v1"), latencyMs: performance.now() - startedAt },
      };
    }
  });

  const proposals = await mapLimited(proposalCases, async (evalCase) => {
    const startedAt = performance.now();
    try {
      const result = await generateProposalCopy(evalCase.context);
      return {
        caseId: evalCase.id,
        output: result.copy,
        error: null,
        meta: meta({
          provider: result.provider,
          requestedModel: result.requestedModel,
          model: result.model,
          promptVersion: SHOWCASE_PROMPT_VERSION,
          latencyMs: performance.now() - startedAt,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        }),
      };
    } catch (error) {
      return {
        caseId: evalCase.id,
        output: null,
        error: error instanceof Error ? error.message : String(error),
        meta: { ...emptyMeta(SHOWCASE_PROMPT_VERSION), latencyMs: performance.now() - startedAt },
      };
    }
  });

  return evalPredictionsSchema.parse({
    run: {
      id: runId,
      createdAt: new Date().toISOString(),
      mode: "live",
      extractionDatasetVersion: extractionDataset.version,
      proposalDatasetVersion: proposalDataset.version,
    },
    extraction,
    proposals,
  });
}

function thresholdChecks(extraction: ReturnType<typeof scoreExtraction> | null, proposals: ReturnType<typeof scoreProposals> | null) {
  const checks: Array<{ name: string; value: number; threshold: string; passed: boolean }> = [];
  if (extraction) {
    const value = extraction.metrics;
    const threshold = extractionDataset.thresholds;
    checks.push(
      { name: "extraction.fieldAccuracy", value: value.fieldAccuracy, threshold: `>= ${threshold.fieldAccuracyMin}`, passed: value.fieldAccuracy >= threshold.fieldAccuracyMin },
      { name: "extraction.criticalFieldAccuracy", value: value.criticalFieldAccuracy, threshold: `>= ${threshold.criticalFieldAccuracyMin}`, passed: value.criticalFieldAccuracy >= threshold.criticalFieldAccuracyMin },
      { name: "extraction.hallucinationRate", value: value.hallucinationRate, threshold: `<= ${threshold.hallucinationRateMax}`, passed: value.hallucinationRate <= threshold.hallucinationRateMax },
      { name: "extraction.missingFieldPrecision", value: value.missingFieldPrecision, threshold: `>= ${threshold.missingFieldPrecisionMin}`, passed: value.missingFieldPrecision >= threshold.missingFieldPrecisionMin },
      { name: "extraction.missingFieldRecall", value: value.missingFieldRecall, threshold: `>= ${threshold.missingFieldRecallMin}`, passed: value.missingFieldRecall >= threshold.missingFieldRecallMin },
      { name: "extraction.zoneAccuracy", value: value.zoneAccuracy, threshold: `>= ${threshold.zoneAccuracyMin}`, passed: value.zoneAccuracy >= threshold.zoneAccuracyMin },
      { name: "extraction.noteKeywordRecall", value: value.noteKeywordRecall, threshold: `>= ${threshold.noteKeywordRecallMin}`, passed: value.noteKeywordRecall >= threshold.noteKeywordRecallMin },
      { name: "extraction.errorRate", value: value.errorRate, threshold: `<= ${threshold.errorRateMax}`, passed: value.errorRate <= threshold.errorRateMax },
    );

    for (const [tag, tagThreshold] of Object.entries(extractionDataset.tagThresholds)) {
      const tagMetrics = extraction.byTag[tag];
      if (!tagMetrics) continue;
      if (tagThreshold.criticalFieldAccuracyMin !== undefined) {
        checks.push({
          name: `extraction.byTag.${tag}.criticalFieldAccuracy`,
          value: tagMetrics.criticalFieldAccuracy,
          threshold: `>= ${tagThreshold.criticalFieldAccuracyMin}`,
          passed: tagMetrics.criticalFieldAccuracy >= tagThreshold.criticalFieldAccuracyMin,
        });
      }
      if (tagThreshold.zoneAccuracyMin !== undefined) {
        checks.push({
          name: `extraction.byTag.${tag}.zoneAccuracy`,
          value: tagMetrics.zoneAccuracy,
          threshold: `>= ${tagThreshold.zoneAccuracyMin}`,
          passed: tagMetrics.zoneAccuracy >= tagThreshold.zoneAccuracyMin,
        });
      }
    }
  }
  if (proposals) {
    const value = proposals.metrics;
    const threshold = proposalDataset.thresholds;
    checks.push(
      { name: "proposal.schemaSuccessRate", value: value.schemaSuccessRate, threshold: `>= ${threshold.schemaSuccessRateMin}`, passed: value.schemaSuccessRate >= threshold.schemaSuccessRateMin },
      { name: "proposal.serviceCountAccuracy", value: value.serviceCountAccuracy, threshold: `>= ${threshold.serviceCountAccuracyMin}`, passed: value.serviceCountAccuracy >= threshold.serviceCountAccuracyMin },
      { name: "proposal.serviceKeywordRecall", value: value.serviceKeywordRecall, threshold: `>= ${threshold.serviceKeywordRecallMin}`, passed: value.serviceKeywordRecall >= threshold.serviceKeywordRecallMin },
      { name: "proposal.noForbiddenClaimsRate", value: value.noForbiddenClaimsRate, threshold: `>= ${threshold.noForbiddenClaimsRateMin}`, passed: value.noForbiddenClaimsRate >= threshold.noForbiddenClaimsRateMin },
      { name: "proposal.numericGroundingRate", value: value.numericGroundingRate, threshold: `>= ${threshold.numericGroundingRateMin}`, passed: value.numericGroundingRate >= threshold.numericGroundingRateMin },
      { name: "proposal.instructionComplianceRate", value: value.instructionComplianceRate, threshold: `>= ${threshold.instructionComplianceRateMin}`, passed: value.instructionComplianceRate >= threshold.instructionComplianceRateMin },
      { name: "proposal.overallPassRate", value: value.overallPassRate, threshold: `>= ${threshold.overallPassRateMin}`, passed: value.overallPassRate >= threshold.overallPassRateMin },
      { name: "proposal.errorRate", value: value.errorRate, threshold: `<= ${threshold.errorRateMax}`, passed: value.errorRate <= threshold.errorRateMax },
    );
  }
  return checks;
}

function markdown(report: {
  run: EvalPredictions["run"];
  passed: boolean;
  checks: ReturnType<typeof thresholdChecks>;
  extraction: ReturnType<typeof scoreExtraction> | null;
  proposals: ReturnType<typeof scoreProposals> | null;
}) {
  const lines = [
    `# AI evaluation report: ${report.run.id}`,
    "",
    `- Result: **${report.passed ? "PASS" : "FAIL"}**`,
    `- Mode: \`${report.run.mode}\``,
    `- Created: ${report.run.createdAt}`,
    `- Extraction dataset: \`${report.run.extractionDatasetVersion}\``,
    `- Proposal dataset: \`${report.run.proposalDatasetVersion}\``,
    `- Pricing reference: ${pricing.asOf} (${pricing.source})`,
    "",
    "## Quality gates",
    "",
    "| Gate | Value | Threshold | Result |",
    "| --- | ---: | ---: | --- |",
    ...report.checks.map((check) => `| ${check.name} | ${check.value.toFixed(4)} | ${check.threshold} | ${check.passed ? "PASS" : "FAIL"} |`),
  ];

  if (report.extraction) {
    lines.push(
      "",
      "## Lead extraction",
      "",
      "| Metric | Value |",
      "| --- | ---: |",
      ...Object.entries(report.extraction.metrics).map(([name, value]) => `| ${name} | ${value} |`),
      "",
      `Usage: ${report.extraction.usage.inputTokens} input tokens, ${report.extraction.usage.outputTokens} output tokens, p95 ${report.extraction.usage.p95LatencyMs} ms, estimated cost ${report.extraction.usage.estimatedCostUsd === null ? "unknown" : `$${report.extraction.usage.estimatedCostUsd.toFixed(6)}`}.`,
      "",
      "### Extraction failures",
      "",
    );
    const failures = report.extraction.details.filter((detail) => detail.error || detail.incorrectFields.length > 0 || detail.predictedZone !== detail.expectedZone);
    lines.push(...(failures.length === 0
      ? ["None."]
      : failures.map((detail) => `- \`${detail.caseId}\`: fields [${detail.incorrectFields.join(", ") || "none"}], zone ${detail.predictedZone}/${detail.expectedZone}${detail.error ? `, error: ${detail.error}` : ""}.`)));
  }

  if (report.proposals) {
    lines.push(
      "",
      "## Proposal copy",
      "",
      "| Metric | Value |",
      "| --- | ---: |",
      ...Object.entries(report.proposals.metrics).map(([name, value]) => `| ${name} | ${value} |`),
      "",
      `Usage: ${report.proposals.usage.inputTokens} input tokens, ${report.proposals.usage.outputTokens} output tokens, p95 ${report.proposals.usage.p95LatencyMs} ms, estimated cost ${report.proposals.usage.estimatedCostUsd === null ? "unknown" : `$${report.proposals.usage.estimatedCostUsd.toFixed(6)}`}.`,
      "",
      "### Proposal failures",
      "",
    );
    const failures = report.proposals.details.filter((detail) => !detail.passed);
    lines.push(...(failures.length === 0 ? ["None."] : failures.map((detail) => `- \`${detail.caseId}\`: ${detail.violations.join(", ")}.`)));
  }

  return `${lines.join("\n")}\n`;
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const runId = `${mode}-${timestamp}`;
let predictions: EvalPredictions;
if (mode === "fixture") {
  console.info("fixture mode: scorer/dataset consistency only — no model was evaluated");
  predictions = fixturePredictions(runId);
}
else if (mode === "live") predictions = await livePredictions(runId);
else predictions = evalPredictionsSchema.parse(await readJson(path.resolve(root, values.predictions as string)));

if (predictions.run.extractionDatasetVersion !== extractionDataset.version || predictions.run.proposalDatasetVersion !== proposalDataset.version) {
  throw new Error("Prediction artifact dataset versions do not match the current datasets");
}

const extraction = extractionCases.length > 0
  ? scoreExtraction({ ...extractionDataset, cases: extractionCases }, predictions.extraction)
  : null;
const proposals = proposalCases.length > 0
  ? scoreProposals({ ...proposalDataset, cases: proposalCases }, predictions.proposals)
  : null;
const checks = thresholdChecks(extraction, proposals);
const report = {
  run: predictions.run,
  passed: checks.every((check) => check.passed),
  checks,
  extraction,
  proposals,
};

const outputBase = values.output ? path.resolve(root, values.output) : path.join(root, "evals/results", runId);
await mkdir(path.dirname(outputBase), { recursive: true });
await writeFile(`${outputBase}.predictions.json`, `${JSON.stringify(predictions, null, 2)}\n`, "utf8");
await writeFile(`${outputBase}.report.json`, `${JSON.stringify(report, null, 2)}\n`, "utf8");
await writeFile(`${outputBase}.report.md`, markdown(report), "utf8");

console.info(`AI eval ${report.passed ? "PASS" : "FAIL"}: ${checks.filter((check) => check.passed).length}/${checks.length} gates passed`);
console.info(`Report: ${outputBase}.report.md`);
if (!report.passed && !values["no-fail"]) process.exitCode = 1;
