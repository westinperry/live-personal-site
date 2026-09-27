# Football integration review and plan

Implementation update: The user approved implementation with custom player models and lineup optimization removed. The deployed integration provides Sleeper projections only. Durable sync jobs use a separate Hostinger SQLite database; personal profiles and drafts use Hostinger MySQL. See [deployment instructions](football-deployment.md) for the implemented topology and remaining production setup. The review below is the original planning record.

Reviewed: 2026-09-27. Scope: `../football` and `live-personal-site`, with targeted inspection of the model runners in `../football-model-lab`. This is a review and implementation plan; application behavior and production services have not been changed.

## Recommendation

Build the football interface as SvelteKit pages beneath `/tools/football`. Reuse the portfolio's Firebase Authentication session and Hostinger MySQL user records. Retain the tested Python football engine behind a private API on a Hostinger VPS, with its SQLite database and all durable files on Hostinger storage.

**All Tools pages and APIs must require a valid portfolio session. All application persistence stays on Hostinger. Use Firebase Authentication only for identity and session verification; use neither Firestore nor Firebase Storage.** Firestore is a separate database product and is not needed for authentication.

The current Hostinger plan has not been confirmed. Python deployment is the main infrastructure decision, not a reason to redesign the football calculations immediately.

## 1. Review findings

Severity describes the risk of deploying this code as a shared website. The football app explicitly describes itself as a local development app.

| Priority | Finding and evidence | Required action |
| --- | --- | --- |
| Critical | A service-account JSON containing a private key is tracked in the portfolio repository (`personal-website-751b9-54714070616b.json`). Confirmed with `git ls-files`; key values were not printed. The ignore pattern only covers a different filename format. | Replace the credential in Hostinger server environment variables, verify authentication, revoke/delete the old key, remove the file from tracking, and add an explicit ignore rule plus secret scanning. Assess Git history and any shared copies; removing the current file alone does not revoke the key. No claim is made that the key was publicly exposed or remains valid. |
| High | `src/hooks.server.ts:5` resolves sessions but never denies Tools access. Football and Budget are unguarded placeholder pages. | Enforce the entire `/tools` route subtree in the server hook, including direct requests and data requests. Apply the same protection to its APIs. |
| High | `../football/football/server.py:432` accepts an existing username without proof of identity. `database.py:209` seeds `Westin`; sessions live in a process dictionary. | Remove this auth flow from the deployed service. Use verified portfolio users; never map all visitors to `Westin` or match users by email/name. |
| High | `server.py:550` starts a data refresh without authentication. Catalog, record, search, periods, and sync status are also public; HTML is served without auth at line 304. | Close every direct access path. Require admin permission to start global sync; authenticated members may read sanitized import status. |
| High | `../football/web/bets.js:19–28` stores drafts in browser localStorage, keyed only by season/week. Different signed-in users in one browser would share drafts. | Persist drafts in Hostinger MySQL, owned by the portfolio user ID. Stop durable browser storage for football state. |
| High | `projections/weekly_edge.py:39–55` needs a sibling `football-model-lab/.venv/bin/python`, model-lab code/artifacts, and a second runner under `football/research/weekly_edge_v2`. These are outside the basic Python dependencies. | Package both inference runtimes and their exact trusted model artifacts; replace workstation-relative paths with deployment configuration. A football-only source copy is insufficient. |
| Medium | `SyncJob` uses a daemon thread and process-local status/lock; a restart loses status and multiple workers could each start a sync. | Use a durable job record and one dedicated worker with an interprocess lease/lock and restart recovery. |
| Medium | The app uses `ThreadingHTTPServer`, synchronous provider calls and up-to-90-second inference subprocesses. The bets cache holds its lock while calculating. | Introduce a production API server, bounded work queues, request limits and isolated compute. Keep expensive requests off portfolio workers. |
| Medium | Sleeper caches have TTLs but no general size bound. Its player-directory refresh uses one shared `.tmp` filename without a write lock (`sleeper.py:122`). | Bound cache entries, coalesce identical requests, and serialize directory refresh or use unique temporary files plus atomic rename. |
| Medium | Every football page assumes root-level paths, global CSS, direct DOM listeners and a second login/logout UI. | Port screens to Svelte components with scoped styles, lifecycle cleanup and prefixed API paths. |
| Medium | Login redirects only to `/` or `/admin` (`src/routes/login/+page.server.ts`), losing the requested tool URL. | Add a validated local return destination and preserve it through Google popup and mobile redirect sign-in. |
| Medium | Two existing portfolio auth tests fail before asserting authorization because their mocked event lacks `url` (`tests/authorization.test.ts:31`). | Correct the fixture and add actual Tools protection coverage. This test failure does not itself prove broken admin authorization. |

