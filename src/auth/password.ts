import { createHash, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

/** Accounts created before argon2id store the SHA-256 of the password as 64 hex characters. */
const LEGACY_SHA256 = /^[0-9a-f]{64}$/i;

export const MAX_PASSWORD_LENGTH = 128;

export const isLegacyHash = (stored: string): boolean => LEGACY_SHA256.test(stored);

/** argon2id with the library defaults (19 MiB, 2 iterations), which meet the OWASP minimum. */
export const hashPassword = (password: string): Promise<string> => hash(password);

let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= hash('timing-equalizer'));

export interface PasswordCheck {
  ok: boolean;
  /** True when the password is right but stored with the legacy scheme: the caller should store a fresh argon2id hash. */
  needsRehash: boolean;
}

/**
 * Checks a password against the stored hash. Every path costs one argon2 verification, so the response time reveals
 * neither whether the account exists nor which scheme it still uses.
 */
export async function verifyPassword(password: string, stored: string | undefined): Promise<PasswordCheck> {
  if (stored === undefined || password.length > MAX_PASSWORD_LENGTH) {
    await verify(await dummyHash(), password).catch(() => false);
    return { ok: false, needsRehash: false };
  }

  if (isLegacyHash(stored)) {
    const incoming = createHash('sha256').update(password).digest();
    const ok = timingSafeEqual(incoming, Buffer.from(stored, 'hex'));
    await verify(await dummyHash(), password).catch(() => false);
    return { ok, needsRehash: ok };
  }

  try {
    return { ok: await verify(stored, password), needsRehash: false };
  } catch {
    return { ok: false, needsRehash: false };
  }
}
