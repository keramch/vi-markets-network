import { db } from "../firebase";

// ── Is this member's Pro active? (T161 step 1, replaces T158) ────────────────
// The one rule, used by every route that gives Pro something Free doesn't get.
// The browser has a copy in frontend/utils.ts (isProActive): keep them the same.
//
//   - Founding members: always, whatever else the record says.
//   - Stripe subscriptions (`status` set by the Stripe webhook): while it is
//     trialing, active, or past_due. past_due is the 30-day grace period while
//     Stripe retries a failed renewal; after that Stripe cancels it.
//   - Older records with no `status`: Pro until termEnds (the one-time terms
//     sold before T161), or with no end date if HQ set Pro by hand.
//
// Only the server (Stripe webhook, HQ) writes `subscription`; members can't
// (users.ts SELF_EDITABLE_USER_FIELDS).

export const PRO_ACTIVE_STATUSES = ["trialing", "active", "past_due"];

// What Free gets. The profile editor shows the same limits (ProfileManager.tsx).
export const FREE_LIMITS = { photos: 3, attendingMarkets: 3 };

export function isProActive(subscription: Record<string, any> | null | undefined, now = Date.now()): boolean {
  if (!subscription) return false;
  if (subscription.foundingMember === true) return true;
  if (subscription.tier !== "pro" && subscription.tier !== "superPro") return false;
  if (subscription.status) return PRO_ACTIVE_STATUSES.includes(subscription.status);
  if (!subscription.termEnds) return true;
  const ends = Date.parse(subscription.termEnds);
  return Number.isNaN(ends) ? false : ends > now;
}

// When a newly bought one-time term ends (T157). It starts when the term the
// member has already paid for runs out, so renewing early loses no days; with
// nothing left to run, it starts now.
export function nextTermEnds(subscription: Record<string, any> | null | undefined, months: number, now = new Date()): Date {
  const hasPro = subscription?.tier === "pro" || subscription?.tier === "superPro";
  const paidUntil = hasPro ? Date.parse(subscription?.termEnds) : NaN;
  const ends = new Date(paidUntil > now.getTime() ? paidUntil : now.getTime());
  ends.setMonth(ends.getMonth() + months);
  return ends;
}

export async function userHasPro(uid: string): Promise<boolean> {
  const doc = await db.collection("users").doc(uid).get();
  return isProActive(doc.data()?.subscription);
}

// A Free member's save may keep what they already have (a lapsed Pro member
// keeps their photos), but can't add past the Free limit. Returns an error
// message, or null if the save is fine.
export function checkFreeLimits(updates: Record<string, any>, existing: Record<string, any>): string | null {
  const grew = (field: keyof typeof FREE_LIMITS) => {
    if (!Array.isArray(updates[field])) return false;
    const before = Array.isArray(existing[field]) ? existing[field].length : 0;
    return updates[field].length > FREE_LIMITS[field] && updates[field].length > before;
  };
  if (grew("photos")) return `Free members can have up to ${FREE_LIMITS.photos} gallery photos. Upgrade to Pro for more.`;
  if (grew("attendingMarkets")) return `Free members can list up to ${FREE_LIMITS.attendingMarkets} markets. Upgrade to Pro for more.`;
  return null;
}
