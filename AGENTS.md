<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working in This Repository

## Commands
pnpm check          # Gate: lint + typecheck + test + eval:selftest.
pnpm eval:selftest  # Scorer self-test on golden data. NOT a model-quality gate.
pnpm eval:live      # Actual model run. About 23 calls. Run before changing a prompt.
pnpm eval:compare   # Compare against a baseline. Requires matching model and promptVersion.
pnpm db:generate    # The ONLY supported way to create a migration.

## Invariants That Can Break Silently
- Services are database rows (`zone_services ⋈ services`), never literals or a list in a prompt.
- Zone resolution and lifecycle transitions are deterministic code. Never delegate them to a model.
- Inbound email is attacker-controlled. Model output remains untrusted until validated by
  `src/domain/proposal-guardrails.ts`.
- A draft recipient comes from the email envelope (`From`/`Reply-To`), never from model output.
- The application never sends email. It only creates a draft that a human sends manually.

## Migrations
Never write `.sql` files manually or edit `drizzle/meta/`.
Change `src/lib/db/schema.ts`, then run `pnpm db:generate` and commit both the SQL and snapshot.
The number of entries in `_journal.json` must always equal the number of `*_snapshot.json` files.

## Changing a Prompt
1. First add a failing, tagged case under `evals/datasets/`.
2. Confirm that the current model fails that case.
3. Update the prompt. Its version is derived from a hash of its text, so no manual bump is needed.
4. Run `pnpm eval:live`, then `pnpm eval:compare` against the baseline.