### Existing work worth preserving

- Portfolio auth validates Firebase identity/revocation and a local MySQL session hash, and reads the current admin flag. Logout invalidates the local session. User identity is based on verified Firebase UID.
- Football imports use parameterized SQL, transactions, stable player/game identities, JSON stat fields, indexed lookups and streamed play imports. Raw download metadata includes source URLs and checksums.
- Query Lab already uses read-only SQLite, a view/function authorizer, disabled extensions, a two-second progress limit, a 5,000-row limit and a 100-column limit (`database.py:261`). Preserve these controls and add byte/memory/concurrency limits.
- Replay takes a consistent game snapshot and reconstructs event-relative totals without using final scores. Preserve reverse navigation and missing-data semantics.
- Projection tests protect prior-week cutoffs and server-resolved lineup ownership. Bets tests cover push handling, contradictory legs and temporal cutoffs.
- Source inspection found no Firestore or Firebase Storage use in the portfolio application. Its `localStorage` server adapter is a filesystem adapter, not browser storage.

## 2. Feature and route map

All browser-facing football URLs remain under `/tools/football`. Keep the portfolio header and add a football subsection navigation. Mark Football active for nested routes as well as the landing page.

| Existing feature | Proposed page | Scope to preserve |
| --- | --- | --- |
| Research desk | `/tools/football` | Player/team comparison, up to six columns, seasons, REG/POST, week/game modes, search, null versus zero display |
| Fantasy | `/tools/football/fantasy` | Sleeper profile reference, leagues, rosters, standings, matchups, NFL slate and transactions |
| Predictions | Within Fantasy league workspace | Local models, Sleeper projection, both Weekly Edge variants, player/team comparison, actuals and legal lineup recommendations |
| Game Replay | `/tools/football/replay` | Catalog, game selection, event navigation, autoplay, field, scores and player totals |
| Bets lab | `/tools/football/bets` | Model odds, alternate lines, passing props, correlated parlay evaluation and per-user saved drafts |
| Query Lab | `/tools/football/query` | Existing restricted football analytics SQL and schema help |
| Settings | `/tools/football/settings` | Own Sleeper reference and data freshness; admin-only global sync controls |

Use `/tools/football/api/...` for browser JSON endpoints. Namespace the existing catalog, periods, search, record, weather, fantasy, replay, bets and query contracts there. Remove the legacy `/api/auth/*` contract rather than preserving a second session system. Reject legacy root `/api/*` football routes on the public deployment.

New contracts:

- Draft GET/PUT/DELETE: `/tools/football/api/bets/draft?season=...&week=...`; derive ownership from `locals.user.id`.
- Sync POST: `/tools/football/api/sync`; admin-only, creates a durable job and returns HTTP 202 with an ID.
- Job GET: `/tools/football/api/jobs/:id`; personal jobs require ownership, global sync status exposes only sanitized shared fields.
- Expensive inference POST: enqueue and return a job ID; the UI polls with cancellation support. Small local predictions can remain synchronous after measurement.

Query Lab remains available to signed-in users, matching the request for Tools access. It can query only shared football analytics. Import administration remains restricted to administrators because it mutates shared data.

## 3. Authentication and service boundary

```mermaid
flowchart TD
    B[Browser] --> S[SvelteKit on Hostinger]
    S --> F[Firebase Authentication]
    S --> M[Hostinger MySQL: users, sessions, preferences, drafts, jobs]
    S --> P[Private Python football API on Hostinger VPS]
    P --> D[Hostinger persistent SQLite and files]
    W[Hostinger football worker] --> D
    W --> M
    P --> E[Sleeper and weather data providers]
    W --> N[nflverse source downloads]
```

