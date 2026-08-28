# Best Airbnb Management - take-home scaffold

A production-shaped starter for the Foundency Dev Team Lead take-home. The repository is intentionally a modular monolith: one Next.js application, one PostgreSQL database, and an optional worker process.

## Included

- Next.js App Router, React, TypeScript, and Tailwind CSS
- Database-backed Operations (`/ops`) and read-only monitoring (`/monitor`) dashboards
- Signed `HttpOnly` sessions with server-enforced `ops` and `monitor` roles
- PostgreSQL schema with Drizzle ORM
- Gmail MIME ingestion, History API cursor, and draft/Calendar gateways
- Google OAuth connect/callback flow with CSRF state validation
- Provider-switchable structured lead extraction with prompt/model/token audit metadata
- AES-GCM helpers for encrypting OAuth refresh tokens
- Cron-protected Gmail sync route and standalone polling worker
- Transactional message deduplication, Gmail-thread lead identity, contact/property cross-references, zone matching, audit events, and sync job tracking
- Operator-controlled lifecycle transitions with server-side validation and audit history
- Operator-confirmed Google Calendar appointment creation and rescheduling
- Deterministic demo fixtures for in-zone, outside-zone, incomplete, and replay/idempotency paths
- Docker Compose PostgreSQL
- Vitest unit tests and Playwright smoke test
- Versioned extraction/proposal eval datasets with live model scoring, quality gates, cost/latency reports, and regression comparison
- Docker production build

The end-to-end Gmail ingestion, structured AI extraction, deterministic zone/service resolution, and showcase-draft slice is functional. Local development can use OpenRouter free models, while the interview demo can switch to native Claude through configuration only.

## Prerequisites

- Node.js 22 or newer
- pnpm 11 or newer
- Docker Desktop for the local PostgreSQL option
- A Google Cloud OAuth client with Gmail and Calendar APIs enabled
- An OpenRouter API key, plus an optional Anthropic API key for the real-Claude demo

## Quick start

```bash
pnpm install
Copy-Item .env.example .env
pnpm exec playwright install chromium
docker compose up -d postgres
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open:

- <http://localhost:3000/login>
- <http://localhost:3000/api/health>

The root `.env` file is loaded through Next.js' `@next/env` loader by web routes, the worker, seed scripts, tests, and Drizzle CLI. Configuration values are validated at startup and are not replaced by values hardcoded in TypeScript.

## Environment

Copy `.env.example` to `.env` and populate it locally. Never commit `.env`.

### Workspace authentication

The application has two environment-backed accounts and a signed, eight-hour stateless session. Generate an independent session secret and configure distinct credentials:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```dotenv
AUTH_SECRET=replace-with-the-generated-value
AUTH_SESSION_TTL_SECONDS=28800
AUTH_OPS_EMAIL=ops@example.com
AUTH_OPS_PASSWORD=replace-with-a-strong-ops-password
AUTH_MONITOR_EMAIL=monitor@example.com
AUTH_MONITOR_PASSWORD=replace-with-a-strong-monitor-password
```

Sign in at `/login`. The `ops` role can use `/ops`, `/monitor`, Google connection, lead mutations, proposal editing, Calendar scheduling, demo injection, and manual Gmail sync. The `monitor` role can use `/monitor` and authenticated read endpoints only. A signed `HttpOnly`, `SameSite=Lax` cookie carries only the account id, role, issue time, and expiry; passwords never enter the cookie. Next.js Proxy performs early redirects, while every protected page and Route Handler repeats authorization next to the data operation. Cron-triggered Gmail sync remains separately authenticated with `CRON_SECRET`.

This is intentionally basic authentication via env variables. Production should replace environment-backed shared accounts with an identity provider or database users, password hashing, account-specific audit identities, rate limiting, password reset, MFA, revocation, and database-backed session management.

For Google OAuth, request only these scopes:

- `gmail.readonly`
- `gmail.compose`
- `calendar.events`

Add the fake Gmail mailbox as a test user on the Google OAuth consent screen.

## Connect the fake Google mailbox

### 1. Prepare PostgreSQL and encryption

The callback stores the refresh token encrypted in `mailbox_accounts`, so the database migration must be applied first:

```bash
docker compose up -d postgres
pnpm db:migrate
```

Generate the encryption key once and put the result in `APP_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Do not change this key after connecting the mailbox: existing encrypted tokens would no longer be decryptable.

### 2. Configure Google Cloud

