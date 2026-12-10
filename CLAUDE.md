# Accounting — Angular 21 + MySQL + AI

> Stack: Angular 21 · Tailwind CSS v4 · Express 5 · MySQL · Claude API (invoice extraction) · Hostinger

## Project Goal

Private accounting app: invoices with attachments and comments, Spanish tax models (130, 303, 349, 390), users/profiles (`ADMIN`, `ACCOUNTANT`, ...) and AI-assisted invoice reading. Login required for everything.

## Structure

This repo (`ai-with-ai/accounting`) is the **private accounting app** only. Dev port 4300, SSR port 4001. Hosted on Hostinger with automatic deploy from GitHub. Needs **MySQL** and a **persistent disk** for invoice attachments.

The public site lives in its own repo, **`ai-with-ai/personal-page`** (no DB, dev port 4200). The two apps only link to each other (`PORTFOLIO_URL` in `src/app/site.ts`) and must never share a `JWT_SECRET`. Both used to live in one monorepo (`ai-with-ai/personal`, now retired).

Details in `.agents/CONTEXT.md`. User-facing documentation and architecture in `docs/README.md`.

## Resources

- Skills: `.agents/skills/`
- Workflows: `.agents/workflows/`
- Agents: `.agents/agents/`
- Project context & decisions (read first): `.agents/CONTEXT.md`
- Tech stack: `.agents/TECH-STACK.md`
- Concepts reference: `.agents/CONCEPTS.md`
- MCP config: `mcp_config.json`

## Available Skills

### Accounting-Specific
- **deploy** — Deploy locally (delegates to local-dev) or to production on Hostinger (automatic deploy from GitHub)
- **local-dev** — Start and troubleshoot the local dev environment (Angular + Tailwind + MySQL, http://localhost:4300)
- **database-design** — Database schema and design guidance
- **pino-logger** — Pino structured logging for Express: setup, log levels, field conventions, mandatory checklist for every new implementation
- **tailwind-v4-angular** — Tailwind CSS v4 setup with Angular 21 (CSS tokens, dark mode)

### Base Skills
- **angular-best-practices** — Angular coding standards and patterns (Signals, OnPush, @defer)
- **github-automation** — GitHub Actions and automation
- **prompt-generator** — Generate effective prompts
- **find-skills** — Discover available skills
- **project-intro** — Project overview and onboarding
- **project-planner** — Planning and task breakdown
- **skill-creator** — Create new skills

## Available Workflows

- `deploy-hostinger.md` — Angular SSR auto-deploy to Hostinger from GitHub (with MySQL and persistent attachments)
- `angular-github-ci.md` — Angular CI pipeline (lint + test)
- `docker-compose-infra.md` — Docker Compose local infrastructure (generic template)

## Available Agents

- **mysql-dba-lead** — MySQL schema, migrations and queries (`db/`)
- **frontend-spa-lead** — Angular 21 SPA architect
- **devops-infra-lead** — CI/CD, Hostinger deployment, backups, environment consistency
