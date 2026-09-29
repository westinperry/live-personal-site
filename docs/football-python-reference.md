# Archived Python deployment reference

This describes the earlier implementation. The production website now uses the Node/MySQL backend described in [Football deployment](football-deployment.md). No Python service is required.

# Football deployment and key rotation

## What is implemented

- `/tools/**` requires the existing portfolio session, including Budget and all Football pages/APIs. Login returns to the requested tool.
- Research, Fantasy, Game Replay, Bets, Query Lab and Settings live under `/tools/football` in the portfolio shell.
- Player and what-if lineup projections use **Sleeper only**. Custom player models, their artifacts/runtimes and automated lineup recommendations are not deployed. Bets keeps its separate model-odds calculations.
- Sleeper profile references and bet drafts live in Hostinger MySQL, keyed by the verified portfolio user. Draft revisions prevent conflicting tab/device writes. No football state is persisted in browser storage.
- NFL stats, plays, weather, source caches and persistent import jobs live on a Hostinger filesystem. Firebase Authentication remains the identity provider. No Firestore or Firebase Storage is used.

The original sibling `/football` directory is untouched. The service source is packaged in `services/football`; this does not mean the service is deployed. Its storage root is configurable and survives code deployments. The available 200 GB is sufficient for the measured ~18 GB current dataset plus working headroom, subject to other account use and backup retention. RAM/CPU and Python process support still need a VPS; storage capacity alone does not provide that runtime.

## Business Web Hosting: deployment status and diagnostics

The website runs as a managed Node.js app on Hostinger Business Web Hosting. Its
build runs MySQL migrations and builds SvelteKit. It does **not** start the Python
API or import worker. This repository contains their source and Docker setup,
but records no production deployment of those services or working production API
address. The earlier container checks were local tests, and those containers
were removed afterward.

Hostinger documents Python as requiring VPS hosting. To run this implementation,
deploy the Python API and worker on a separate host with persistent storage,
then configure the managed Node app with its HTTPS origin and matching service
key. `http://127.0.0.1:8000` in the Node app cannot reach a separate server or the
developer's computer. Google OAuth redirect URIs do not configure this connection.

Managed Node hosting does not provide manual npm commands over SSH. If a backend
has been deployed and a diagnostic is needed, temporarily use this deployment
build command in hPanel:

```bash
npm run build && npm run football:check
```

This runs the existing read-only football check after the normal build and writes
results to deployment logs. It fails the build if the check fails; restore
`npm run build` afterward. The normal build still applies database migrations.
The check needs the production variables available in the build environment,
and only proves connectivity from that environment. Running it in external CI
cannot prove that the production Node runtime can reach the API.

A diagnostic build or cron job cannot provision or keep the Python API running.
Resolve the missing backend deployment before adding repeated checks.

## 1. Rotate this credential

The deleted tracked file was `personal-website-751b9-54714070616b.json`. It contained a **Google/Firebase service-account private key**:

- Project: `personal-website-751b9`
- Service account: `firebase-adminsdk-fbsvc@personal-website-751b9.iam.gserviceaccount.com`
- Old key ID: `54714070616b56c2cc9af77159216d0809bcc337`

These identifiers are not the private key. The key itself is not reproduced here.

1. Open Google Cloud Console → select the project above → **IAM & Admin → Service Accounts** → the service account above → **Keys**.
2. Create a new JSON key for this same service account. Keep the download outside the repository.
3. In Hostinger's **server environment variables**, set `FIREBASE_PRIVATE_KEY` to the new JSON's `private_key`. Set/confirm `FIREBASE_CLIENT_EMAIL` from `client_email` (it stays the same if you use the same service account). The app accepts actual newlines or literal `\n` escapes. Update any local/CI deployment environment that uses the old credential too.
4. Restart/redeploy the portfolio. Run `npm run firebase:check` on the production host and verify Google login, logout and admin access.
5. Delete the **old key ID listed above** from the service account's Keys tab. Do not delete the service account or the new key. If that old key is already absent, it is already revoked; still confirm the current deployed credential works.
6. Remove old JSON downloads/deployment artifacts from places you control. Commit the source deletion and ignore rules in this change. Older commits still contain the revoked key: coordinate history cleanup with anyone using the repository; a history rewrite has not been performed here.

