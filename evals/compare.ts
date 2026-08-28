import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const cliArgs = process.argv.slice(2).filter((argument) => argument !== "--");
const { values } = parseArgs({
  args: cliArgs,
  options: {
    baseline: { type: "string" },
    candidate: { type: "string" },
    tolerance: { type: "string", default: "0" },
    output: { type: "string" },
  },
  strict: true,
});

if (!values.baseline || !values.candidate) throw new Error("--baseline and --candidate report JSON files are required");
const tolerance = Number(values.tolerance);
if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error("--tolerance must be a non-negative number");

type Report = {
  run: { id: string; extractionDatasetVersion: string; proposalDatasetVersion: string };
  extraction: { metrics: Record<string, number> } | null;
  proposals: { metrics: Record<string, number> } | null;
};

async function report(filePath: string): Promise<Report> {
  return JSON.parse(await readFile(path.resolve(process.cwd(), filePath), "utf8")) as Report;
}

const baseline = await report(values.baseline);
const candidate = await report(values.candidate);
if (baseline.run.extractionDatasetVersion !== candidate.run.extractionDatasetVersion || baseline.run.proposalDatasetVersion !== candidate.run.proposalDatasetVersion) {
  throw new Error("Cannot compare reports produced from different dataset versions");
}

const lowerIsBetter = new Set([
  "hallucinationRate",
  "confidenceBrierScore",
  "expectedCalibrationError",
  "errorRate",
]);
const ignored = new Set(["cases"]);
const rows: Array<{ metric: string; baseline: number; candidate: number; delta: number; passed: boolean }> = [];

for (const [suite, baselineSection, candidateSection] of [
  ["extraction", baseline.extraction, candidate.extraction],
  ["proposal", baseline.proposals, candidate.proposals],
] as const) {
  if (!baselineSection || !candidateSection) continue;
  for (const [name, baselineValue] of Object.entries(baselineSection.metrics)) {
    if (ignored.has(name)) continue;
    const candidateValue = candidateSection.metrics[name];
    if (candidateValue === undefined) continue;
    const delta = candidateValue - baselineValue;
    const passed = lowerIsBetter.has(name) ? delta <= tolerance : delta >= -tolerance;
    rows.push({ metric: `${suite}.${name}`, baseline: baselineValue, candidate: candidateValue, delta, passed });
  }
}

const lines = [
  `# Eval comparison: ${candidate.run.id} vs ${baseline.run.id}`,
  "",
  `Tolerance: ${tolerance}`,
  "",
  "| Metric | Baseline | Candidate | Delta | Result |",
  "| --- | ---: | ---: | ---: | --- |",
  ...rows.map((row) => `| ${row.metric} | ${row.baseline.toFixed(4)} | ${row.candidate.toFixed(4)} | ${row.delta.toFixed(4)} | ${row.passed ? "PASS" : "REGRESSION"} |`),
  "",
];
const markdown = lines.join("\n");
console.info(markdown);
if (values.output) await writeFile(path.resolve(process.cwd(), values.output), `${markdown}\n`, "utf8");
if (rows.some((row) => !row.passed)) process.exitCode = 1;
