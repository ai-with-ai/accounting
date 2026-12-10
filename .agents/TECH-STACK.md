# Tech Stack

App Angular 21 + Express + MySQL: la contabilidad privada (`ai-with-ai/accounting`). El portfolio público está en otro repo (`ai-with-ai/personal-page`).

Fuente original: `package.json`, `src/server.ts` y `db/`. Las versiones son los rangos declarados, no lo instalado. Para decisiones y estado, ver `CONTEXT.md`.

## Frontend

| Pieza | Tecnología | Notas |
|-------|-----------|-------|
| Framework | Angular 21 (`^21.2`) | Standalone, SSR con `@angular/ssr` |
| Lenguaje | TypeScript `~5.9` | |
| Estilos | Tailwind CSS v4 (`^4.2`) | Compilado con `@tailwindcss/cli` a `src/tailwind.output.css` |
| i18n | `@ngx-translate` v17 | Textos en `public/i18n/{en,es}.json` |
| PDF (lectura) | `pdfjs-dist` v6 | Parseo de modelos fiscales en el cliente |
| Reactividad | RxJS `~7.8` + Signals | |

## Backend

| Pieza | Tecnología | Notas |
|-------|-----------|-------|
| Servidor | Express 5 (`^5.1`) | Un único `src/server.ts` sirve la API y el SSR de Angular |
| Runtime | Node.js | `@types/node` 20; versión exacta en Hostinger **por confirmar** |
| Base de datos | MySQL con `mysql2` | Sin ORM, consultas parametrizadas. En local puede usarse MariaDB (`npm run start:mariadb`). Versión de producción **por confirmar** |
| IA | `@anthropic-ai/sdk` `^0.90` | Lectura de facturas. Modelo `claude-haiku-4-5-20251001` |
| Logging | `pino` 10 + `pino-pretty` | Buffer circular de 500 entradas en memoria |
| Config | `dotenv` | Cargado desde `src/env.ts`; en producción, variables del panel de Hostinger |
| Auth | Propia (`src/auth/token.ts`) | Token HS256 de 8 h; contraseñas con argon2id (`@node-rs/argon2`, dependencia nativa) |
| Rate limit | Propio, en memoria | Solo en login |

## Datos

- Migraciones SQL numeradas a mano en `db/` (001 a 018). Los `*.local.sql` son seeds con datos reales y no deben subirse.
- Tablas que se deducen del código: `user`, `invoice`, `comment`, relaciones supervisor-cliente, y vista de comentarios leídos por usuario.
- Adjuntos de facturas: sistema de archivos (`src/storage/invoice-storage.ts`), en `storage/` o `INVOICE_STORAGE_DIR`. No es base de datos ni almacenamiento externo.

## Testing y calidad

- Vitest 4 + jsdom, lanzado con `ng test`.
- Hay specs de la lógica fiscal (`vat303`, `vat390`, `irpf130`, `intra349`, `tax-validate`, `tax-pdf-parse`), de auth (`access`, `token`) y de `classify-invoice`.
- Prettier 3 para formato. No hay ESLint declarado en `package.json`.

## Scripts

| Comando | Qué hace |
|---------|----------|
| `npm start` | Tailwind en watch + `ng serve` (puerto 4300) |
| `npm run start:mariadb` | Arranca una MariaDB local de desarrollo (`scripts/start-mariadb.mjs`, config en `.env.mariadb.local`, puerto 43306) |
| `npm run build` | Tailwind + `ng build` |
| `npm test` | Tests |
| `npm run serve:ssr:accounting` | Ejecuta el build SSR (`dist/accounting/server/server.mjs`, puerto `PORT` o 4001) |

## Hosting

| Entorno | Estado |
|---------|--------|
| Local | `npm start` en el puerto 4300, con MySQL/MariaDB local |
| Hostinger | Producción. Servicio de despliegue automático desde GitHub (rama a decidir). Build `npm run build`, arranque `npm run serve:ssr:accounting` **[confirmar]**. MySQL y disco persistente para adjuntos: **por decidir** (ver `CONTEXT.md` §2) |

No hay Docker ni CI propio en el repo. `.agents/workflows/` tiene plantillas de CI, pero no hay `.github/workflows` activo.

## Discrepancias pendientes

- `.agents/CONCEPTS.md` usa como ejemplos nombres de piezas ya eliminadas (`java-spring-ddd`, `backend-ddd-lead`, `ddd-layer-rules`); es una guía genérica y no se tocó.
- `.agents/workflows/docker-compose-infra.md` es una plantilla genérica (Java + Angular + MySQL) que no describe este proyecto.

## Otras apps del ecosistema

| App | Stack | Dónde |
|-----|-------|-------|
| Personal page | Angular 21 + Express, sin BD | Repo `ai-with-ai/personal-page` |
| StatsForBetting | Spring 4 MVC, Spring Security, Hibernate, jQuery, MySQL, Maven (según el CV) | www.statsforbetting.com |
