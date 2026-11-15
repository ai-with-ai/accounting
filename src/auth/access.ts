/** Profiles of the accounting application (user.PROFILE). */
export const PROFILES = ['ADMIN', 'CUSTOMER', 'ACCOUNTANT'] as const;
export type Profile = (typeof PROFILES)[number];

export const isProfile = (v: unknown): v is Profile => PROFILES.includes(v as Profile);

/** The authenticated user a request acts as. */
export interface Principal { id: number; profile: Profile }

/**
 * Whose data a principal may read and change (invoices, attachments, zips):
 *   ADMIN       everyone's
 *   CUSTOMER    only their own
 *   ACCOUNTANT  only the customers they supervise (`supervises`, looked up in `relationship` by the caller)
 */
export function canAccessUser(p: Principal, targetUserId: number, supervises: boolean): boolean {
  switch (p.profile) {
    case 'ADMIN':      return true;
    case 'CUSTOMER':   return p.id === targetUserId;
    case 'ACCOUNTANT': return p.id !== targetUserId && supervises;
    default:           return false;
  }
}
