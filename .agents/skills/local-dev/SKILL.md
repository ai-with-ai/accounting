---
name: local-dev
description: Triggered when the user asks to run, start, or deploy the accounting app locally. Sets up and launches the Angular 21 + Tailwind CSS v4 dev environment (port 4300), verifying prerequisites, environment variables and the local MySQL before starting.
---

# Local Dev — Run Accounting Locally

This skill activates when the user wants to run the accounting app (`ai-with-ai/accounting`) on their machine.

## When to Activate

- "run the project locally" / "deploy locally" / "despliega"
- "start the dev server" / "npm start"
- "how do I run this?"

Perform every step in order; each one guards against a common failure.

---

### Step 1 — Verify Prerequisites

```powershell
node --version   # Must be >= 20
npm --version    # Must be >= 10
```

If Node.js is missing or outdated, tell the user to install the LTS from https://nodejs.org and stop.

### Step 2 — Confirm You Are in the Repo Root

This repo is a single app; every command runs from the root, where `package.json` lives.

```powershell
Test-Path package.json
```

### Step 3 — Check Environment Variables

Check that `.env.local` (or `.env`) exists:

```powershell
Test-Path .env.local
Test-Path .env
```

It must define, at least:

```
JWT_SECRET=<long random string, different from personal-page's>
DB_HOST=127.0.0.1
DB_PORT=...
DB_NAME=...
DB_USER=...
DB_PASSWORD=...
ANTHROPIC_API_KEY=sk-ant-...   # only needed for AI invoice reading
```

Without `DB_HOST` the app starts but login returns 503. Do **not** block the dev server start; just warn.

### Step 4 — Check the Database

The app always needs MySQL. For a local MariaDB managed by the repo:

```powershell
npm run start:mariadb     # reads .env.mariadb.local, listens on 127.0.0.1:43306
```

If the database is empty, apply the numbered migrations in `db/` in order (001 → 018). Never commit `db/*.local.sql` (real data).

### Step 5 — Install Dependencies

```powershell
Test-Path node_modules
```

If missing, run `npm install` and wait. `@node-rs/argon2` is a native module; if it fails to load, reinstall on this platform.

### Step 6 — Start the Dev Server

```powershell
npm start
```

This runs the Tailwind v4 watcher and `ng serve` in parallel (`concurrently`). The app is at **http://localhost:4300** once Angular reports "Application bundle generation complete".

### Step 7 — Confirm the Server is Up

Tell the user:

> **Accounting is running locally** at http://localhost:4300 — login required. Hot reload and Tailwind watch are active.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| Login returns 503 | `DB_HOST` missing or DB not running | Set DB variables; `npm run start:mariadb` |
| `ECONNREFUSED` to the DB | Database not started | Start it; check `DB_PORT` |
| Port 4300 in use | Another process | Stop it or change the `ng serve` port in `angular.json` |
| Styles missing | Tailwind watcher not running | `npm run tw:build` |
| AI extraction returns an error | Missing or invalid `ANTHROPIC_API_KEY` | Check `.env.local` — key starts with `sk-ant-` |
| TLS errors behind the corporate proxy | Proxy certificate | Dev only: `NODE_TLS_REJECT_UNAUTHORIZED=0`. Never in production |

## Other Commands

```powershell
npm start                        # dev server
npm test                         # tests
npm run build                    # production build
npm run serve:ssr:accounting     # run the SSR build, then open http://localhost:4001
```
