import { canAccessUser, isProfile } from './access';

describe('canAccessUser', () => {
  it('ADMIN reaches everyone', () => {
    expect(canAccessUser({ id: 1, profile: 'ADMIN' }, 99, false)).toBe(true);
  });

  it('CUSTOMER reaches only themselves, even if a relationship row said otherwise', () => {
    const me = { id: 7, profile: 'CUSTOMER' } as const;
    expect(canAccessUser(me, 7, false)).toBe(true);
    expect(canAccessUser(me, 8, false)).toBe(false);
    expect(canAccessUser(me, 8, true)).toBe(false);
  });

  it('ACCOUNTANT reaches only the customers they supervise', () => {
    const me = { id: 5, profile: 'ACCOUNTANT' } as const;
    expect(canAccessUser(me, 7, true)).toBe(true);
    expect(canAccessUser(me, 7, false)).toBe(false);
  });

  it('ACCOUNTANT never reaches their own data through the supervision rule', () => {
    expect(canAccessUser({ id: 5, profile: 'ACCOUNTANT' }, 5, true)).toBe(false);
  });

  it('an unknown profile reaches nothing', () => {
    expect(canAccessUser({ id: 1, profile: 'HACKER' as never }, 1, true)).toBe(false);
  });
});

describe('isProfile', () => {
  it('accepts the three profiles and nothing else', () => {
    expect(['ADMIN', 'CUSTOMER', 'ACCOUNTANT'].every(isProfile)).toBe(true);
    expect(['admin', '', 'ROOT', null, undefined, 1].some(isProfile)).toBe(false);
  });
});
