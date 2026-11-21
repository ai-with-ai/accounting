import mysql, { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

/** Row mapping of the `user` table in the `personal` MySQL database. */
export interface UserRow extends RowDataPacket {
  ID: number;
  CREATED: Date;
  MODIFIED: Date | null;
  NICK: string;
  EMAIL: string;
  NAME: string | null;
  SURNAME: string | null;
  /** SHA-256 of the password, hex encoded (64 chars). */
  PASSWORD: string;
  PROFILE: string;
  STATUS: 'ACTIVE' | 'INACTIVE' | 'PENDING';
  ACTIVATION_CODE: string | null;
  ACTIVATION_CODE_EXPIRY: Date | null;
  PASSWORD_RESET_TOKEN: string | null;
  RESET_TOKEN_EXPIRY: Date | null;
}

let pool: Pool | undefined;

/** The DB is used only when DB_HOST is set; otherwise callers fall back to env credentials. */
export function isDbConfigured(): boolean {
  return !!process.env['DB_HOST'];
}

function getPool(): Pool {
  pool ??= mysql.createPool({
    host: process.env['DB_HOST'],
    port: Number(process.env['DB_PORT'] ?? 3306),
    user: process.env['DB_USER'],
    password: process.env['DB_PASSWORD'],
    database: process.env['DB_NAME'] ?? 'personal',
    waitForConnections: true,
    connectionLimit: 5,
    connectTimeout: 5000,
    ssl: process.env['DB_SSL'] === 'true' ? { rejectUnauthorized: true } : undefined,
  });
  return pool;
}

/** User fields that are safe to send to the browser (no password hash, no activation/reset tokens). */
export type PublicUserRow = Pick<UserRow,
  'ID' | 'CREATED' | 'MODIFIED' | 'NICK' | 'EMAIL' | 'NAME' | 'SURNAME' | 'PROFILE' | 'STATUS'> & {
  /** Number of invoices owned by the user. */
  INVOICE_COUNT: number;
};

const PUBLIC_USER_COLUMNS =
  'u.`ID`, u.`CREATED`, u.`MODIFIED`, u.`NICK`, u.`EMAIL`, u.`NAME`, u.`SURNAME`, u.`PROFILE`, u.`STATUS`, ' +
  '(SELECT COUNT(*) FROM `invoice` inv WHERE inv.`USER_ID` = u.`ID`) AS `INVOICE_COUNT`';

export async function listUsers(): Promise<PublicUserRow[]> {
  const [rows] = await getPool().query<(PublicUserRow & RowDataPacket)[]>(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM \`user\` u ORDER BY u.\`ID\``,
  );
  return rows;
}

/** The users an account may see in the accounting list: ADMIN all, CUSTOMER only themselves, ACCOUNTANT their customers. */
export async function listUsersFor(who: { id: number; profile: string }): Promise<PublicUserRow[]> {
  if (who.profile === 'ADMIN') return listUsers();
  const [rows] = who.profile === 'ACCOUNTANT'
    ? await getPool().execute<(PublicUserRow & RowDataPacket)[]>(
        `SELECT ${PUBLIC_USER_COLUMNS} FROM \`user\` u JOIN \`relationship\` r ON r.\`USER_2\` = u.\`ID\` ` +
        "WHERE r.`USER_1` = ? AND r.`REL_TYPE` = 'IS_SUPERVISOR_OF' ORDER BY u.`ID`",
        [who.id])
    : who.profile === 'CUSTOMER'
      ? await getPool().execute<(PublicUserRow & RowDataPacket)[]>(
          `SELECT ${PUBLIC_USER_COLUMNS} FROM \`user\` u WHERE u.\`ID\` = ?`, [who.id])
      : [[] as (PublicUserRow & RowDataPacket)[]];
  return rows;
}

export interface NewUser {
  NICK: string; EMAIL: string; NAME: string | null; SURNAME: string | null;
  /** argon2id hash of the password (see auth/password.ts). */
  PASSWORD: string;
  PROFILE: 'ADMIN' | 'CUSTOMER' | 'ACCOUNTANT';
}

/** Creates an ACTIVE account and returns its public fields. Throws ER_DUP_ENTRY if the nick or email is taken. */
export async function createUser(u: NewUser): Promise<PublicUserRow> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "INSERT INTO `user` (`NICK`, `EMAIL`, `NAME`, `SURNAME`, `PASSWORD`, `PROFILE`, `STATUS`) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')",
    [u.NICK, u.EMAIL, u.NAME, u.SURNAME, u.PASSWORD, u.PROFILE],
  );
  const [rows] = await getPool().execute<(PublicUserRow & RowDataPacket)[]>(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM \`user\` u WHERE u.\`ID\` = ?`, [result.insertId]);
  return rows[0];
}