1. Create a dedicated Google Cloud project.
2. Enable **Gmail API** and **Google Calendar API**.
3. Configure the OAuth consent screen as **External / Testing**.
4. Add the fake Gmail account under **Test users**.
5. Create an OAuth client of type **Web application**.
6. Add this exact authorized redirect URI:

```text
http://localhost:3000/api/google/callback
```

### 3. Configure `.env`

```dotenv
GOOGLE_CLIENT_ID=your-web-client-id
GOOGLE_CLIENT_SECRET=your-web-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3000/api/google/callback
GOOGLE_MAILBOX_ADDRESS=your-fake-mailbox@gmail.com
GOOGLE_REFRESH_TOKEN=
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your-openrouter-api-key
OPENROUTER_BASE_URL=https://openrouter.ai/api
OPENROUTER_MODEL=openrouter/free
ANTHROPIC_API_KEY=your-anthropic-api-key
ANTHROPIC_MODEL=claude-haiku-4-5
```

For free local inference, keep `AI_PROVIDER=openrouter`. The existing Anthropic SDK is routed through OpenRouter's Anthropic-compatible endpoint and `openrouter/free` selects an available free model that supports the requested structured output.

For the interview demo, switch to native Claude and restart the web app and worker:

```dotenv
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-anthropic-api-key
ANTHROPIC_MODEL=claude-haiku-4-5
```

No application code or database migration is required when switching providers. `analysis_runs.output._meta` records the provider, requested model, and resolved model for each extraction.

### 4. Authorize the mailbox

Start the application:

```bash
pnpm dev
```

Open this URL in a normal browser:

```text
http://localhost:3000/api/google/connect
```

Choose the same Google account as `GOOGLE_MAILBOX_ADDRESS`, review the requested Gmail and Calendar scopes, and approve access. Google redirects to `/api/google/callback`; the success page confirms that the token was encrypted and saved.

The refresh token is deliberately never rendered, placed in a URL, or written to logs. Gmail and Calendar gateways load it from `mailbox_accounts` and decrypt it only on the server.

If Google does not issue a refresh token, remove this application's access from the Google Account permissions page and run `/api/google/connect` again. OAuth apps in External / Testing mode can have short-lived refresh tokens, so reconnect the fake mailbox before the live demo if necessary.

### 5. Run and verify Gmail ingestion

Send a test enquiry to the connected mailbox, keep it in Inbox, then open `/ops` and click **Sync Gmail**. The first run scans up to 50 Inbox messages; later runs use Gmail History API changes only.

For a worker-driven demo, run this in a second terminal:

```bash
pnpm worker
```

Each Gmail provider message is stored once. The selected AI provider extracts contact and property fields using a Zod-backed structured output. Only an existing message link or the same Gmail thread attaches a message to an existing lead. Matching email, phone, or property values create visible, audited cross-references between distinct leads; they never merge opportunities by themselves. This is important when one owner, agent, or property manager represents several properties. The extracted postal code is matched deterministically against active `zone_postal_codes`: a match assigns the zone, an unmatched known code marks the lead `cold` with `outside_service_area`, and a missing code remains unassigned for review. Existing analyzed leads are backfilled during Gmail sync. Every AI call is recorded in `analysis_runs` with provider, requested/resolved model, prompt version, input hash, output, and token usage.

For an eligible in-zone lead, the sync loads active services through `zone_services`, asks the selected AI provider for structured plain-text proposal copy, renders that copy through an application-owned escaped HTML template, and creates or replaces a Gmail draft. Gmail keeps the draft ID stable when its MIME message is replaced. Open `/ops` and choose **Review draft** to inspect the rendered email, edit its subject or text, and update the Gmail draft. Operator-edited proposals are never overwritten by later automatic syncs.

Use **Schedule appointment** in `/ops` only after a time has been agreed with the lead. The action creates a deterministic, duplicate-resistant event in the connected mailbox's primary Google Calendar, emails the lead as an attendee, stores the provider link, and moves the lead to `scheduled` only after Google succeeds. Repeating the action updates the existing event. The ordinary lifecycle selector cannot mark a lead `scheduled` without a linked Calendar event.

### Run the no-traffic demo path

Keep `DEMO_MODE=true`, open `/ops`, and use the **Demo scenario** panel:

- **In-zone lead** exercises parsing, same-thread association, `90210` zone matching, dynamic services, and proposal creation.
- **Same phone, different property** uses a separate Gmail thread, email, and address with the first fixture's phone number; it must create a second lead and expose a phone cross-reference instead of merging.
- **Outside service area** uses `10001` and verifies the automatic transition to `cold`.
- **Incomplete enquiry** verifies that missing property/postal data stays `incoming` and unassigned for review.
- **Replay last** submits the same provider message ID and proves idempotency without creating a second lead.