Google documents the create/delete procedure in [service-account key management](https://docs.cloud.google.com/iam/docs/keys-create-delete). Rotation has **not** been performed remotely by this implementation.

`PUBLIC_FIREBASE_API_KEY` is a browser Firebase API key, not this private credential. It does not need rotation merely because it appears in the client configuration; Firebase describes these keys as project identifiers rather than authorization secrets. Keep appropriate API restrictions. There is no evidence from this review requiring rotation of your Google OAuth client or MySQL password. See [Firebase API keys](https://firebase.google.com/docs/projects/api-keys).

A **new** `FOOTBALL_SERVICE_KEY` is also needed for the private Node-to-Python connection. Generate a fresh random value, for example `openssl rand -hex 32`, and put the same value in the portfolio and Python service environments. It is not a `PUBLIC_` variable and must never be committed.

## 2. Choose the Hostinger runtime

- If the portfolio runs on a **Hostinger VPS**, run the football containers on that host. The API publishes only `127.0.0.1:8000`.
- If the portfolio runs on **managed Node hosting**, run these containers on a Hostinger VPS and put a TLS reverse proxy in front of the API. Set the Node service URL to that HTTPS origin. Keep the Python port bound to loopback; allow only the TLS proxy, retain the service-key requirement, and restrict network access where feasible. No browser should call that hostname directly.

Python support is documented under [Hostinger VPS language support](https://www.hostinger.com/support/which-programming-languages-and-frameworks-are-supported-at-hostinger/). No Hostinger infrastructure, purchase, DNS or production environment was changed here.

## 3. Transfer the football data

Create a persistent Hostinger directory such as `/srv/football` with `data/` and `raw/` below it. The container runs as UID 10001; grant that UID read/write access to this directory. Do not use a public web directory or a disposable release folder.

On the workstation, create a consistent snapshot of the existing database using Python's SQLite backup API. Supply an explicit destination with enough free space:

```bash
python3 services/football/backup.py \
  /path/to/football/data/football.db \
  /path/to/staging/football.db
```

Transfer that snapshot to `/srv/football/data/football.db`. Transfer `football/raw/nflverse/` to `/srv/football/raw/nflverse/`; preserve adjacent checksum metadata. Optionally transfer `data/sleeper_players.json` (otherwise it is fetched on demand). Do not transfer virtual environments, research/model directories, `football.json` or `data/teams` exports.

Do not copy a live `.db` alone and omit its WAL. Keep the old local app available until the transferred dataset is verified. Users should connect their Sleeper profile again after website login; no username-based account migration is performed. Old browser-only bet drafts are not automatically imported because they have no authenticated owner; recreate those selections in the website.

## 4. Start the Python API and worker

From `services/football` on the VPS, create an untracked `.env`:

```dotenv
FOOTBALL_HOST_DATA=/srv/football
FOOTBALL_SERVICE_KEY=<new random secret>
```

Then:

```bash
docker compose up -d --build
docker compose logs --tail=50 api worker
```

`compose.yml` runs one API process with four threads and one import worker, with per-container resource limits. Measure workload on your VPS and adjust RAM/CPU limits if needed. Source imports stream to disk; the 17 GB database is not loaded into RAM in full. The service uses local SQLite WAL storage, not a shared network filesystem.

The worker persists job status in `data/jobs.db`, prevents concurrent workers with a filesystem lock, and retries interrupted imports on restart. API rate/concurrency and query-result limits protect the portfolio from expensive requests. Settings lets administrators queue the active NFL season using Sleeper's season state. Ordinary members see status only.

For a controlled historical backfill, stop the worker, run the CLI for explicit seasons, and restart the service/worker afterward to clear caches. Avoid running a CLI import concurrently with the worker:

```bash
docker compose stop worker
docker compose run --rm worker python main.py sync --year 2024 2025 2026 --refresh
docker compose restart api worker
```

For a scheduled refresh, run this same controlled procedure from a VPS scheduler with a non-overlapping schedule. Interactive queued refreshes remain available in Settings. Monitor failed jobs and available disk; configure backup retention so several 17 GB snapshots do not consume the entire allowance.

## 5. Configure and deploy the portfolio

Add server variables to Hostinger:

```dotenv
FOOTBALL_SERVICE_URL=http://127.0.0.1:8000
FOOTBALL_SERVICE_KEY=<same new random secret>
```

For separate hosts, replace the URL with the TLS API origin, such as `https://football-api.example.com` (no path). Remote plaintext HTTP is rejected. Keep the existing Hostinger MySQL variables, `ORIGIN`, Firebase server credentials and public Firebase settings.

Back up MySQL, then run the usual deployment build against the intended database. `npm run build` applies migration `006_football.sql` before building; alternatively run `npm run db:migrate` then `npm run build:app`. The migration adds `football_profiles` and `football_bet_drafts` only. It does not move portfolio content or remove existing users/sessions.

Start the portfolio with the existing `node build` command. Unconfigured/unreachable football service calls return a controlled error while the public portfolio remains available. No data or credentials are bundled into static assets.

## 6. Production acceptance and rollback

Verify before calling deployment complete:

1. Signed-out direct visits to Football, nested Football routes and Budget go to login. Direct API requests return 401. After desktop/mobile Google sign-in, the original tool opens.
2. Two ordinary accounts can connect different Sleeper references and save independent bet drafts. Reload and a second device recover the same account's draft. A conflicting tab gets a visible save error.
3. Research and Replay use the transferred dataset. Fantasy offers only Sleeper projections. Query Lab rejects private tables and write operations. Ordinary users cannot queue sync.
4. Direct calls to the Python service without the service key or verified context fail. Both hosts use HTTPS when separated.
5. Restart the API and worker, verify drafts/import status persist, and perform a restore drill.

Back up Hostinger MySQL, `football.db` and `jobs.db` through consistent database backups, plus raw metadata/files. SQLite backups must include current WAL data using the backup API. Store retained backups on Hostinger under the same storage policy. Restore into a separate directory and verify integrity before switching services to it.

Rollback: stop the football worker and return the portfolio/service to the prior release. Keep the additive MySQL tables and persistent data; do not drop users or drafts. Remove the football link if the old release does not provide it. No automatic destructive down-migration is supplied.

## Local checks

```bash
npm test
npm run check
npm run build:app
node scripts/test-football-browser.mjs
cd services/football
uv run pytest -q
```

`test-football-browser.mjs` checks real screen modules in Chromium with deterministic provider fixtures; it does not bypass production auth. MySQL integration verification is in `scripts/test-football-db.ts` and requires an explicitly supplied disposable `FOOTBALL_TEST_DATABASE_URL` ending in `_test`. It drops its test tables. Never point it at your portfolio database.

## Verification completed for this change

- Portfolio: 68 Vitest tests pass; Svelte check reports zero errors/warnings; `build:app` passes.
- Football: 92 pytest tests pass, including Sleeper scoring, API authentication, admin-only sync and interrupted-job recovery.
- Real isolated MySQL 8.4: migration, draft persistence, user/week isolation, concurrent revision conflicts and account deletion cascades pass.
- Chromium: migrated screen mounts, SQL results, empty replay, Sleeper player/team projections, draft save/restore, account/week isolation, conflict display and cleanup pass. Browser storage writes were disabled during the test.
- Built SvelteKit server: anonymous page/data/API access and encoded-path protection pass (`node scripts/test-tools-production.mjs`).
- Production Python image builds. A real Node gateway call to Gunicorn returns the catalog; a direct unauthenticated request returns 401. Compose configuration validates with required variables supplied.

Production Google login, Hostinger network/filesystem behavior, the full 17 GB transfer and production load/restore checks still require the deployed environment. All test databases and running test containers created for this work were removed afterward.