/** A relationship with the nicks of both ends, for the admin screen. */
export interface RelationshipRow extends RowDataPacket {
  ID: number;
  CREATED: Date;
  USER_1: number;
  USER_1_NICK: string;
  REL_TYPE: 'IS_SUPERVISOR_OF';
  USER_2: number;
  USER_2_NICK: string;
}

const RELATIONSHIP_SELECT =
  'SELECT r.`ID`, r.`CREATED`, r.`USER_1`, a.`NICK` AS `USER_1_NICK`, r.`REL_TYPE`, r.`USER_2`, c.`NICK` AS `USER_2_NICK` ' +
  'FROM `relationship` r JOIN `user` a ON a.`ID` = r.`USER_1` JOIN `user` c ON c.`ID` = r.`USER_2` ';

export async function listRelationships(): Promise<RelationshipRow[]> {
  const [rows] = await getPool().query<RelationshipRow[]>(RELATIONSHIP_SELECT + 'ORDER BY a.`NICK`, c.`NICK`');
  return rows;
}

/**
 * Makes `supervisorId` (an ACCOUNTANT) supervisor of `customerId` (a CUSTOMER). MySQL cannot CHECK the profiles of
 * the two users (see 009_create_relationship.sql), so they are verified here. Throws ER_DUP_ENTRY if it already exists.
 */
export async function createSupervisorRelationship(
  supervisorId: number, customerId: number,
): Promise<{ relationship: RelationshipRow } | { error: 'USER_NOT_FOUND' | 'NOT_ACCOUNTANT' | 'NOT_CUSTOMER' }> {
  const [users] = await getPool().execute<RowDataPacket[]>(
    'SELECT `ID`, `PROFILE` FROM `user` WHERE `ID` IN (?, ?)', [supervisorId, customerId]);
  const profileOf = (id: number) => users.find(r => r['ID'] === id)?.['PROFILE'] as string | undefined;
  const supervisor = profileOf(supervisorId), customer = profileOf(customerId);
  if (!supervisor || !customer) return { error: 'USER_NOT_FOUND' };
  if (supervisor !== 'ACCOUNTANT') return { error: 'NOT_ACCOUNTANT' };
  if (customer !== 'CUSTOMER') return { error: 'NOT_CUSTOMER' };
  const [result] = await getPool().execute<ResultSetHeader>(
    "INSERT INTO `relationship` (`USER_1`, `REL_TYPE`, `USER_2`) VALUES (?, 'IS_SUPERVISOR_OF', ?)", [supervisorId, customerId]);
  const [rows] = await getPool().execute<RelationshipRow[]>(RELATIONSHIP_SELECT + 'WHERE r.`ID` = ?', [result.insertId]);
  return { relationship: rows[0] };
}

/** Current profile and status of an account (read on every accounting request, so a demotion applies at once). */
export async function findUserAccess(id: number): Promise<{ ID: number; PROFILE: string; STATUS: string } | undefined> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    'SELECT `ID`, `PROFILE`, `STATUS` FROM `user` WHERE `ID` = ? LIMIT 1', [id]);
  return rows[0] as { ID: number; PROFILE: string; STATUS: string } | undefined;
}

export async function findUserNick(id: number): Promise<string | undefined> {
  const [rows] = await getPool().execute<RowDataPacket[]>('SELECT `NICK` FROM `user` WHERE `ID` = ? LIMIT 1', [id]);
  return (rows[0] as { NICK: string } | undefined)?.NICK;
}

