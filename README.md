# westinperry.com

A server-rendered personal archive built with SvelteKit, Svelte 5, TypeScript, MySQL 8, and the Node adapter. Public pages contain photographs, an archival Log, and a personal About page. Navigation is Photos, Log, About, and a Tools dropdown with authenticated Budget (`/tools/budget`) and Football (`/tools/football`) pages. Football includes Research, Fantasy with Sleeper projections, Game Replay, Bets, Query Lab and Settings. `/admin` is a server-authenticated editor for all site content.

## Prerequisites

- Node.js 24.10 or newer
- npm
- Docker with Docker Compose (for the local MySQL database)

## Local setup

Configure Firebase Authentication using the steps below before running `admin:create`.

```bash
cp .env.example .env
npm install
docker compose up -d
npm run db:migrate
npm run db:seed
npm run admin:create
npm run dev
```

Open `http://localhost:5173`. The seed is optional and clearly marks its Log and Elsewhere content as demo data. It installs ten local photo records across landscape, portrait, square, and panoramic ratios. Re-running it is safe for development.

The day-to-day commands are:

```bash
npm run check
npm run test
npm run test:e2e
npm run build:app
npm run preview
```

`npm run build:app` compiles without touching the database. `npm run build` runs pending database migrations and then compiles; use it only when the configured database is the intended target. `npm run preview` runs the adapter-node output from `build/`. Playwright's public tests run without credentials; set `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD` to include the protected CRUD/privacy workflow. Install its browser once with `npx playwright install chromium`.

To stop the local database without deleting its volume:

```bash
docker compose down
```

## Database

MySQL stores content and image metadata; it never stores image binaries. [`src/lib/server/db.ts`](src/lib/server/db.ts) owns a reusable `mysql2/promise` connection pool. Public repositories include `visibility = 'public'` in SQL, so private records and their metadata never enter public page data.

Versioned migrations live in [`database/migrations`](database/migrations). `npm run db:migrate` creates `schema_migrations`, runs unapplied SQL files in filename order, and records each successful migration. [`database/schema.sql`](database/schema.sql) is a clean first-install schema for phpMyAdmin and includes the matching `001_initial.sql` migration record, so the runner can safely continue with future migrations.

Connection configuration supports either `DATABASE_URL` or the separate `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` variables. Separate variables are preferred for Hostinger.

## Admin and authentication

Firebase Authentication handles email/password and Google login. Hostinger continues to run SvelteKit, MySQL, image storage, authorization, and all content reads and writes. No Firestore or Firebase Storage is used. Firebase Hosting can serve the optional custom auth subdomain. Firebase stores authentication account information (including email and password credentials).

### Firebase and Hostinger setup

1. Create a Firebase project and register a Web app. Enable Authentication > Sign-in method > Email/Password. Analytics is optional and unused by this app.
2. Add your production domain under Authentication > Settings > Authorized domains. Add `localhost` separately for local development.
3. The example configuration contains the Web app settings for `personal-website-751b9`. Set `PUBLIC_FIREBASE_API_KEY` and `PUBLIC_FIREBASE_PROJECT_ID` on Hostinger and in your local `.env`. See the mobile sign-in setup below for the same-origin auth handler.
4. Create a service account key under Project settings > Service accounts. Set its `client_email` and `private_key` as the server-only `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` environment variables both locally and on Hostinger. This app does not load service-account JSON files. Never commit the key or put it in a `PUBLIC_` variable.
5. Run `npm run db:migrate` against the intended Hostinger database before starting the updated app.
6. Create your user in Firebase Authentication > Users, then run `npm run admin:create` with the same Firebase and database environment. Paste the Firebase user's UID when prompted. This explicitly grants editor access in MySQL. Repeat for other trusted administrators.
7. For Google login, enable Authentication > Sign-in method > Google and choose a project support email. The login page includes a **Sign in with Google** button. For a new Google account, sign in once to create its Firebase user, then copy its UID from Authentication > Users and run `npm run admin:create`. Google users can log in immediately as ordinary users. Run the admin command only for people who should edit content. Allow popups in your browser and authorize the exact hostname you use locally (`localhost` or `127.0.0.1`).
8. Build and restart the app, then sign in at `/login`. Verify ordinary-user login/logout and admin-only editor/private media access before switching production traffic.