`Local preview` is deterministic and makes no AI or Google network call. It records fixture extraction metadata, uses the same persistence/zone pipeline, loads services from PostgreSQL, and renders a reviewable proposal with the normal application template. `Gmail draft` additionally writes that proposal to the connected fake mailbox; it still never sends the message.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the web application |
| `pnpm worker` | Start the Gmail polling worker |
| `pnpm check` | Run lint, typecheck, unit tests, and the offline scorer/dataset self-test |
| `pnpm build` | Create a production build |
| `pnpm test:e2e` | Run the Playwright smoke test |
| `pnpm eval:selftest` | Check scorer/dataset consistency on golden fixtures; no model is evaluated |
| `pnpm eval:live` | Run extraction and proposal quality gates against the configured AI provider |
| `pnpm eval:compare -- --baseline ... --candidate ...` | Detect metric regression between two saved reports |
| `pnpm db:generate` | Generate SQL migrations from the Drizzle schema |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:seed` | Insert demo zone and service records |
| `pnpm db:studio` | Open Drizzle Studio |

## Project structure

```text
src/
  app/                         Next.js routes and API endpoints
  components/                  Shared UI building blocks
  domain/                      Pure business rules
  lib/auth/                    Signed sessions, credentials, and role guards
  lib/db/                      PostgreSQL client and schema
  lib/integrations/google/     OAuth, Gmail, and Calendar gateways
  lib/integrations/anthropic/  Anthropic client and output schema
  lib/security/                Refresh-token encryption
  services/                    Application workflows
  worker/                      Background polling entry point
scripts/                       Database seed scripts
tests/                         Unit tests
e2e/                           Browser smoke tests
```

## Intended pipeline

```text
Gmail inbox
  -> idempotent raw-message persistence
  -> same-message / same-Gmail-thread lead association
  -> structured AI extraction
  -> contact and property cross-references (without automatic merge)
  -> deterministic zone filtering
  -> services loaded from PostgreSQL
  -> showcase proposal generation
  -> Gmail draft create/update