/** True when `supervisorId` IS_SUPERVISOR_OF `userId` and the supervisor really is an ACCOUNTANT. */
export async function isSupervisorOf(supervisorId: number, userId: number): Promise<boolean> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    'SELECT 1 FROM `relationship` r JOIN `user` s ON s.`ID` = r.`USER_1` ' +
    "WHERE r.`USER_1` = ? AND r.`USER_2` = ? AND r.`REL_TYPE` = 'IS_SUPERVISOR_OF' AND s.`PROFILE` = 'ACCOUNTANT' LIMIT 1",
    [supervisorId, userId]);
  return rows.length > 0;
}

/** Row mapping of the `invoice` table. DECIMAL columns come back from mysql2 as strings. */
export interface InvoiceRow extends RowDataPacket {
  ID: number;
  INVOICE_DATE: string;        // formatted as YYYY-MM-DD in the query (avoids timezone shifts)
  INVOICE_YEAR: number;
  INVOICE_QUARTER: number;
  /** 1 if the invoice is international (migration 013). */
  INTRA_COMMUNITY: number;
  /** Goods or services of an intra-community operation; null when it does not apply or is not stated (migration 017). */
  INTRA_TYPE: 'GOOD' | 'SERVICE' | null;
  TOPIC: 'WORK' | 'RENT';
  CARD: 'REVOLUT' | 'ING_WORK' | 'ING_PERSONAL' | 'TRADE_REPUBLIC';
  CONCEPT: 'CARLOS' | 'SS' | 'FENERO' | 'BUY' | 'AUREN';
  STATUS: 'PENDING' | 'EN_AUREN' | 'PRESENTADO_T1' | 'PRESENTADO_T2' | 'PRESENTADO_T3' | 'PRESENTADO_T4';
  /** Original file name of the attachment (may be set on rows that have no stored file). */
  DOCUMENT: string | null;
  /** 1 when a file is stored on disk for this invoice. The disk path itself is never sent to the browser. */
  HAS_FILE: number;
  DOC_MIME: string | null;
  DOC_SIZE: number | null;
  TYPE: 'INGRESO' | 'GASTO' | 'ACTIVO';
  TOTAL_AMOUNT: string;
  VAT_RATE: number;
  VAT_AMOUNT: string;
  BASE_AMOUNT: string;
  AMORT_PCT: number | null;
  /** Number of comments written on the invoice (table `comment`). */
  COMMENT_COUNT: number;
  /** Comments written by someone else that the viewing user has not read yet (table `invoice_comment_seen`). */
  UNREAD_COUNT: number;
  /** Latest unread comment, cut to its first 15 characters plus "..." when longer; null if none. */
  UNREAD_PREVIEW: string | null;
}

const INVOICE_COLUMNS =
  "SELECT `ID`, DATE_FORMAT(`INVOICE_DATE`, '%Y-%m-%d') AS `INVOICE_DATE`, `INVOICE_YEAR`, `INVOICE_QUARTER`, `INTRA_COMMUNITY`, `INTRA_TYPE`, " +
  '`TOPIC`, `CARD`, `CONCEPT`, `STATUS`, `DOCUMENT`, (`DOC_PATH` IS NOT NULL) AS `HAS_FILE`, `DOC_MIME`, `DOC_SIZE`, ' +
  '`TYPE`, `TOTAL_AMOUNT`, `VAT_RATE`, `VAT_AMOUNT`, `BASE_AMOUNT`, `AMORT_PCT`, ' +
  '(SELECT COUNT(*) FROM `comment` c WHERE c.`INVOICE_ID` = `invoice`.`ID`) AS `COMMENT_COUNT`';

/** Unread comments of the invoice for a viewer; needs the viewer's id twice (author filter and seen marker). */
const UNREAD_WHERE =
  'c.`INVOICE_ID` = `invoice`.`ID` AND c.`CREATED_BY` <> ? AND c.`ID` > ' +
  'COALESCE((SELECT s.`LAST_SEEN_COMMENT_ID` FROM `invoice_comment_seen` s ' +
  'WHERE s.`INVOICE_ID` = `invoice`.`ID` AND s.`USER_ID` = ?), 0)';

/**
 * Unread count plus a preview of the latest unread comment (first 15 characters, then "..." if it is longer).
 * Needs the viewing user's id four times (twice per subquery).
 */