The browser signs in with Firebase using memory-only persistence, sends an ID token to the same-origin SvelteKit login action, and clears its Firebase state. The server checks revocation and recent authentication, creates or updates a MySQL user by verified Firebase UID, and issues a Firebase session cookie. New users default to ordinary users; login never grants admin permissions. Cookies are HttpOnly, SameSite=Lax, Secure in production, and expire after 14 days. MySQL stores only a SHA-256 hash of each session cookie. Requests validate both Firebase revocation status and the local session/user record and current admin flag. Logout deletes the local session, preventing reuse of that cookie. Setting a user's `is_admin` flag to false removes editor access on their next request while preserving their login. Disabling the Firebase user or revoking their refresh tokens also invalidates access.

The session exchange has basic per-process throttling; Firebase handles credential attempts. Keep SvelteKit's default CSRF origin checks enabled. On Hostinger configure `ORIGIN` to the canonical HTTPS site URL so the reverse proxy and login origin checks agree. Firebase outages fail closed for protected requests; public content without an auth cookie does not contact Firebase.

### Users and administrator permissions

Any valid Firebase user can sign in at `/login`. Google is the primary login option and creates a Firebase account on first use. Expand **See other options** to sign in with email/password or choose **Create an account**. Email signup checks password confirmation, creates the Firebase account, and signs the user in through the same server session flow. Firebase enforces the project password policy. All new users receive ordinary-user permissions. Ordinary users see **Log out** in the header. Administrators also see **Admin** and can open `/admin`.

MySQL `users` stores a unique Firebase UID, email, timestamps, and `is_admin` (false by default). `user_sessions` stores session hashes and expiry. No password hashes are stored. Email is profile data, not an authorization key; matching another user's email never transfers permissions. `npm run admin:create` grants editor access to the specified Firebase UID, creating the local user if needed. Only run it for trusted editors.

Run `npm run db:migrate` before starting the updated app. Migration `005_user_accounts.sql` renames the account/session tables and preserves existing administrators and sessions. New accounts default to ordinary users. Earlier migrations remain as database history. Signed-out visitors requesting `/admin` go to `/login`; signed-in ordinary users receive HTTP 403. All editor mutations and private media access require admin permission on the server.

