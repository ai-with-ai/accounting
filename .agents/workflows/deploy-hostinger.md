---
description: Automatic deploy of the Angular 21 SSR accounting app to Hostinger from GitHub, with MySQL and persistent invoice storage
---

# Deploy Hostinger — Accounting (Angular 21 SSR + MySQL)

Hostinger's website service builds and publishes the app every time the configured branch of the GitHub repository changes. This repo needs no deploy workflow of its own, but it has two things the auto-deploy does **not** handle: the database migrations and the attachment files.

> **[confirmar]** marks details that depend on the Hostinger plan/panel and must be checked the first time.

## Prerequisites

- Repo `ai-with-ai/accounting` on GitHub, with `main` pushed.
- Hostinger plan with Node.js application support (SSR). **[confirmar]**
- MySQL database reachable from the app, with migrations `db/001 … 018` applied. **[confirmar]** where it lives.
- A persistent folder for attachments, outside the rebuilt app directory. **[confirmar]**
- Subdomain `accounting.<domain>` attached to the site, with HTTPS.

## One-time setup

1. In the Hostinger panel, create the site/Node.js app **from GitHub** and authorize `ai-with-ai/accounting`.
2. Select the branch (`main`) and enable automatic deploy on push.
3. Build settings:

   | Setting | Value |
   |---------|-------|
   | Root directory | `/` |
   | Node.js | 22 / latest LTS |
   | Install | `npm install` (on Hostinger: builds `@node-rs/argon2` natively) |
   | Build | `npm run build` |
   | Start | `npm run serve:ssr:accounting` |

4. Environment variables in the panel: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `JWT_SECRET`, `ANTHROPIC_API_KEY`, `INVOICE_STORAGE_DIR`, `NODE_ENV=production`, and `ACCOUNTING_HOST=0.0.0.0` if the platform needs it. `PORT` is normally provided by Hostinger. **[confirmar]**
5. Edit `angular.json` → SSR `allowedHosts`: add the real subdomain.
6. Check `PORTFOLIO_URL` in `src/app/site.ts`.

## Everyday flow

```
edit locally → npm start (:4300) → npm test → git commit
   → (new migration? apply db/NNN_*.sql by hand in production first)
   → git push origin main → Hostinger builds and publishes
```

## Migrations

The auto-deploy never touches the database. For a change that needs a new `db/NNN_*.sql`:

1. Back up the database.
2. Apply the migration in production **before** pushing the code that depends on it (018 had to precede the argon2 version).
3. Push, wait for the deploy, verify (login, invoice list).

## Attachments

Files live in `INVOICE_STORAGE_DIR`. Because every deploy rebuilds the app folder from Git, that path must be outside it and must be included in backups together with the database. Never commit `storage/`.

## Optional: CI before deploy

Hostinger deploys on push regardless of tests. To run the tax-logic and auth specs first, use `angular-github-ci.md` on pull requests and merge to `main` only when green.

## Rollback

```bash
git revert <commit>
git push origin main
```

Migrations are not rolled back: write the reverse SQL by hand if needed.