1. Keep `validateSession` as the single browser authentication entry point. Before resolving requests, protect exactly `/tools` and `/tools/…`, using a path-boundary check or equivalent route policy. This includes Budget and future tools.
2. Redirect anonymous page/data navigation to `/login?next=<encoded local destination>`. Return JSON 401 for API requests and 403 for authenticated users lacking the required permission. Recheck permission inside sensitive actions/endpoints.
3. Validate `next` against same-origin Tools routes; reject external origins, protocol-relative URLs, backslashes and malformed/encoded bypasses. Preserve path and query through the Google redirect, and use a safe fallback. Do not accept a client-supplied admin destination as permission.
4. Share only safe user display data with the browser. The SvelteKit server resolves the user's Sleeper reference and owns personal MySQL reads/writes.
5. SvelteKit calls a fixed private Python origin through an endpoint/method allowlist. Strip browser identity headers and cookies. Authenticate internal calls with a rotated server credential or signed, short-lived request envelope. Send only server-derived identity/role/context; the Python service must reject untrusted requests before doing work.
6. On one VPS, bind Python to loopback or a private container network. Across Hostinger hosts, use TLS and authenticated service requests, restrict network access where possible, and expose no alternate unauthenticated backend or legacy static server.
7. Explicitly validate Origin/CSRF for cookie-authenticated JSON mutations as well as form actions. Keep same-origin browser calls and restrictive CORS. Apply body size, query, rate and concurrency limits before expensive work.
8. Return `Cache-Control: private, no-store` for protected pages, data and APIs, including auth errors. Do not put football data in public static files, prerendered pages or a publicly readable DB path. Clear client state on logout/account changes and discard stale responses.