```

Business lifecycle (`incoming`, `scheduled`, `warm`, `cold`) is deliberately separate from technical processing status (`queued`, `parsing`, `analyzed`, `drafted`, `failed`).

Operators can move leads through valid lifecycle transitions from `/ops`. Every change is validated again on the server and recorded as `lead.lifecycle_changed`. A lead automatically marked `cold` with `outside_service_area` cannot be reopened manually; adding valid zone coverage lets the zone matcher reopen it safely. `/monitor` renders the same data without mutation controls.

## Completion status

Completed: role-based workspace authentication, OAuth persistence, MIME parsing, idempotent Gmail persistence, OpenRouter/native-Claude structured extraction, property creation, Gmail-thread lead association, non-destructive contact/property cross-references, postal-code zone matching/backfill, dynamic zone services, showcase generation, Gmail draft synchronization/editing, operator lifecycle management, Google Calendar scheduling/rescheduling, deterministic no-traffic fixtures, live dashboards, audit events, and sync job/error tracking.

## Component breakdown and reuse

| Component | Responsibility | Reusable boundary |
| --- | --- | --- |
| `src/lib/integrations/google` | OAuth, Gmail, MIME, and Calendar provider calls | Gateways can be replaced without changing lifecycle or zone rules |
| `src/lib/integrations/anthropic` | Anthropic SDK plus OpenRouter/native provider selection | Provider switch is environment-only |
| `src/lib/auth` and `src/proxy.ts` | Signed sessions, login credentials, page/API role checks, and early redirects | Authentication can be replaced without changing lead workflows |
| `src/domain` | Pure lifecycle, zone, appointment, proposal rendering, and demo-fixture rules | Unit-testable without Next.js, PostgreSQL, or provider credentials |
| `src/services` | Ingestion, thread association, cross-reference, proposal, scheduling, and dashboard use cases | Coordinates gateways and database transactions |
| `src/lib/db` | Drizzle schema and PostgreSQL connection | Storage details stay behind service-level DTOs |
| `src/components` | Operator controls, proposal review, appointment scheduling, demo injection, and shared tables | `/ops` and `/monitor` share presentation while mutations remain opt-in |
| `src/worker` and `/api/jobs/gmail-sync` | Polling entry points | The same sync use case works from a process or cron invocation |

The most reusable pieces are the Google gateways, structured-AI client, pure domain rules, proposal renderer, and ingestion service. A second mailbox or another lead source would add an adapter and continue feeding the same parsed-message/persistence boundary.

## Trade-offs

- **Modular monolith over microservices:** easier to run and demo; service boundaries still allow later extraction. The trade-off is shared deployment and database scaling.
- **Polling over Gmail Pub/Sub:** fewer Google Cloud resources and predictable local behavior. Production latency is bounded by `GMAIL_SYNC_INTERVAL_MS`, and multiple workers would need a distributed lease.
- **PostgreSQL postal-code coverage over PostGIS polygons:** deterministic and sufficient for supplied demo data. Real service boundaries may require geocoding, canonical addresses, and polygon matching.
- **AI for extraction/copy, code for business decisions:** reduces hallucination risk for deduplication, lifecycle, and zone eligibility. It requires maintaining schemas and prompt versions.
- **Gmail drafts, never automatic send:** preserves human approval and limits external side effects. It intentionally stops short of a fully automated sales agent.
- **Calendar write before lifecycle write:** avoids a false `scheduled` state when Google fails. Cross-system atomicity is still eventual; production should reconcile stored event links against Calendar.
- **Cross-reference instead of automatic identity merge:** shared contact or property signals stay visible without combining separate opportunities. This avoids destructive false positives, but it can show duplicate-looking leads and leaves any true merge to an explicit future operator workflow.
- **Simple address normalization:** exact normalized strings provide a useful cross-reference baseline. Production should use postal-address parsing/geocoding and an explicit merge-review flow.

## Known limitations and production hardening

The implementation deliberately optimizes for a reliable single-instance demo. The following limitations are not hidden assumptions; they are the main areas that should be addressed before an internet-facing or horizontally scaled deployment:

- **Basic environment-backed authentication:** signed, expiring sessions and server-side `ops`/`monitor` checks protect the demo, but the two shared accounts have no database identity, per-user audit trail, password hash, revocation list, recovery flow, MFA, or login rate limiting. Production should use an identity provider or database users and revocable sessions.
- **Single-worker execution model:** the polling worker uses an in-process interval and no distributed lease. A slow tick may overlap the next tick, and multiple application replicas or simultaneous cron/manual triggers may process the same mailbox concurrently. PostgreSQL advisory locks or a queue with atomic `FOR UPDATE SKIP LOCKED` claims should serialize work per mailbox.
- **The `jobs` table is an execution log, not yet a durable queue:** failed runs record attempts, errors, and a future `runAfter`, but no worker claims and retries those rows as independent jobs. Durable retries, dead-letter handling, ownership leases, and bounded attempt transitions remain production work.
- **AI currently runs before raw-message persistence:** the sync downloads and parses a Gmail message, calls the model, and only then persists the message, lead, and analysis in one database transaction. The Gmail history cursor advances only after a failure-free run, so ordinary model failures are retried, but they cause repeated downloads/model calls and do not create a local backlog row. A production pipeline should first persist the provider payload idempotently as `queued`, then analyze it asynchronously.
- **External side effects are not transactionally atomic:** PostgreSQL transactions cannot include Gmail or Google Calendar. A process can fail after Google creates a draft/event but before its provider id is committed locally. Stable Calendar event ids and draft updates reduce duplicates, but an outbox/saga plus reconciliation jobs is required for robust recovery.
- **The lead model still combines contact and opportunity fields:** Gmail thread is the only automatic opportunity association key; email, phone, and property merely cross-reference separate leads. This prevents shared contact details from merging different enquiries, but a production model should still separate `Contact`, `Opportunity`, and `Property` and support an operator-reviewed merge/split workflow.
- **Database constraints do not cover every concurrency invariant:** provider message and analysis ids have useful uniqueness constraints, but normalized property addresses, one-current-proposal-per-lead, and one-current-calendar-link-per-lead are largely enforced by application flow. Stronger unique/partial indexes, upserts, and row-level locking are needed under concurrent workers.
- **Address and zone matching are intentionally simple:** lower-cased address strings and exact postal-code mappings are deterministic for the demo but do not handle address aliases, unit formatting, missing/incorrect postal codes, international formats, or polygon boundaries. Canonical address parsing, geocoding, and optionally PostGIS are the natural next step.
- **Retry policy is coarse:** transient retries currently use a short exponential delay but do not classify authentication, validation, rate-limit, timeout, and provider failures separately. Production should retry only eligible errors, honor provider retry headers, add jitter/timeouts, and use circuit breaking where appropriate.
- **AI contracts still need tightening:** structured Zod output prevents malformed top-level responses, but values such as `missingFields` and `propertyType` remain free-form. Constrained enums, stronger normalization, pinned production models, and live eval gates are required; the default free OpenRouter model is suitable for setup and smoke testing, not an assumed quality baseline.
- **Observability is local rather than operational:** audit rows, job errors, dashboards, and console output make the demo inspectable, but there are no distributed traces, correlation ids across provider calls, SLOs, alerts, latency/error metrics, or dead-letter dashboards. These should be added before operating the pipeline unattended.
- **PII and secret management need a production policy:** Google refresh tokens are encrypted at rest, but raw email payloads, names, email addresses, phone numbers, and property addresses are stored in PostgreSQL. Production requires managed KMS/key rotation, retention and deletion policies, encrypted backups, access auditing, secret redaction, and a documented data-processing policy.
- **The Gmail sync service has broad orchestration responsibility:** one service currently coordinates discovery, provider retries, MIME parsing, AI extraction, persistence, consolidation, zone resolution, proposal generation, and draft synchronization. This keeps the take-home easy to follow, but production should split it into resumable state transitions such as `discovered -> persisted -> analyzed -> matched -> proposed -> synced`.

## Test plan

Automated coverage:

- unit tests for signed sessions, credential/role checks, MIME parsing, OAuth state, AI provider selection, structured lead input, same-thread association/cross-reference rules, zone/lifecycle behavior, proposal escaping, appointment validation, and demo fixtures;
- demo workflow tests for in-zone injection, outside-zone handling, dynamic proposal generation, and idempotent replay;
- Playwright smoke coverage for `/ops`, `/monitor`, and the demo injector interaction;
- `pnpm check` as the lint, TypeScript, unit-test, and offline scorer/dataset consistency gate;
- `pnpm build` as the production compilation gate.

The dedicated [`evals/`](evals/README.md) harness adds versioned adversarial datasets and model-level gates for field accuracy, hallucinations, missing fields, zone impact, confidence calibration, proposal grounding, unsupported claims, latency, tokens, and estimated cost. `pnpm eval:selftest` validates only scorer/dataset consistency against golden fixtures; it does not evaluate a model. Live runs preserve provider/model/prompt metadata and can be compared against a prior report.

Manual integration acceptance:

1. Send one real in-zone enquiry to the fake Gmail mailbox and sync it.
2. Confirm structured property data, matching zone, dynamic services, and a Gmail draft.
3. Review/edit the draft and confirm the same Gmail draft is updated rather than duplicated.
4. Schedule and then reschedule an appointment; confirm the attendee invitation and one Calendar event.
5. Move the lead to `warm`, then verify `/monitor` contains the lead and appointment without mutation controls.
6. Send an outside-zone enquiry and confirm it goes directly to `cold`.
7. Re-run sync and confirm message, lead, proposal, and event idempotency.
8. Revoke/disable one provider temporarily and confirm the error is visible without corrupting lifecycle state.

## Rough cost estimate at scale

Illustrative assumptions, in USD and checked on 27 August 2026:

- 10,000 new leads/month;
- two model calls per eligible lead, approximately 2,500 combined input tokens and 1,000 output tokens;
- Claude Haiku 4.5 at $1 per million input tokens and $5 per million output tokens, giving roughly **$75/month** for 10,000 leads or **$750/month** for 100,000 leads ([Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing));
- serverless PostgreSQL starts near free for a demo; Neon lists a typical intermittent Launch workload near $15/month and a representative high-load Scale workload near $701/month ([Neon pricing](https://neon.com/pricing));
- Gmail API standard usage currently has no additional cost under its threshold, but quotas apply and Google notes that over-threshold billing is planned later in 2026 ([Gmail API quotas](https://developers.google.com/workspace/gmail/api/reference/quota));
- application hosting, worker, logs, backups, and alerts are budgeted at roughly $40-250/month for a small production system and more with high availability.

This gives an order-of-magnitude total of **$120-350/month at 10,000 leads/month** and **$1,000-3,000/month at 100,000 leads/month**, before support, compliance, unusually large emails, or enterprise provider agreements. The database and model token counters should be measured in production before committing to a fixed budget.

## Actual hours spent

Around 15 hours

## Architectural choices

- **PostgreSQL:** transactional ingestion, unique constraints for idempotency, and a path to PostGIS if polygon zones are later required.
- **Polling** fewer Google Cloud moving parts and a predictable demo. Gmail Pub/Sub can replace it behind the gateway in production.
- **Human in the loop:** proposals are drafts only; the application does not send mail automatically.
- **Deterministic business rules:** AI extracts data and writes copy, but it does not decide deduplication or zone eligibility.
