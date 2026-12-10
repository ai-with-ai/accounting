---
name: deploy
description: Triggered when the user asks to deploy, publish, or ship the accounting app. Covers two targets: local (delegates to the local-dev skill) and production (Hostinger, automatic deploy from GitHub, with MySQL and persistent invoice storage). Guides the user through prerequisites, environment variables, migrations and verification.
---

# Deploy — Accounting Deployment

This skill activates when the user wants to deploy the accounting app (`ai-with-ai/accounting`) to any environment.

> **Rule:** "deploy" means **local** (`npm start`, port 4300) unless the user explicitly asks for production.

## When to Activate

- "deploy the project" / "despliega"
- "deploy to Hostinger" / "ship it" / "push to production"
- "how do I deploy?"
- "deploy locally" / "run locally" (→ routes to local target)

---

## Deployment Targets

| Target | Command to trigger | What it does |
|--------|-------------------|--------------|
| **Local** (default) | "deploy" / "deploy locally" / "run locally" | Dev server at http://localhost:4300 |
| **Production** | "deploy to production" / "deploy to Hostinger" | Live app on Hostinger, built automatically from GitHub |

---

## Target A — Local Deployment

**Delegate entirely to the `local-dev` skill.** Tell the user:
> "For local deployment I'll run the `local-dev` skill."

Then execute every step in `.agents/skills/local-dev/SKILL.md` as written.

---

## Target B — Production Deployment (Hostinger)

Production uses the **Hostinger website service that deploys automatically from a GitHub repository**: every push to the configured branch triggers a new build and release. There is no GitHub Actions deploy step and no deploy token in this repo.

> Items marked **[confirmar]** depend on the exact Hostinger plan/panel and have not been checked against the real service.

Full reference: `.agents/workflows/deploy-hostinger.md`.

### Step 1 — Prerequisites (once)

- Repo `ai-with-ai/accounting` on GitHub, branch to deploy pushed (`main`).
- The Hostinger plan supports **Node.js applications with SSR**. **[confirmar]**
- A **MySQL database** reachable from the app, with all `db/NNN_*.sql` migrations applied in order (up to 018). Decide where it lives: the plan's managed MySQL or the existing VPS. **[confirmar]**
- A **persistent folder** for invoice attachments **outside** the directory Hostinger rebuilds on each deploy. **[confirmar]**
- The subdomain (`accounting.<domain>`) attached to the Hostinger site, with HTTPS.

### Step 2 — Connect Hostinger to GitHub (once)

**[confirmar los nombres de los campos]**

| Setting | Value |
|---------|-------|
| Repository / branch | `ai-with-ai/accounting` · `main` |
| Root directory | `/` |
| Node.js version | 22 (or the latest LTS Hostinger offers) |
| Install command | `npm install` (runs on Hostinger, so `@node-rs/argon2` gets its native build) |
| Build command | `npm run build` |
| Start command | `npm run serve:ssr:accounting` (runs `node dist/accounting/server/server.mjs`) |
| Port | Assigned by Hostinger, passed as `PORT` (default 4001) |

The server only calls `listen` when run directly (`isMainModule`) or `pm_id` is set; keep the start command above.

### Step 3 — Environment variables (in the Hostinger panel)

| Variable | Value |
|----------|-------|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | MySQL connection. Without `DB_HOST` login returns 503 |
| `DB_SSL` | Per the database provider |
| `JWT_SECRET` | Long random string. **Different from `personal-page`'s** |
| `ANTHROPIC_API_KEY` | For AI invoice reading |
| `INVOICE_STORAGE_DIR` | Absolute path of the persistent attachments folder |
| `ACCOUNTING_HOST` | `0.0.0.0` if Hostinger needs it (default `127.0.0.1`) **[confirmar]** |
| `NODE_ENV` | `production` |
| `LOG_LEVEL` | Optional |

Never commit `.env*`. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` in production.

### Step 4 — Code settings to check before the first deploy

1. **`allowedHosts`** in `angular.json` (SSR build) is `["localhost", "127.0.0.1"]`. Add the real subdomain or SSR will reject requests.
2. **`PORTFOLIO_URL`** in `src/app/site.ts` must point to the real portfolio domain.
3. **Migrations**: apply any new `db/NNN_*.sql` by hand **before** the deploy that needs it (018 before the argon2 version). The auto-deploy does not run them.

### Step 5 — Trigger a deploy

```powershell
git push origin main
```

Hostinger detects the push and rebuilds. Follow the build logs in the panel.

### Step 6 — Verify

1. Deployment successful in the Hostinger panel.
2. Open the subdomain: the login page loads; log in with an admin account.
3. Invoice list loads (DB OK); open an invoice with an attachment (storage OK); extract a sample invoice with AI (Claude key OK).
4. Check the application logs in the panel if anything fails.

### Rollback

```powershell
git revert <commit>
git push origin main
```

Migrations are **not** rolled back automatically: write the reverse SQL by hand if needed.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| Build fails on Hostinger | Wrong Node version or devDependencies skipped | Node 22, plain `npm install` |
| Login returns 503 | `DB_HOST` missing or DB unreachable | Check DB variables and network access |
| Login fails after migrating from SHA-256 | Migration 018 not applied | Run `db/018_alter_user_password_length.sql` |
| App does not respond / 502 | Not listening (not main module), wrong port or host | Use the start command; check `PORT` and `ACCOUNTING_HOST` |
| SSR returns 400 for the subdomain | `allowedHosts` lacks the domain | Add it in `angular.json` and redeploy |
| `@node-rs/argon2` fails to load | `node_modules` built on another platform | Let Hostinger run `npm install`; never upload `node_modules` |
| Attachments disappear after a deploy | `INVOICE_STORAGE_DIR` inside the rebuilt directory | Point it to a persistent path and restore from backup |
| AI extraction fails | `ANTHROPIC_API_KEY` missing | Add it in the panel |

---

## Related Skills

- **local-dev** — Local dev server setup (Target A)
- **database-design** — Schema and migrations guidance
- **pino-logger** — Logging conventions
