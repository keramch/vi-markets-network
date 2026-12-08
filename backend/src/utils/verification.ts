import { db } from "../firebase";

// ── Hand checks (T151, trust step 1) ──────────────────────────────────────────
// A person at VI Markets checked who is behind a market, organizer or vendor.
// Stored as `verification` on the record; a missing object means not checked.
// Only an admin sets or clears it, through routes/verification.ts, and nothing
// automatic ever sets it (a match against a list is a reason for a person to
// check, never a check in itself). The one exception to "only through
// routes/verification.ts": an unclaimed market an admin adds in HQ starts
// checked (added_in_hq, Kera Dec 8), because HQ only adds markets it has
// looked into. That is still a person's check. Separate from foundingMember.
//
// Only admins see the record itself. Everyone else gets `verified: true/false`.
// A market counts as checked if it was checked itself or its organizer was
// (isMarketVerified). Every change is kept in `verificationLog` (admin only).

export const VERIFICATION_METHODS = ["invited_by_kera", "list_match", "evidence_route", "vouched", "added_in_hq", "other"] as const;
export type VerificationMethod = typeof VERIFICATION_METHODS[number];

export interface Verification {
  status: "verified";
  method: VerificationMethod;
  at: string;   // ISO time it was set
  by: string;   // admin uid
  note?: string;
}

export type VerifiableCollection = "markets" | "organizers" | "vendors";
export const VERIFIABLE_COLLECTIONS: VerifiableCollection[] = ["markets", "organizers", "vendors"];

export function hasVerification(data: Record<string, any> | undefined | null): boolean {
  return data?.verification?.status === "verified";
}

// The one rule for whether a market shows as checked
export function isMarketVerified(market: Record<string, any> | undefined | null, organizer: Record<string, any> | undefined | null): boolean {
  return hasVerification(market) || (!!market?.organizerId && hasVerification(organizer));
}

// Ids of every checked organizer (only the ids are read, not the documents)
export async function getVerifiedOrganizerIds(): Promise<Set<string>> {
  const snap = await db.collection("organizers").where("verification.status", "==", "verified").select().get();
  return new Set(snap.docs.map(d => d.id));
}

// One organizer's record, for working out a single market's yes/no
export async function getOrganizerData(organizerId: string | null | undefined): Promise<Record<string, any> | null> {
  if (!organizerId) return null;
  return (await db.collection("organizers").doc(organizerId).get()).data() ?? null;
}

// What a response carries: admins keep the full record, everyone else only the yes/no
export function shapeVerification<T extends Record<string, any>>(data: T, verified: boolean, callerIsAdmin: boolean): Omit<T, "verification"> & { verified: boolean; verification?: Verification } {
  const { verification, ...rest } = data;
  return callerIsAdmin && verification ? { ...rest, verified, verification } : { ...rest, verified };
}

// A market, with its yes/no worked out from the market and its organizer
export function shapeMarket<T extends Record<string, any>>(data: T, verifiedOrganizerIds: Set<string>, callerIsAdmin: boolean) {
  const organizer = data.organizerId && verifiedOrganizerIds.has(data.organizerId) ? { verification: { status: "verified" } } : null;
  const verified = isMarketVerified(data, organizer);
  return shapeVerification(data, verified, callerIsAdmin);
}

export function shapeListing<T extends Record<string, any>>(data: T, callerIsAdmin: boolean) {
  return shapeVerification(data, hasVerification(data), callerIsAdmin);
}

// One line in the history. action: set, cleared, or cleared because a market
// changed organizer.
export async function logVerification(entry: {
  collection: VerifiableCollection;
  recordId: string;
  action: "set" | "cleared" | "cleared_organizer_change";
  by: string;
  verification?: Verification;
  previous?: Verification | null;
  note?: string;
}): Promise<void> {
  const clean = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined));
  await db.collection("verificationLog").add({ ...clean, at: new Date().toISOString() });
}
