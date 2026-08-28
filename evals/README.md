# AI evaluation harness

This harness evaluates the two probabilistic parts of the application independently from Gmail, PostgreSQL, and the UI:

1. structured lead extraction;
2. grounded showcase proposal copy.

Business decisions such as zone eligibility and lifecycle transitions remain deterministic. The extraction eval nevertheless computes the downstream zone decision from the predicted postal code so a field error is measured in product terms.

## Commands

```bash
# Offline scorer/dataset consistency self-test. No model or network call.
pnpm eval:selftest

# Run both suites against AI_PROVIDER from .env.
pnpm eval:live

# Run one live suite.
pnpm eval:extraction
pnpm eval:proposal

# Limit a live smoke run and control provider concurrency.
pnpm eval:live -- --limit 3 --concurrency 1

# Re-score a saved prediction artifact without another model call.
pnpm eval:score -- --predictions evals/results/<run>.predictions.json

# Fail on a quality regression between reports from the same dataset version.
pnpm eval:compare -- --baseline evals/results/<old>.report.json --candidate evals/results/<new>.report.json
```

Every run writes three ignored artifacts under `evals/results/`:

- `*.predictions.json` preserves raw structured outputs and provider metadata;
- `*.report.json` is machine-readable for CI or later comparison;
- `*.report.md` is the reviewer-friendly quality report.

The process exits non-zero when a configured threshold fails. Use `--no-fail` only for exploratory model comparison. `pnpm check` runs `eval:selftest`, which feeds golden outputs back into the scorer to check dataset/scorer consistency; it is not a model-quality gate. Run `pnpm eval:live` with a pinned model when actual model quality must be measured.

## Extraction metrics

- scalar field accuracy across name, email, phone, address, postal code, property type, and bedrooms;
- critical-field accuracy for email, property address, and postal code;
- hallucination rate when a missing scalar is populated;
- missing-field precision and recall;
- downstream zone-decision accuracy;
- keyword coverage for operational notes;
- confidence Brier score and five-bin expected calibration error;
- provider errors, latency, tokens, and estimated cost;
- the same quality metrics sliced by dataset tag.

The `confidence` value still comes from the model. Brier/ECE expose whether it is useful; they do not make it calibrated automatically. Production routing should use thresholds derived from accumulated labelled results, not an arbitrary number.

## Proposal metrics

- structured-schema success;
- exactly one highlight per database service;
- service-keyword grounding in the corresponding configured service;
- forbidden unsupported claims;
- numeric grounding: every numeric claim must occur in the supplied context;
- no HTML, Markdown links, greeting duplication, or false appointment claim;
- per-case overall pass rate;
- provider errors, latency, tokens, and estimated cost.

These checks deliberately avoid LLM-as-judge for the primary quality gate. Deterministic grounding and safety metrics are reproducible. A style judge can be added as a non-blocking secondary score after its own agreement is measured against human labels.

## Datasets and versioning

- `datasets/lead-extraction.json` includes happy paths, missing data, HTML, headers, multilingual text, conflicting addresses, multiple properties, prompt injection, and manual-review cases.
- `datasets/proposal-copy.json` includes dynamic services, adversarial notes, unsupported pricing/guarantees, numeric grounding, anonymous recipients, and appointment safety.
- Thresholds live with each dataset and therefore change through reviewable version control.
- Prompt versions and resolved provider model names are written into each prediction record.

When adding a production failure:

1. redact personal data;
2. add it as a new immutable case with a descriptive tag;
3. verify the existing model fails before changing the prompt;
4. implement the fix;
5. compare old and new prediction artifacts, including cost and latency;
6. raise a threshold only after the dataset is broad enough to justify it.

## Cost configuration

`pricing.json` contains a dated public-price snapshot. Unknown OpenRouter models report cost as `null` rather than guessing. Override pricing for a negotiated or newly released model:

```bash
EVAL_INPUT_USD_PER_MTOK=1 EVAL_OUTPUT_USD_PER_MTOK=5 pnpm eval:live
```

Never commit provider keys or raw production emails with eval artifacts.