const UNREAD_COLUMN =
  `(SELECT COUNT(*) FROM \`comment\` c WHERE ${UNREAD_WHERE}) AS \`UNREAD_COUNT\`, ` +
  '(SELECT IF(CHAR_LENGTH(c.`COMMENT`) > 15, CONCAT(LEFT(c.`COMMENT`, 15), \'...\'), c.`COMMENT`) FROM `comment` c ' +
  `WHERE ${UNREAD_WHERE} ORDER BY c.\`ID\` DESC LIMIT 1) AS \`UNREAD_PREVIEW\``;
const NO_UNREAD_COLUMN = '0 AS `UNREAD_COUNT`, NULL AS `UNREAD_PREVIEW`';

/**
 * Runs the invoice SELECT with `where` appended. With a `viewerId` each row carries UNREAD_COUNT for that user.
 * If migration 012 has not been applied yet (no `invoice_comment_seen` table) nothing is flagged instead of failing.
 */
async function queryInvoices(where: string, params: unknown[], viewerId?: number): Promise<InvoiceRow[]> {
  const run = async (unread: string, p: unknown[]) =>
    (await getPool().execute<InvoiceRow[]>(`${INVOICE_COLUMNS}, ${unread} FROM \`invoice\` ${where}`, p as never[]))[0];
  if (viewerId === undefined) return run(NO_UNREAD_COLUMN, params);
  try {
    return await run(UNREAD_COLUMN, [viewerId, viewerId, viewerId, viewerId, ...params]);
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === 'ER_NO_SUCH_TABLE' && e.message?.includes('invoice_comment_seen')) return run(NO_UNREAD_COLUMN, params);
    throw err;
  }
}

export async function listInvoicesByUser(userId: number, viewerId?: number): Promise<InvoiceRow[]> {
  return queryInvoices('WHERE `USER_ID` = ? ORDER BY `INVOICE_DATE` DESC, `ID` DESC', [userId], viewerId);
}

/** Allowed values of the invoice ENUM columns (must match 004_create_invoice.sql). */
export const INVOICE_ENUMS = {
  TOPIC:   ['WORK', 'RENT'],
  CARD:    ['REVOLUT', 'ING_WORK', 'ING_PERSONAL', 'TRADE_REPUBLIC'],
  CONCEPT: ['CARLOS', 'SS', 'FENERO', 'BUY', 'AUREN'],
  STATUS:  ['PENDING', 'EN_AUREN', 'PRESENTADO_T1', 'PRESENTADO_T2', 'PRESENTADO_T3', 'PRESENTADO_T4'],
  TYPE:    ['INGRESO', 'GASTO', 'ACTIVO'],
  INTRA_TYPE: ['GOOD', 'SERVICE'],
} as const;

/** The editable fields of an invoice (ID, USER_ID, generated year/quarter, attachment and audit columns are not). */
export type InvoiceUpdate = Pick<InvoiceRow,
  'INVOICE_DATE' | 'TOPIC' | 'CARD' | 'CONCEPT' | 'STATUS' | 'TYPE' | 'INTRA_COMMUNITY' | 'INTRA_TYPE' |
  'TOTAL_AMOUNT' | 'VAT_RATE' | 'VAT_AMOUNT' | 'BASE_AMOUNT' | 'AMORT_PCT'>;

async function findInvoiceById(id: number, viewerId?: number): Promise<InvoiceRow | undefined> {
  return (await queryInvoices('WHERE `ID` = ? LIMIT 1', [id], viewerId))[0];
}

/** Inserts an invoice for a user and returns the stored row. Throws ER_NO_REFERENCED_ROW_2 if the user does not exist. */
export async function createInvoice(userId: number, u: InvoiceUpdate, createdBy: number): Promise<InvoiceRow> {
  const [result] = await getPool().execute<ResultSetHeader>(
    'INSERT INTO `invoice` (`USER_ID`, `CREATED_BY`, `INVOICE_DATE`, `TOPIC`, `CARD`, `CONCEPT`, `STATUS`, `TYPE`, `INTRA_COMMUNITY`, `INTRA_TYPE`, ' +
    '`TOTAL_AMOUNT`, `VAT_RATE`, `VAT_AMOUNT`, `BASE_AMOUNT`, `AMORT_PCT`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, createdBy, u.INVOICE_DATE, u.TOPIC, u.CARD, u.CONCEPT, u.STATUS, u.TYPE, u.INTRA_COMMUNITY, u.INTRA_TYPE,
     u.TOTAL_AMOUNT, u.VAT_RATE, u.VAT_AMOUNT, u.BASE_AMOUNT, u.AMORT_PCT],
  );
  return (await findInvoiceById(result.insertId, createdBy))!;
}

