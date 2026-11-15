import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TokenPayload { sub?: string; uid?: number; profile?: string; exp: number }

const secret = () => process.env['JWT_SECRET'] ?? '';

/** HS256 token: header.payload.signature (base64url). */
export function signToken(payload: object): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body   = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig    = createHmac('sha256', secret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

/** Returns the payload of a valid (signed, not expired) token, or null. */
export function readToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const expected = createHmac('sha256', secret()).update(`${parts[0]}.${parts[1]}`).digest('base64url');
    const sigBuf = Buffer.from(parts[2], 'base64url');
    const expBuf = Buffer.from(expected, 'base64url');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as TokenPayload;
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

export const verifyToken = (token: string): boolean => readToken(token) !== null;

/** Log endpoints are for the site owner only: customers and accountants must not reach them. */
export const verifyAdmin = (token: string): boolean => readToken(token)?.profile === 'ADMIN';