SvelteKit documents session resolution through server hooks and `locals`: [Auth](https://svelte.dev/docs/kit/auth), [Hooks](https://svelte.dev/docs/kit/hooks). A shared layout can organize the UI, but the server guard and endpoint checks enforce access.

A Sleeper username/ID resolves public read-only data; it does not prove ownership of that Sleeper account. Label this as a linked profile reference, preserve active-season league checks, and make no Sleeper transactions. Website-owned drafts/preferences are private to the authenticated portfolio user regardless of the chosen Sleeper profile.

## 4. Hostinger storage design

| Data | Durable location | Ownership/access |
| --- | --- | --- |
| Existing users, permissions, session hashes | Existing Hostinger MySQL | Existing Firebase UID to local user ID mapping |
| Sleeper reference and preferences | New `football_profiles` in Hostinger MySQL | One row per `users.id`; no username-based ownership |
| Bets drafts | New `football_bet_drafts` in Hostinger MySQL | Unique `(user_id, season, week)`; validate legs/stake, optimistic version field |
| Sync and inference jobs | New `football_jobs` in Hostinger MySQL | Requested-by user, job type, status, lease, attempts, timestamps and sanitized errors |
| NFL entities, schedules, stats, plays, weather and import provenance | Persistent SQLite on Hostinger VPS | Shared football data; restricted service access |
| Raw nflverse cache and metadata | Persistent Hostinger filesystem | Worker write access; never web served |
| Sleeper directory, durable job results, model files/manifests | Persistent Hostinger filesystem | Bounded retention; results accessed through owner-checked endpoints |
| Backups and logs | Hostinger storage with restricted access | Defined retention and restore verification; redact secrets |

Suggested migration: `database/migrations/006_football.sql` if that filename remains available at implementation time. Match the existing `users.id` SQL type exactly and define foreign keys/deletion behavior. Store JSON payloads with explicit schema/version validation. All draft reads and writes include `user_id`; never trust a body-supplied owner.

SQLite on a Hostinger VPS satisfies the Hostinger storage requirement. Keeping it initially preserves SQL analytics and the existing Python model/import code. Replacing it with MySQL is a separate migration involving SQL dialects, JSON operations, query sandboxing and model readers; it offers no automatic authentication benefit. Keep private account tables out of the football analytics database.

Use configurable absolute locations such as `FOOTBALL_DATA_DIR`, `FOOTBALL_RAW_DIR`, `FOOTBALL_MODEL_DIR` and an inference interpreter setting. Today the code combines source and storage under one root, so refactor path access across the CLI, server, imports and model runners together. Keep data outside release directories and version control. Use local persistent storage for SQLite WAL, not a shared network filesystem. Start with one controlled import writer.

### Footprint and migration

Measured locally with `du`, rounded; these are disk use figures, not RAM requirements:

- `football/data/football.db`: about **17 GiB**; `football/data` totals about **18 GiB**.
- Raw cache: about **515 MiB**. Sleeper player directory: about **14 MiB**.
- Legacy `football.json` and `data/teams` exports: about **875 MiB combined**, no longer needed by the app.
- Detailed model research directory: about **129 MiB**. Sibling model lab: about **345 MiB**, including development/runtime content.

Inventory rows, seasons, indexes, database integrity and exact required model files before transfer. Do not copy the whole working directory. Keep source caches/provenance and required inference artifacts; omit redundant exports and rebuild virtual environments on the host. Never silently drop historical seasons to fit a plan.

Create a SQLite backup using its backup API or a controlled stopped/checkpointed snapshot; do not copy only a live `.db` file and lose WAL contents. Verify the restored DB and representative comparisons/replays. Budget room for the live database, backup, imports/WAL growth and release staging; final VPS sizing requires load/RAM measurements.

Migrate the local `Westin` Sleeper reference only through an explicit mapping to the owner's verified portfolio account. Do not auto-match names or email. Legacy browser drafts have no reliable account ownership: offer an explicit signed-in import preview, validate on the server, and remove the old browser key after a successful import. Cross-origin browser storage cannot be migrated from the server. Normal operation saves no football records in localStorage or IndexedDB; transient UI memory and auth redirect markers are separate from application persistence.

## 5. Runtime and hosting decision

Hostinger's current documentation places Python hosting on VPS plans and describes managed Node hosting separately: [language support](https://www.hostinger.com/support/which-programming-languages-and-frameworks-are-supported-at-hostinger/), [Node hosting options](https://www.hostinger.com/support/node-js-hosting-options-at-hostinger/). The following deployment choices are recommendations based on those capabilities; the user's actual account was not inspected.

- **Portfolio already on VPS:** run SvelteKit, a private Python API and a dedicated worker on that VPS, with durable Hostinger volumes and supervised restarts. Preserve existing MySQL and photo storage.
- **Portfolio on managed Node:** retain it there and add a Hostinger VPS for Python/data, using the authenticated TLS service boundary above. This preserves the portfolio deployment. Moving the whole site to that VPS is an alternative if operating one host is preferred.
- **Managed Node only, no VPS:** full parity needs a substantially larger TypeScript/MySQL port plus a workable model inference/import strategy. Do not claim a static upload or an iframe will run the Python pipeline. Confirm infrastructure constraints before committing to that branch.

Replace `http.server` with a production Python API layer (for example an ASGI application) while keeping domain functions and payload semantics. Pin dependencies and package startup/health checks. Production workers must not load arbitrary client-provided model paths or serialized models.

Move global sync into a durable worker. Track lease expiry and interrupted jobs, make retries idempotent, retain transactional imports, and bump a dataset revision after success to invalidate dependent caches. Handle the NFL season rollover explicitly instead of blindly treating the UTC calendar year as the active season. Provide admin backfill by validated season and scheduled current-season refreshes.

Package both Weekly Edge variants, manifests, hashes, scoring settings and the recorded activation metadata. Verify the selected runtime on a clean host. The detailed model README documents an accepted evaluation regression; preserve that provenance rather than silently retraining or claiming a new evaluation passed. No training runs inside a web request.

Keep CPU, memory and wall-time limits on inference and Query Lab. Row limits alone do not bound a huge SQL string result or sorting memory. Keep serving valid imported data when Sleeper/weather is unavailable and show freshness/errors without fabricating results. Retain model limitations and data attribution in the UI.

## 6. Implementation sequence and completion gates

### Phase 0 — deployment prerequisites

- Confirm Hostinger plan, available persistent disk/RAM, process supervision, job scheduling, internal networking and backup facilities.
- Rotate the tracked service-account credential; clean tracking/ignore rules and assess history.
- Establish source versioning for football: this directory currently has no separate `.git`; do not accidentally add its generated data to the parent workspace repository.
- Fix the two failing portfolio unit-test fixtures. Save baseline payloads from representative football fixtures.
- Choose a reproducible source layout: recommended `live-personal-site/services/football` for the Python package/API/worker/tests, with pinned inference code included as a package. Generated data and model binaries remain outside source releases.

**Gate:** reproducible build/test baseline, safe credential deployment and confirmed hosting topology. No hosting purchase or production change is part of this review.

### Phase 1 — protect all Tools

- Add the server Tools policy, shared helpers and protected API namespace.
- Add safe login return URLs and a shared Tools/Football navigation layout.
- Test anonymous, ordinary-user, admin, expired, revoked and logged-out sessions across Tools routes, data requests and direct API calls.

**Gate:** anonymous users cannot access Budget, Football or any new Tools data; ordinary users can use tools but cannot trigger global sync or edit portfolio content.

### Phase 2 — package data and Python service

- Separate HTTP handlers from football domain services and remove local auth from the deployment entry point.
- Add explicit configuration, production server, internal service authentication and typed browser API contracts.
- Create the MySQL profile/draft/job migration and repositories. Keep personal state owned by SvelteKit; grant the worker only needed job-table access.
- Transfer a verified SQLite snapshot and source metadata to persistent Hostinger storage; install inference dependencies/artifacts.
- Add a durable sync worker, dataset revision and bounded caches.

**Gate:** the service starts from a clean release, rejects unauthenticated internal calls, survives restart, and produces baseline-equivalent results without Firestore.

### Phase 3 — migrate the football interface

Port in this order: Research → Replay → Fantasy and local/Sleeper predictions → both Weekly Edge models → Bets and draft persistence → Query Lab → Settings/admin sync.

Use Svelte components for comparison columns, filters, player details, league panels, replay controls and bet slips. Preserve mobile behavior, keyboard support, loading/empty states, abortable requests, listener/timer cleanup, missing values and source attribution. Keep all feature routes in the portfolio shell.

**Gate:** every existing user-facing feature has a matching protected route and regression coverage. Deployments may stage features behind flags, but full integration is not complete while either model or another feature is omitted.

### Phase 4 — staging and cutover

- Run the acceptance matrix below against staging on the chosen Hostinger topology.
- Measure memory, latency, concurrent reads during sync and disk growth on the full dataset. Set resource budgets from measurements.
- Verify Google sign-in on desktop and mobile, return to a nested football page, and account isolation across logout/login.
- Restore a backup into a clean environment and test a worker restart during a job.
- Release with additive DB migrations and a football feature flag. Retain the previous app/service release and verified data backup.
- On rollback, disable football routes/workers and restore the prior service code as compatible; preserve users/drafts and avoid destructive automatic down-migrations. Revert data only through an explicit restore procedure.

**Gate:** all features, authorization, storage ownership, operations and restore tests pass; then switch production traffic.

## 7. Acceptance matrix

| Area | Required evidence |
| --- | --- |
| Auth | Direct page/API/data requests blocked without session; revoked/expired/logged-out cookies rejected; existing public portfolio pages remain accessible |
| Authorization | Member access to tools; admin-only global sync; forged identity headers rejected; internal Python API cannot bypass the portfolio session |
| Isolation | Two users with different Sleeper references/drafts; guessed draft/job IDs cannot read or mutate another user's state; logout/account switching clears stale UI |
| Login | Popup and mobile redirect preserve a validated nested Tools destination; external redirect attempts rejected |
| Persistence | Drafts survive refresh, another device and deployment; no Firestore/Firebase Storage application calls; durable app data stays on Hostinger |
| Import | Repeat import, rollback on malformed data, corrections, season/team isolation, no duplicate plays, interrupted job recovery, cache invalidation |
| Research/replay | Payload parity, REG/POST and traded-player handling, zero/null distinction, reversible event totals, no final-score leakage |
| Fantasy/models | Active-season league checks, league scoring, eligibility/ownership, prior-week cutoff, both packaged ML variants, unsupported model configuration errors |
| Bets | Existing odds/push/correlation tests, server validation of saved legs, draft owner isolation and recomputation after data/model changes |
| Query | Read-only view/function restrictions, no identity tables/files/extensions, timeout plus output-byte/memory/concurrency limits |
| Operations | Full-dataset load test, no portfolio starvation, provider outage behavior, restart recovery, backup restore and safe rollback |

## 8. Verification performed

- Football: `.venv/bin/python -m pytest -q` — **103 passed**.
- Portfolio: `npm test` — **39 passed, 2 failed**; both failures described above.
- Portfolio: `npm run check` — **0 errors, 0 warnings**.
- Portfolio: `npm run build:app` — **passed**. Used the compile-only command; `npm run build` also runs database migrations and was intentionally not used for this review.
- Inspected auth, routes, SQL/import/query boundaries, browser storage, provider caching, model deployment paths and local disk footprint.
- Browser suites, real Google sign-in, production Hostinger configuration, full-dataset integrity/load testing and real model inference were not run. Existing unit tests do not establish those outcomes.

Remaining decision: confirm the current Hostinger plan and choose the corresponding topology in section 5. The application/auth/storage plan above applies to either VPS arrangement.