/**
 * Updates one invoice and returns the stored row, or undefined if the id does not exist.
 * `docPath` is passed when the attachment moved to another folder because the fields changed.
 */
export async function updateInvoice(id: number, u: InvoiceUpdate, docPath?: string, viewerId?: number): Promise<InvoiceRow | undefined> {
  const [result] = await getPool().execute<ResultSetHeader>(
    'UPDATE `invoice` SET `INVOICE_DATE` = ?, `TOPIC` = ?, `CARD` = ?, `CONCEPT` = ?, `STATUS` = ?, ' +
    '`TYPE` = ?, `INTRA_COMMUNITY` = ?, `INTRA_TYPE` = ?, `TOTAL_AMOUNT` = ?, `VAT_RATE` = ?, `VAT_AMOUNT` = ?, `BASE_AMOUNT` = ?, `AMORT_PCT` = ?' +
    (docPath === undefined ? '' : ', `DOC_PATH` = ?') + ' WHERE `ID` = ?',
    [u.INVOICE_DATE, u.TOPIC, u.CARD, u.CONCEPT, u.STATUS, u.TYPE, u.INTRA_COMMUNITY, u.INTRA_TYPE,
     u.TOTAL_AMOUNT, u.VAT_RATE, u.VAT_AMOUNT, u.BASE_AMOUNT, u.AMORT_PCT,
     ...(docPath === undefined ? [] : [docPath]), id],
  );
  if (result.affectedRows === 0) return undefined;
  return findInvoiceById(id, viewerId);
}

/** What the storage layer needs to know about an invoice (and the nick of its owner). */
export interface InvoiceStorageInfo extends RowDataPacket {
  ID: number;
  USER_ID: number;
  NICK: string;
  INVOICE_DATE: string;
  TOPIC: string;
  TYPE: string;
  CONCEPT: string;
  DOCUMENT: string | null;
  DOC_PATH: string | null;
  DOC_MIME: string | null;
}

export async function getInvoiceStorageInfo(id: number): Promise<InvoiceStorageInfo | undefined> {
  const [rows] = await getPool().execute<InvoiceStorageInfo[]>(
    "SELECT i.`ID`, i.`USER_ID`, u.`NICK`, DATE_FORMAT(i.`INVOICE_DATE`, '%Y-%m-%d') AS `INVOICE_DATE`, i.`TOPIC`, i.`TYPE`, " +
    'i.`CONCEPT`, i.`DOCUMENT`, i.`DOC_PATH`, i.`DOC_MIME` FROM `invoice` i JOIN `user` u ON u.`ID` = i.`USER_ID` ' +
    'WHERE i.`ID` = ? LIMIT 1',
    [id],
  );
  return rows[0];
}

export interface InvoiceCommentRow extends RowDataPacket {
  ID: number;
  CREATED: Date;
  COMMENT: string;
  /** Nick of the user who wrote it. */
  AUTHOR: string;
}

/** Comments of an invoice, oldest first. */
export async function listInvoiceComments(invoiceId: number): Promise<InvoiceCommentRow[]> {
  const [rows] = await getPool().execute<InvoiceCommentRow[]>(
    'SELECT c.`ID`, c.`CREATED`, c.`COMMENT`, u.`NICK` AS `AUTHOR` FROM `comment` c ' +
    'JOIN `user` u ON u.`ID` = c.`CREATED_BY` WHERE c.`INVOICE_ID` = ? ORDER BY c.`CREATED`, c.`ID`',
    [invoiceId],
  );
  return rows;
}

/** Adds a comment to an invoice and returns the invoice with its updated comment count. */
export async function addInvoiceComment(invoiceId: number, createdBy: number, comment: string): Promise<InvoiceRow | undefined> {
  await getPool().execute<ResultSetHeader>(
    'INSERT INTO `comment` (`CREATED_BY`, `INVOICE_ID`, `COMMENT`) VALUES (?, ?, ?)',
    [createdBy, invoiceId, comment],
  );
  return findInvoiceById(invoiceId, createdBy);
}

