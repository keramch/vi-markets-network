import { db } from "../firebase";

// ── Ownership checks for organizers, vendors and their markets ────────────────

export type ListingCollection = "organizers" | "vendors";

// A suspended or archived organizer or vendor is closed: HQ took it down, so
// the public doesn't see it and its owner can't change it or its markets.
// Only HQ (admins) can reopen it. A listing with no status counts as open.
export function isListingClosed(data: FirebaseFirestore.DocumentData | undefined): boolean {
  return data?.status === "suspended" || data?.status === "archived";
}

// An organizer page is public once it has a name and an About Us of at least
// this many characters (Kera, Dec 5). The server shows it then; owners don't
// choose. The profile editor shows the same rule (frontend/utils.ts).
export const ORGANIZER_ABOUT_MIN = 80;

// What an organizer page still needs before it can be public, or null.
export function organizerPageProblem(name: unknown, about: unknown): string | null {
  const missing: string[] = [];
  if (!String(name ?? "").trim()) missing.push("an organizer name");
  const aboutLength = String(about ?? "").trim().length;
  if (aboutLength < ORGANIZER_ABOUT_MIN) missing.push(`an About Us of at least ${ORGANIZER_ABOUT_MIN} characters (it has ${aboutLength})`);
  return missing.length ? `Your organizer page needs ${missing.join(" and ")}.` : null;
}

// When HQ suspends an organizer it chooses whether their markets go too
// (Kera, Dec 5): a fake organizer's markets are probably fake, but a real
// market shouldn't vanish on its vendors and shoppers. marketsHidden is set
// only by HQ, and counts only while the organizer is closed, so reactivating
// brings the markets back. Vendors' links to the markets are never touched.
export function marketsHiddenWithOrganizer(organizer: FirebaseFirestore.DocumentData | null | undefined): boolean {
  return !!organizer && organizer.marketsHidden === true && isListingClosed(organizer);
}

// The organizer's own owner still sees them (on My Markets, with the
// suspended notice), so leave out organizers `callerUid` owns.
export async function getOrganizerIdsWithHiddenMarkets(callerUid?: string): Promise<Set<string>> {
  const snap = await db.collection("organizers").where("marketsHidden", "==", true).get();
  return new Set(snap.docs
    .filter(d => isListingClosed(d.data()) && !(callerUid && d.data().ownerId === callerUid))
    .map(d => d.id));
}

export const CLOSED_LISTING_MESSAGE =
  "This account is suspended, so changes can't be saved. Please contact VI Markets.";

// True if `uid` owns the organizer/vendor doc (its ownerId field) and it is
// open. Every owner right (editing the page, its markets, applications,
// replying to reviews) goes through here, so suspending closes them all.
export async function ownsListing(uid: string, collection: ListingCollection, id: string): Promise<boolean> {
  if (!id) return false;
  const doc = await db.collection(collection).doc(id).get();
  return doc.exists && doc.data()?.ownerId === uid && !isListingClosed(doc.data());
}

// Never stored — computed on read (id is the doc ID; ownerFoundingMember and
// reviews are added by GET /organizers and GET /vendors from other collections)
// verified is computed too (utils/verification.ts).
const COMPUTED_LISTING_FIELDS = ["id", "ownerFoundingMember", "reviews", "verified"];

// Never written by a profile save, even an admin's: the profile editor sends
// the whole listing back, so a save from an old page could undo a newer hand
// check. Only routes/verification.ts writes it (T151).
const NEVER_SAVED_FIELDS = ["verification"];

// The only fields an owner may change on their own listing (T101). Everything
// else is admin-only: ownership (ownerId, organizerUid, coManagerUids), status,
// Featured placement, joinDate, slug, an organizer's vendorIds, and any made-up
// field. The profile editor sends the whole listing back on save, so other
// fields are silently dropped rather than rejected.
// Taken from Organizer and Vendor in frontend/types.ts plus the fields live
// listings hold (category, categories and attendingMarketIds are legacy).
const SHARED_OWNER_FIELDS = [
  "name",
  "logoUrl",
  "headerPhotoUrl",
  "headerPhotoPosition",
  "description",
  "photos",
  "contact",
  "tags",
  "promotions",
  "updatedAt",
];
const OWNER_EDITABLE_FIELDS: Record<ListingCollection, Set<string>> = {
  organizers: new Set([
    ...SHARED_OWNER_FIELDS,
    "marketTypes",
    "location",
    "schedule",
    "amenities",
    "paymentOptions",
    "seasonalInfo",
    "accessibility",
    "applicationFormQuestions",
    "allowedVendorCategories",
    "externalEventUrl",
  ]),
  vendors: new Set([
    ...SHARED_OWNER_FIELDS,
    "vendorTypes",
    "category",
    "categories",
    "priceRange",
    "attendingMarkets",
    "attendingMarketIds",
    "productHighlights",
    "sustainabilityPractices",
    "certifications",
    "originStory",
    "city",
  ]),
};

export function sanitizeListingUpdate(
  updates: Record<string, unknown>,
  callerIsAdmin: boolean,
  collection: ListingCollection,
): Record<string, unknown> {
  const clean = { ...updates };
  for (const key of [...COMPUTED_LISTING_FIELDS, ...NEVER_SAVED_FIELDS]) delete clean[key];
  if (!callerIsAdmin) {
    for (const key of Object.keys(clean)) {
      if (!OWNER_EDITABLE_FIELDS[collection].has(key)) delete clean[key];
    }
  }
  return clean;
}
