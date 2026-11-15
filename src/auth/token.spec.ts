import { readToken, signToken, verifyAdmin, verifyToken } from './token';

describe('token', () => {
  beforeEach(() => { process.env['JWT_SECRET'] = 'test-secret'; });
  afterEach(() => { delete process.env['JWT_SECRET']; });

  const soon = () => Date.now() + 60_000;

  it('round-trips the payload, including the user id and profile', () => {
    const t = signToken({ sub: 'ddedde', uid: 3, profile: 'CUSTOMER', exp: soon() });
    expect(readToken(t)).toMatchObject({ sub: 'ddedde', uid: 3, profile: 'CUSTOMER' });
    expect(verifyToken(t)).toBe(true);
  });

  it('rejects a tampered payload (a customer cannot promote themselves to ADMIN)', () => {
    const [h, , sig] = signToken({ uid: 3, profile: 'CUSTOMER', exp: soon() }).split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 3, profile: 'ADMIN', exp: soon() })).toString('base64url');
    expect(readToken(`${h}.${forged}.${sig}`)).toBeNull();
    expect(verifyAdmin(`${h}.${forged}.${sig}`)).toBe(false);
  });

  it('rejects expired tokens and tokens signed with another secret', () => {
    expect(readToken(signToken({ profile: 'ADMIN', exp: Date.now() - 1 }))).toBeNull();
    const t = signToken({ profile: 'ADMIN', exp: soon() });
    process.env['JWT_SECRET'] = 'another-secret';
    expect(readToken(t)).toBeNull();
  });

  it('rejects garbage', () => {
    expect(readToken('')).toBeNull();
    expect(readToken('a.b')).toBeNull();
    expect(readToken('a.b.c')).toBeNull();
  });

  it('verifyAdmin is true only for the ADMIN profile', () => {
    expect(verifyAdmin(signToken({ profile: 'ADMIN', exp: soon() }))).toBe(true);
    expect(verifyAdmin(signToken({ profile: 'CUSTOMER', exp: soon() }))).toBe(false);
    expect(verifyAdmin(signToken({ profile: 'ACCOUNTANT', exp: soon() }))).toBe(false);
    expect(verifyAdmin(signToken({ exp: soon() }))).toBe(false);
  });
});
