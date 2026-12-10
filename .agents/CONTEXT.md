# Project Context — decisiones y estado

Qué hay en el proyecto y por qué, para no re-explicarlo en cada sesión. Si algo aquí contradice el código, manda el código: corrige este archivo.

Las marcas **[confirmar]** son cosas que se deducen del código o de lo que se espera de Hostinger, pero que no se han comprobado en el servicio real.

## 1. Alcance

Este repo (`ai-with-ai/accounting`) es la **app privada de contabilidad**: facturas, adjuntos, comentarios, modelos fiscales (130, 303, 349, 390) y administración de usuarios. Login obligatorio.

El portfolio público es otra app en **su propio repo**, `ai-with-ai/personal-page`. Antes vivían juntas en el monorepo `ai-with-ai/personal`, que ya no se usa.

| | Valor |
|---|---|
| Puerto dev / SSR | 4300 / 4001 (`PORT`) |
| Servidor | Express (`src/server.ts`): API + SSR de Angular |
| Hosting | Hostinger, despliegue automático desde GitHub |
| Necesita | MySQL + disco persistente (adjuntos) |

- Va en un **subdominio** (`accounting.mi-nuevo-portfolio.com`, dominio provisional), no en `/accounting`. El portfolio la enlaza como web externa y esta app enlaza de vuelta (`PORTFOLIO_URL` en `src/app/site.ts`).
- StatsForBetting (Java, `www.statsforbetting.com`) es una app aparte.
- **Esta app y `personal-page` deben tener `JWT_SECRET` distintos.** Con el mismo, un token del admin del portfolio sería válido aquí.

## 2. Despliegue y entornos

- **"Despliega" = local**: `npm start` en el puerto 4300. Producción solo si se pide explícitamente.
- **Producción: Hostinger, auto-deploy desde GitHub.** Procedimiento en `.agents/skills/deploy/SKILL.md` y `.agents/workflows/deploy-hostinger.md`. Resumen: el servicio de Hostinger se conecta a este repo y a una rama, ejecuta `npm install` + `npm run build` y arranca `npm run serve:ssr:accounting`. **[confirmar]** los nombres exactos de los campos del panel y que el plan admita aplicaciones Node.js.
- **Contabilidad exige MySQL siempre.** Sin `DB_HOST` el login devuelve 503, y no existe fallback por variables de entorno. Dónde vive la BD en producción (MySQL gestionado del plan de Hostinger o la del VPS que ya aloja StatsForBetting) está **por decidir**. **[confirmar]**
- **Adjuntos en disco persistente.** Viven en `storage/` o en `INVOICE_STORAGE_DIR`. Cada auto-deploy reconstruye la carpeta de la app desde Git, así que `storage/` **no debe quedar dentro de ella**: apuntar `INVOICE_STORAGE_DIR` a una ruta persistente fuera del directorio desplegado y planificar su copia de seguridad. **[confirmar]** qué rutas persisten en Hostinger.
- **Variables de entorno**: en producción se definen en el panel de Hostinger, no hay `.env`. Las que usa el código: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `JWT_SECRET`, `ANTHROPIC_API_KEY`, `INVOICE_STORAGE_DIR`, `PORT`, `ACCOUNTING_HOST`, `LOG_LEVEL`, `NODE_ENV`.
- **Interfaz de escucha**: `ACCOUNTING_HOST` es `127.0.0.1` por defecto. Detrás de un proxy local está bien; si Hostinger exige escuchar en todas las interfaces, definir `ACCOUNTING_HOST=0.0.0.0`. **[confirmar]**
- **Arranque**: `src/server.ts` solo hace `listen` si el archivo se ejecuta directamente (`isMainModule`) o existe `pm_id`. Hay que arrancarlo con `node dist/accounting/server/server.mjs`. **[confirmar]**
- **`allowedHosts`**: `angular.json` tiene `["localhost", "127.0.0.1"]` en el build SSR y `["localhost"]` en `serve`. Añadir el dominio real del subdominio al del build SSR o el SSR rechazará las peticiones.
- **`@node-rs/argon2` es nativo**: va como `externalDependencies` en `angular.json` y debe instalarse en la plataforma de destino. Con auto-deploy, el `npm install` lo hace Hostinger en su propia máquina (correcto); no subir un `node_modules` de Windows.
- **Migraciones SQL** numeradas a mano en `db/NNN_*.sql` (hasta la 018). Hay que ejecutarlas a mano en MySQL; la 018 va antes de arrancar la versión con argon2. El auto-deploy no las aplica.
- En dev se desactiva la verificación TLS (`NODE_TLS_REJECT_UNAUTHORIZED=0`) por el proxy corporativo. Nunca en producción.

## 3. Autenticación y permisos

