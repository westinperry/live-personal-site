# Football on Hostinger Business Node.js hosting

## Deploy

1. In the existing Node app's deployment settings, select **Node.js 24.x** (24.10 or newer). Query Lab uses its built-in SQL authorization API. No hosting upgrade is required.
2. Keep the existing MySQL and Firebase environment variables. Football uses the same MySQL connection as the website.
3. Keep **`npm run build`** as the build command and **`node build`** as the start command. The build applies `007_football_node.sql` before compiling the app.
4. Redeploy the updated source from the usual GitHub or file-upload workflow.
5. Sign in as an administrator and open **Football → Settings**. Click **Import all seasons** to queue every missing complete season from the provider's latest NFL season back to 1999, including full play-by-play. Seasons whose statistics and replay revisions match are skipped.
6. Keep the page open while importing. The queue and current step are saved in MySQL. Use **Pause after this step** to stop safely, then **Resume all seasons** to continue, including after reopening the page. A failed step or storage limit stops the queue and preserves existing history.
7. Use **Refresh latest season** for new games and statistics; the provider selects the NFL season. For a specific year, expand **Import or refresh a specific season**. Starting a latest-season or specific-season import replaces the pending queue; **Import all seasons** can rebuild it from seasons still missing complete data.

`FOOTBALL_SERVICE_URL`, `FOOTBALL_SERVICE_KEY`, Docker, Python, a VPS, SSH commands, and a separately scheduled worker are no longer part of the website deployment. Old service variables may be removed from hPanel. The old Python source remains in `services/football` as a reference and is not invoked by the website.

Hostinger supports selecting Node 24 in its [deployment settings](https://www.hostinger.com/support/how-to-select-the-node-js-version-for-your-application/).

## Complete data in MySQL

All durable football data lives in MySQL:

- `football_sources`: original source bytes in chunks of at most 1 MiB. CSV.GZ inputs retain their original compression; no source columns are filtered.
- `football_datasets`: compressed JSON snapshots and small indexes. Each replay game retains every parsed source field, including fields not displayed by the replay UI.
- `football_seasons`: the active statistics and replay revisions for every imported season.
- `football_import`: resumable import state.
- `football_provider_cache`: cached Sleeper/provider responses across app restarts.
- Existing `football_profiles` and `football_bet_drafts`: account-specific data with the same ownership and revision checks as before.

No age-based retention or three-season cap is applied. A successful refresh replaces obsolete revisions of that season; it does not delete other years. Failed imports preserve published snapshots. Statistics and replay publish separately, so a missing new play-by-play release does not break research or remove the previous replay. Optional postseason sources retain the previous import if the provider temporarily stops publishing them.

Downloads use disposable temporary files while streaming and parsing. These files are deleted after processing. A redeployment does not lose the MySQL archive, and no persistent private filesystem path is required.

The local source archive inspected during development was about **515 MB**, versus about **18 GB** for its expanded SQLite database. A full 2025 integration import retained the original source bytes and more than 300 fields per play. Lossless compression makes the complete data much smaller; actual MySQL usage still needs monitoring as history grows.

## Storage and processing limits

The account's 200 GB disk allowance is separate from its MySQL database size allowance. Hostinger currently lists 3 GB per database for web hosting, while existing plans may have different limits; confirm the specific database allowance in hPanel. See [Hostinger plan limits](https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/).

`FOOTBALL_STORAGE_MB` defaults to **2048 MiB of compressed football payloads**, leaving room for database overhead, provider caches, account tables, and a replacement season during refresh. The maximum accepted configuration is 2560 MiB. This is a guardrail, not a claim that every account has that much free database space. The app stops with an explicit error at its budget and keeps existing history. It never trims fields or older seasons to make an import fit. Provider caches have a separate bounded budget and may be refetched after expiry.

Imports stream original files to temporary storage, persist small raw chunks, and index one replay game at a time. Large statistical sources have explicit per-step memory limits. Import steps run inside authenticated requests and are serialized with a MySQL lock; no background daemon or cron is needed. A lost response can be retried without advancing the wrong step. After a server restart, Resume continues the last persisted step.

Query Lab runs read-only SQL over an isolated in-memory copy of the selected season, in a short-lived Node process. It has no database credentials and cannot read MySQL users, sessions, drafts, server files, or extensions. Play queries select a week, with full fields available in `details`. All imported seasons are selectable. Execution is limited to two seconds, 5,000 output rows and 4 MiB of results; excessive queries are terminated. These are request limits, not storage retention rules.

## Google sign-in URIs

In Firebase Authentication → Sign-in method → Google, find the Web client ID. Edit that matching OAuth web client in Google Cloud project `personal-website-751b9`.

Authorized redirect URIs (preserve other valid existing entries):

```text
https://westinperry.com/__/auth/handler
https://www.westinperry.com/__/auth/handler
https://personal-website-751b9.firebaseapp.com/__/auth/handler
```

Authorized JavaScript origins:

```text
https://westinperry.com
https://www.westinperry.com
```

Firebase Authentication → Settings → Authorized domains:

```text
westinperry.com
www.westinperry.com
personal-website-751b9.firebaseapp.com
```

The HTTPS app uses its current host as the Firebase auth domain. Both website hosts currently serve the auth helper, so both callback URIs need registration. The registration fixes `redirect_uri_mismatch`; it is independent of football data storage. See [Firebase redirect guidance](https://firebase.google.com/docs/auth/web/redirect-best-practices).

## Verification and operations

Local development checks:

```bash
npm test
npm run check
npm run build:app
node scripts/test-football-browser.mjs
```

`scripts/test-football-node-db.ts` imports the complete cached 2025 sources into an **explicit disposable MySQL database ending in `_test`**, verifies exact raw bytes, API results, and interrupted-refresh isolation. It drops only football tables in that test database. It is not a production deployment command.

On managed hosting, Settings provides import progress and compressed storage usage in the browser. If additional diagnostics are needed, temporarily use `npm run build && npm run football:check` as the hPanel deployment build command, then restore `npm run build`. The diagnostic can fail a deployment; it is optional and requires the production environment variables in that build environment. Running checks from external CI does not prove connectivity from the live runtime.

Back up MySQL through Hostinger, including all football tables. Test a restore to a separate database. Reverting the code to the old Python-dependent build would restore the old service requirement; retain the new tables and backup when rolling back. No destructive down-migration is supplied.

Production deployment, real account sign-in, hPanel database headroom, and hosting request timing must still be verified on the live environment. Local test success is not a claim of a completed production deployment.

## Validation of the Node migration

- 90 automated tests pass; Svelte/TypeScript checks report no errors or warnings.
- The production build and browser screen checks pass, including protected Tools routes and draft ownership/conflict handling.
- A complete cached 2025 season imports into isolated MySQL: 22,563 statistical records and 48,771 plays, using about 59 MiB including original downloads and indexes. The original play-by-play download is preserved byte for byte.
- Importing 1999 also succeeds and retains the previously imported 2025 revision. Failed refreshes preserve the published season.
- Real imported data passes full-field play queries, JSON table functions, player-history lookup, betting boards, and parlay evaluation. SQL tests cover unauthorized reads, writes, file attachment, extensions, oversized functions, multiple statements, and recursive-query termination.
- Commit/retry tests cover lost commit responses, rollback, concurrent imports, and cleanup failures.

The Node betting model preserves the previous pre-week information cutoff and statistical formulas. Its random-number generator has a new model version, so Monte Carlo quotes can differ from the earlier Python implementation.