See [Firebase session cookies](https://firebase.google.com/docs/auth/admin/manage-cookies).

## Photo storage

The local storage adapter is in [`src/lib/server/storage/index.ts`](src/lib/server/storage/index.ts). Its interface provides `save`, `delete`, `read`, and `getURL`, so an S3-compatible adapter can replace it without changing photo forms or database queries.

Uploads go to `UPLOAD_DIR` (default `./data/uploads`), which is gitignored. `/media/[key]` checks the photo row before reading the object: anonymous requests may fetch only public images, while authenticated admins may preview private ones. Uploads are limited by `MAX_UPLOAD_MB`, accept JPEG, PNG, and WebP, validate extension, declared MIME type, file signature, size, and empty content, and receive random storage names. Original filenames are metadata only. HEIC can be added later at the adapter/validation boundary without adding a fragile native dependency now.

The v1 adapter serves originals. Grids lazy-load images and use stored dimensions when known; heroes load eagerly. A future adapter can make `getURL` variant-aware (for example `getURL(key, { width: 1200 })`) to add generated thumbnails without changing gallery records.

To replace demo photography, sign in at `/admin`, upload your photographs, choose them under Site Settings, then delete the demo records. Deletion removes the database row first and then the object; any storage cleanup failure is logged and reported without resurrecting private metadata.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Optional full MySQL URL; overrides separate DB values |
| `DB_HOST` | MySQL hostname |
| `DB_PORT` | MySQL port, normally `3306` |
| `DB_USER` | Application database user |
| `DB_PASSWORD` | Application database password |
| `DB_NAME` | Database name |
| `PUBLIC_SITE_URL` | Canonical site origin |
| `UPLOAD_DIR` | Persistent image-object directory |
| `MAX_UPLOAD_MB` | Maximum upload size per file |
| `SESSION_COOKIE_NAME` | Session cookie name |
| `PUBLIC_FIREBASE_API_KEY` | Firebase Web app API key |
| `PUBLIC_FIREBASE_AUTH_DOMAIN` | Hosted Firebase auth domain for HTTP local development |
| `PUBLIC_FIREBASE_PROJECT_ID` | Firebase project ID (client and server) |
| `FIREBASE_CLIENT_EMAIL` | Server-only service account email |
| `FIREBASE_PRIVATE_KEY` | Server-only service account private key; literal `\\n` sequences are supported |
| `ORIGIN` | Canonical production HTTPS origin for adapter-node |

Run `npm run firebase:check` on the production host after configuring credentials. It validates the environment credentials, then makes a read-only Firebase Authentication API request. It prints a diagnostic code and safe hint; it never prints credential contents.

Never commit `.env`, production credentials, hashes, or tokens.

## Production / Hostinger notes

1. Use a Node.js 24-compatible Hostinger runtime and set all environment variables in the hosting control panel.
2. Create a MySQL 8 database/user. The host is commonly `localhost` when the app and database share the account, but use the value Hostinger provides.
3. Set the production database variables in the Node.js app deployment settings before building. Configure the Hostinger deployment build command as `npm run build`. It runs `npm run db:migrate` before `npm run build:app`. The migration runner records applied migrations, so repeated deployments do not rerun completed migrations.
4. Start the application with `node build` (the same command behind `npm run preview`). Set `NODE_ENV=production` so the session cookie is Secure.
5. Point `UPLOAD_DIR` at a persistent, writable directory outside disposable release folders. Back up both MySQL and this directory together. If the hosting plan does not provide durable filesystem storage, implement an S3-compatible adapter before accepting production uploads.
6. Configure the proxy to pass the original protocol/host and terminate HTTPS. Do not expose the Vite development server or local Docker database in production.

Docker Compose is development-only. Production contains no localhost-only client API, embedded credential, or browser-side secret.

## Project map

- `src/routes` — public pages, protected admin, and controlled media endpoint
- `src/lib/server/repositories` — SQL boundary, including explicit public filters
- `src/lib/server/auth` — Firebase verification, token sessions, and login throttling
- `src/lib/server/storage` — replaceable local object storage
- `database/migrations` — ordered database changes
- `scripts` — migration, seed, and admin utilities
- `tests` — Vitest security units and Playwright critical flows
- `static/demo` — generated development-only seed photographs

### Google sign-in on mobile

Google sign-in uses a full-page redirect on phones and tablets, and falls back to
that flow if a desktop popup is blocked. The browser finishes the Firebase
redirect and exchanges the ID token for the existing server session. No email
fallback or popup-setting changes are required.

The app serves `/__/auth/*` through a fixed Firebase upstream in the server hook.
It also serves `/__/firebase/init.json` from an explicit allowlist of public
Firebase settings; Firebase Hosting may not provide that endpoint.
The Firebase client uses the current site's host as `authDomain`, keeping the
helper and redirect storage on the same origin for Safari and other browsers
that restrict third-party storage. `PUBLIC_FIREBASE_AUTH_DOMAIN` is used for HTTP local development, where Google
sign-in uses a popup with the hosted Firebase helper. Production HTTPS uses the
current host and supports redirects.

Before deploying this flow:

- Add `westinperry.com` to Firebase Authentication's authorized domains.
- Add `https://westinperry.com/__/auth/handler` to the existing Google OAuth web
  client's authorized redirect URIs. Add the corresponding URI for any other
  HTTPS host used to sign in. For HTTP localhost, authorize `localhost` in
  Firebase and keep the hosted Firebase handler URI registered with Google.
- Ensure Hostinger forwards `/__/auth/*` and `/__/firebase/init.json` to this Node app and does not cache them.
- Keep `PUBLIC_FIREBASE_API_KEY` and `PUBLIC_FIREBASE_PROJECT_ID` configured in
  Hostinger. The server still needs the Firebase Admin credentials.

The `auth.westinperry.com` Hosting subdomain can remain configured, but this flow
uses the main website's auth handler. DNS changes for that subdomain do not
replace the Google OAuth URI registration above.

HTTP development cannot serve Firebase’s HTTPS-only helper on the same origin.
Use `PUBLIC_FIREBASE_AUTH_DOMAIN=personal-website-751b9.firebaseapp.com` locally.
To test mobile redirects locally, run a trusted HTTPS development server and
register its handler URI; ordinary HTTP development uses popup sign-in.

## Football

Football runs inside the existing Node app and stores its complete compressed source data, game records, provider caches and account state in MySQL. No Python service or separate server is required. Administrators import and resume seasons from Football Settings. See [Football deployment](docs/football-deployment.md) for Node 24 deployment, storage limits and Google sign-in URIs. All Tools routes require sign-in.