/**
 * Marks the comments of an invoice as read by `userId` up to `upToCommentId` (the last one the browser showed),
 * and returns the invoice with its fresh UNREAD_COUNT. Never moves the marker backwards.
 */
export async function markCommentsSeen(invoiceId: number, userId: number, upToCommentId: number): Promise<InvoiceRow | undefined> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    'SELECT MAX(`ID`) AS `LAST` FROM `comment` WHERE `INVOICE_ID` = ? AND `ID` <= ?', [invoiceId, upToCommentId]);
  const last = rows[0]?.['LAST'] as number | null | undefined;
  if (last) {
    await getPool().execute(
      'INSERT INTO `invoice_comment_seen` (`INVOICE_ID`, `USER_ID`, `LAST_SEEN_COMMENT_ID`) VALUES (?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE `LAST_SEEN_COMMENT_ID` = GREATEST(`LAST_SEEN_COMMENT_ID`, VALUES(`LAST_SEEN_COMMENT_ID`))',
      [invoiceId, userId, last]);
  }
  return findInvoiceById(invoiceId, userId);
}

/** Stored attachment paths of the given invoices, restricted to the invoices of one user. */
export async function listInvoiceDocuments(userId: number, ids: number[]): Promise<{ ID: number; DOC_PATH: string }[]> {
  if (!ids.length) return [];
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT \`ID\`, \`DOC_PATH\` FROM \`invoice\` WHERE \`USER_ID\` = ? AND \`DOC_PATH\` IS NOT NULL AND \`ID\` IN (${ids.map(() => '?').join(',')}) ORDER BY \`ID\``,
    [userId, ...ids],
  );
  return rows as { ID: number; DOC_PATH: string }[];
}

/** Every stored attachment of one user (path on disk + metadata), oldest invoice first. */
export async function listUserDocuments(userId: number): Promise<{ ID: number; DOC_PATH: string; DOCUMENT: string | null; DOC_SIZE: number | null }[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    'SELECT `ID`, `DOC_PATH`, `DOCUMENT`, `DOC_SIZE` FROM `invoice` WHERE `USER_ID` = ? AND `DOC_PATH` IS NOT NULL ORDER BY `DOC_PATH`',
    [userId],
  );
  return rows as { ID: number; DOC_PATH: string; DOCUMENT: string | null; DOC_SIZE: number | null }[];
}

export interface InvoiceDocument { name: string; path: string; mime: string; size: number; sha256: string }

export async function setInvoiceDocument(id: number, d: InvoiceDocument, viewerId?: number): Promise<InvoiceRow | undefined> {
  const [result] = await getPool().execute<ResultSetHeader>(
    'UPDATE `invoice` SET `DOCUMENT` = ?, `DOC_PATH` = ?, `DOC_MIME` = ?, `DOC_SIZE` = ?, `DOC_SHA256` = ? WHERE `ID` = ?',
    [d.name, d.path, d.mime, d.size, d.sha256, id],
  );
  return result.affectedRows === 0 ? undefined : findInvoiceById(id, viewerId);
}

export async function clearInvoiceDocument(id: number, viewerId?: number): Promise<InvoiceRow | undefined> {
  const [result] = await getPool().execute<ResultSetHeader>(
    'UPDATE `invoice` SET `DOCUMENT` = NULL, `DOC_PATH` = NULL, `DOC_MIME` = NULL, `DOC_SIZE` = NULL, `DOC_SHA256` = NULL ' +
    'WHERE `ID` = ?',
    [id],
  );
  return result.affectedRows === 0 ? undefined : findInvoiceById(id, viewerId);
}

/** Replaces a stored hash only if it is still the one the login just verified, so a concurrent password change is never overwritten. */
export async function upgradeUserPassword(id: number, oldHash: string, newHash: string): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    'UPDATE `user` SET `PASSWORD` = ? WHERE `ID` = ? AND `PASSWORD` = ?',
    [newHash, id, oldHash],
  );
  return result.affectedRows > 0;
}

export async function findActiveUserByNick(nick: string): Promise<UserRow | undefined> {
  const [rows] = await getPool().execute<UserRow[]>(
    "SELECT * FROM `user` WHERE `NICK` = ? AND `STATUS` = 'ACTIVE' LIMIT 1",
    [nick],
  );
  return rows[0];
}
