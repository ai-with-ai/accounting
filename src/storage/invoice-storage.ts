import { mkdir, rename, rm, writeFile, access, readFile, readdir, stat } from 'node:fs/promises';
import { createReadStream, type ReadStream } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

/**
 * Invoice attachments live on disk, outside the database (which only keeps their metadata):
 *   <root>/<user>/<year>/<topic>/<income|expense>/<concept>/<invoiceId>_<original-name>.<ext>
 * ACTIVO invoices go under "expense". The invoice id prefix makes every file name unique,
 * so two invoices can attach files with the same original name without colliding.
 */

export const MAX_DOC_BYTES = 10 * 1024 * 1024;

const ROOT = resolve(process.env['INVOICE_STORAGE_DIR'] ?? join(process.cwd(), 'storage', 'invoices'));

export interface StorageContext {
  nick: string;
  date: string;      // YYYY-MM-DD
  topic: string;     // WORK | RENT
  type: string;      // INGRESO | GASTO | ACTIVO
  concept: string;
}

export interface DocKind { mime: string; ext: string }

/** Keeps a single path segment safe: no separators, no leading dots, bounded length. */
function segment(value: string, max = 64): string {
  const s = value.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+|[._]+$/g, '').slice(0, max);
  return s || '_';
}

/** Relative (posix) folder where the attachment of an invoice with these values lives. */
export function folderFor(c: StorageContext): string {
  return [
    segment(c.nick),
    c.date.slice(0, 4),
    segment(c.topic.toLowerCase()),
    c.type === 'INGRESO' ? 'income' : 'expense',
    segment(c.concept.toLowerCase()),
  ].join('/');
}

export function fileNameFor(invoiceId: number, originalName: string, ext: string): string {
  return `${invoiceId}_${segment(originalName.replace(/\.[^.]*$/, ''), 80)}${ext}`;
}

/** Detects the real type from the first bytes (the Content-Type / extension sent by the client is not trusted). */
export function detectKind(buf: Buffer): DocKind | undefined {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { mime: 'application/pdf', ext: '.pdf' };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: '.png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return undefined;
}

export const sha256Hex = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex');

/** Resolves a relative path inside the storage root, refusing anything that escapes it. */
function absolute(rel: string): string {
  const p = resolve(ROOT, ...rel.split('/'));
  if (p !== ROOT && !p.startsWith(ROOT + sep)) throw new Error('Path escapes the storage root');
  return p;
}

/** Writes through a temp file + rename so a failed write never leaves a half-written attachment. */
export async function saveFile(rel: string, data: Buffer): Promise<void> {
  const target = absolute(rel);
  await mkdir(dirname(target), { recursive: true });
  const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

export async function moveFile(fromRel: string, toRel: string): Promise<void> {
  if (fromRel === toRel) return;
  const to = absolute(toRel);
  await mkdir(dirname(to), { recursive: true });
  await rename(absolute(fromRel), to);
}

export async function removeFile(rel: string): Promise<void> {
  await rm(absolute(rel), { force: true });
}

export async function fileExists(rel: string): Promise<boolean> {
  try { await access(absolute(rel)); return true; } catch { return false; }
}

export function openFile(rel: string): ReadStream {
  return createReadStream(absolute(rel));
}

export function readStoredFile(rel: string): Promise<Buffer> {
  return readFile(absolute(rel));
}

/**
 * Tax models (PDFs of the 303, 130, 349 and 390) uploaded for a user: <root>/<user>/models/<name>.pdf, where the name is
 * <yyyy>-T<1-4>-Mod-<model> (quarterly models) or <yyyy>-Mod-390 (annual). One file per model and period: uploading it again replaces it.
 */
const TAX_MODEL_NAME = /^(20\d{2})(?:-T([1-4]))?-Mod-(303|130|349|390)$/;

export interface TaxModelRef { name: string; model: string; year: number; quarter: number | null }

export function parseTaxModelName(name: string): TaxModelRef | undefined {
  const m = TAX_MODEL_NAME.exec(name);
  if (!m) return undefined;
  const quarter = m[2] ? Number(m[2]) : null;
  if ((m[3] === '390') !== (quarter === null)) return undefined;   // only the annual 390 has no quarter
  return { name, model: m[3], year: Number(m[1]), quarter };
}

export const taxModelPath = (nick: string, name: string): string => `${segment(nick)}/models/${name}.pdf`;

export async function listTaxModels(nick: string): Promise<(TaxModelRef & { size: number; mtime: number })[]> {
  const dir = absolute(`${segment(nick)}/models`);
  let entries: string[];
  try { entries = await readdir(dir); } catch { return []; }   // no folder yet: nothing uploaded
  const found: (TaxModelRef & { size: number; mtime: number })[] = [];
  for (const entry of entries) {
    const ref = entry.endsWith('.pdf') ? parseTaxModelName(entry.slice(0, -4)) : undefined;
    if (ref) {
      const st = await stat(join(dir, entry));
      found.push({ ...ref, size: st.size, mtime: Math.floor(st.mtimeMs) });
    }
  }
  return found;
}
