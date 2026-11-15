# Accounting

Aplicación de contabilidad: facturas con adjuntos y comentarios, modelos fiscales (130, 303, 349, 390) y administración de usuarios. Angular 21 (SSR) + Express 5 + MySQL. Requiere login contra MySQL; no hay fallback sin base de datos.

Forma parte del monorepo `personal/` junto a `portfolio/`. Contexto y decisiones: `../.agents/CONTEXT.md`.

## Arranque

```
npm install
npm start          # http://localhost:4300 (Tailwind en watch + ng serve)
npm test
npm run build
npm run serve:ssr:accounting   # sirve el build SSR (PORT, por defecto 4001)
```

## Variables de entorno

Se leen de `.env.local` y `.env` (ver `src/env.ts`). Solo nombres, nunca valores en git:

- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL` — conexión MySQL (ver `src/db/user.repository.ts`).
- `JWT_SECRET` — firma de los tokens de sesión. **Debe ser distinto al del portfolio**, para que un token de una app no valga en la otra.
- `ANTHROPIC_API_KEY` — lectura de facturas con Claude.
- `INVOICE_STORAGE_DIR` — carpeta de adjuntos (por defecto `./storage/invoices`).
- `LOG_LEVEL` — nivel de pino (por defecto `debug` en dev, `info` en producción).
- `PORT` — puerto del servidor SSR (por defecto 4001).

## Datos

- Migraciones SQL numeradas en `db/`. Los `*.local.sql` contienen datos reales y están en `.gitignore`.
- `storage/` contiene los adjuntos reales y está en `.gitignore`.
