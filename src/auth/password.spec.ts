import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashPassword, isLegacyHash, verifyPassword, MAX_PASSWORD_LENGTH } from './password';

const legacy = (password: string) => createHash('sha256').update(password).digest('hex');

describe('password', () => {
  it('hashes with argon2id and verifies the right password', async () => {
    const stored = await hashPassword('secret123');
    expect(stored.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword('secret123', stored)).toEqual({ ok: true, needsRehash: false });
  });

  it('rejects a wrong password', async () => {
    const stored = await hashPassword('secret123');
    expect(await verifyPassword('secret124', stored)).toEqual({ ok: false, needsRehash: false });
  });

  it('salts: the same password never produces the same hash', async () => {
    expect(await hashPassword('secret123')).not.toBe(await hashPassword('secret123'));
  });

  it('accepts a legacy SHA-256 hash and asks for a rehash', async () => {
    expect(isLegacyHash(legacy('secret123'))).toBe(true);
    expect(await verifyPassword('secret123', legacy('secret123'))).toEqual({ ok: true, needsRehash: true });
  });

  it('rejects a wrong password against a legacy hash without asking for a rehash', async () => {
    expect(await verifyPassword('nope', legacy('secret123'))).toEqual({ ok: false, needsRehash: false });
  });

  it('rejects when the account does not exist', async () => {
    expect(await verifyPassword('secret123', undefined)).toEqual({ ok: false, needsRehash: false });
  });

  it('rejects a corrupt stored value instead of throwing', async () => {
    expect(await verifyPassword('secret123', '$argon2id$not-a-real-hash')).toEqual({ ok: false, needsRehash: false });
  });

  it('rejects passwords longer than the creation limit', async () => {
    const stored = await hashPassword('a'.repeat(MAX_PASSWORD_LENGTH));
    expect((await verifyPassword('a'.repeat(MAX_PASSWORD_LENGTH + 1), stored)).ok).toBe(false);
  });
});