- Contraseña: **argon2id** (`@node-rs/argon2`, `src/auth/password.ts`) en `user.PASSWORD` (VARCHAR 255, migración `db/018`). Las cuentas antiguas con SHA-256 (64 hex) se aceptan una vez y se reescriben a argon2id en el siguiente login correcto. Toda comprobación cuesta una verificación argon2 para no revelar por tiempo si la cuenta existe.
- Token propio (`src/auth/token.ts`) de 8 h con `uid` y `profile`.
- **El perfil y el estado se releen de la BD en cada petición** (`authenticate()`), no se confía en el token. Degradar o desactivar una cuenta surte efecto al instante.
- Perfiles: `ADMIN`, `ACCOUNTANT` y los demás definidos en `src/auth/access.ts` (`isProfile`).
- Reglas de acceso a datos de otro usuario en `src/auth/access.ts` (`canAccessUser`). Un `ACCOUNTANT` solo ve a los clientes que supervisa (tabla de relaciones, `isSupervisorOf`).
- Si un usuario no tiene permiso sobre una factura, se responde **404, no 403**, para no revelar que existe.
- Rate limit de login: 5 intentos / 15 min por IP, en memoria (se pierde al reiniciar).

## 4. Módulo de contabilidad

- Cada factura pertenece a un usuario. Campos enumerados (`INVOICE_ENUMS` en `user.repository.ts`): `TOPIC`, `CARD`, `CONCEPT`, `STATUS`, `TYPE`.
- Operaciones intracomunitarias: `INTRA_COMMUNITY` + `INTRA_TYPE` (`GOOD`/`SERVICE`). `INTRA_TYPE` es obligatorio si es intracomunitaria y siempre `null` si no.
- Importes validados y redondeados a 2 decimales en `parseInvoiceUpdate()` (server.ts). Se guardan como strings con `toFixed(2)`.
- **Adjuntos** (un archivo por factura, PDF/PNG/JPEG/WebP, límite `MAX_DOC_BYTES`):
  - Ruta en disco: `<user>/<año>/<topic>/<income|expense>/<concept>/<id>_<nombre>.<ext>`.
  - Si cambian usuario/año/topic/tipo/concepto, el archivo **se mueve** con la factura; si falla la BD se deshace el movimiento.
  - Borrado: primero la BD, luego el archivo. Un archivo huérfano es inofensivo; una fila colgante no.
  - El tipo se detecta por contenido (`detectKind`), no por extensión ni cabecera.
- **Comentarios** por factura (máx. 2000 caracteres). El "leído" es **por usuario** (`markCommentsSeen`); nunca marca nada como leído para otro.
- **Extracción con IA** (`POST /api/accounting/invoices/extract`): Claude lee la factura y devuelve campos para **prefill** del formulario. No guarda nada. El archivo se trata como dato no confiable (anti prompt-injection). `classifyInvoice()` deduce topic/concepto a partir del emisor y la descripción. Modelo `claude-haiku-4-5-20251001` (decisión del dueño, "de momento"); hay 1 literal en `src/server.ts`.
- **Modelos fiscales** (303, 130, 349, 390): parseo de PDF, validación y generación en el cliente (`src/app/utils/*`). La lógica fiscal tiene specs: no tocarla sin ejecutar los tests.

## 5. Logging

- `pino` con child loggers por módulo.
- Buffer circular de 500 entradas en memoria, expuesto en `GET/DELETE /api/logs` (solo ADMIN) y mostrado en el panel de logs.
- Mensajes de la contabilidad con el prefijo `Accounting —`, los de administración con `Administration —`.
- Seguir el checklist del skill `pino-logger` en cada endpoint nuevo.

## 6. Convenciones que ya se siguen en la API

Cópialas en endpoints nuevos:

1. `authenticate()` / `authenticateAdmin()` primero; ellos responden 401/403/503.
2. Validar `:id` con `Number.isInteger(id) && id > 0` → 400.
3. `isDbConfigured()` → 503 si no hay BD.
4. Comprobar acceso con `mayAccessUser()` antes de leer o escribir.
5. Errores: `logger.error({ err, ...ids }, 'Módulo — qué falló')` y respuesta genérica 503. Nunca devolver el mensaje interno.
6. Errores MySQL conocidos se mapean por `err.code` (`ER_DUP_ENTRY` → 409, `ER_NO_REFERENCED_ROW_2` → 404).

## 7. Cosas a no hacer

- No guardar adjuntos dentro del directorio que Hostinger reconstruye en cada despliegue.
- No compartir `JWT_SECRET` con `personal-page`, ni copiar allí `.env*` de esta app (ni al revés).
- No volver a meter el portfolio (blog, CV, chat) en esta app: es lo que se separó.
- No devolver 403 cuando lo correcto es 404 (ver §3).
- No confiar en el `profile` del token para autorizar.
- No cambiar la estructura de carpetas de adjuntos sin migrar los archivos existentes y `DOC_PATH`.
- No commitear `.env*`, `storage/` ni `db/*.local.sql` (datos reales).
- No ejecutar scripts de producción, migraciones ni desplegar sin petición explícita.
