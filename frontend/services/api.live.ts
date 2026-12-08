import { signInWithEmailAndPassword } from "firebase/auth";
import { firebaseAuth } from "./firebase";
import type { SpamGuardFields } from "../components/SpamGuard";
import type {
  Organizer,
  Vendor,
  User,
  Review,
  Application,
  NotificationSettings,
  MemberStatus,
  Market,
  Follow,
  Verification,
  VerificationMethod,
  VerificationLogEntry
} from "../types";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

// Error thrown for non-2xx responses. `field` is set when the backend says which
// form field caused the problem (e.g. "password" or "email" on signup).
export class ApiError extends Error {
  status: number;
  field?: string;
  constructor(message: string, status: number, field?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.field = field;
  }
}

// Returns an Authorization header for the signed-in user, or {} if signed out.
// The backend uses this to check who is making each request.
// Waits for Firebase to restore a returning member's sign-in first: on page
// load currentUser is briefly null, and a call sent then went out signed out
// (an owner's hidden organizer page came back empty, so their editor was blank).
export async function authHeader(): Promise<Record<string, string>> {
  await firebaseAuth.authStateReady();
  const user = firebaseAuth.currentUser;
  if (!user) return {};
  try {
    return { Authorization: `Bearer ${await user.getIdToken()}` };
  } catch {
    return {};
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(await authHeader()),
      ...(options.headers || {})
    }
  });

  if (!res.ok) {
    let message = `Request failed with ${res.status}`;
    let field: string | undefined;
    try {
      const data = await res.json();
      if (data && typeof (data as any).error === "string") {
        message = (data as any).error;
      }
      if (data && typeof (data as any).field === "string") {
        field = (data as any).field;
      }
    } catch {
      // ignore JSON parse errors
    }
    throw new ApiError(message, res.status, field);
  }

  try {
    return (await res.json()) as T;
  } catch {
    // if no JSON body
    return undefined as unknown as T;
  }
}

// -------- NORMALIZERS --------

function normalizeOrganizer(raw: any): Organizer {
  return {
    ...raw,
    reviews: raw.reviews || [],
    photos: raw.photos || [],
    status: raw.status || "active",
    location:
  raw.location ||
  ({
    address: "",
    city: "",
    region: "",
    coordinates: undefined
  } as any)
  } as Organizer;
}

function normalizeVendor(raw: any): Vendor {
  return {
    ...raw,
    reviews: raw.reviews || [],
    photos: raw.photos || [],
    attendingMarkets: raw.attendingMarkets || [],
    status: raw.status || "active"
  } as Vendor;
}

function normalizeUser(raw: any): User {
  return {
    ...raw,
    notificationSettings:
      raw.notificationSettings || {
        favoriteMarket: true,
        favoriteVendor: true,
        nearbyMarket: false
      }
  } as User;
}

function normalizeApplication(raw: any): Application {
  return {
    ...raw,
    customResponses: raw.customResponses || []
  } as Application;
}

// -------- API FUNCTIONS --------

// LISTS

export const getOrganizers = async (): Promise<Organizer[]> => {
  const raw = await request<any[]>("/organizers");
  return raw.map(normalizeOrganizer);
};

export const getVendors = async (): Promise<Vendor[]> => {
  const raw = await request<any[]>("/vendors");
  return raw.map(normalizeVendor);
};

export const getUsers = async (): Promise<User[]> => {
  const raw = await request<any[]>("/users");
  return raw.map(normalizeUser);
};

export const getApplications = async (): Promise<Application[]> => {
  const raw = await request<any[]>("/applications");
  return raw.map(normalizeApplication);
};

// LOGIN — signs in via Firebase Auth, then fetches the Firestore user document

export const login = async (email: string, password: string): Promise<User> => {
  const credential = await signInWithEmailAndPassword(firebaseAuth, email, password);
  const authedEmail = credential.user.email!;
  return fetchMe(authedEmail);
};

// FETCH ME — retrieves the signed-in user's own Firestore doc (used after login / on page reload).
// The backend identifies the user from the auth token; the email param is ignored.

export const fetchMe = (email: string): Promise<User> => {
  return request<User>(`/auth/me?email=${encodeURIComponent(email)}`).then(normalizeUser);
};

// REGISTER

export const register = (data: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  accountType: "vendor" | "organizer" | "community";
  businessName?: string;
  city?: string;
  description?: string;
  plan?: string;
  vendorTypes?: string[];
  categories?: string[];
  tags?: string[];
  marketCategories?: string[];
  newsletterOptIn?: boolean;
} & SpamGuardFields): Promise<User> => {
  return request<User>("/users/register", {
    method: "POST",
    body: JSON.stringify(data),
  }).then(normalizeUser);
};

// REGISTER WITH GOOGLE — the person is already signed in to Firebase with
// Google; the backend creates their profile from the verified token
export const registerOAuth = (data: {
  accountType: "vendor" | "organizer" | "community";
  firstName?: string;
  lastName?: string;
  businessName?: string;
  city?: string;
  description?: string;
  vendorTypes?: string[];
  marketCategories?: string[];
  newsletterOptIn?: boolean;
}): Promise<User> => {
  return request<User>("/users/register-oauth", {
    method: "POST",
    body: JSON.stringify(data),
  }).then(normalizeUser);
};

// USERS

export const updateUser = (
  userId: string,
  updates: Partial<User>
): Promise<User> => {
  return request<User>(`/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(updates)
  });
};

export const setFoundingMember = (userId: string, currentSub: User['subscription']): Promise<User> => {
  return updateUser(userId, { subscription: { ...currentSub, tier: 'pro', foundingMember: true } });
};

// MARKETS

// A vendor adds a market they'll be at that isn't listed yet: it goes up as an
// unclaimed market, with their date marked as from a vendor (T128)
export const addMarketFromVendor = (
  payload: { vendorId: string; name: string; city?: string; venueName?: string; address?: string; date?: string }
): Promise<Market> => {
  return request<Market>("/markets/from-vendor", {
    method: "POST",
    body: JSON.stringify(payload),
  });
};

export const updateOrganizer = (
  marketId: string,
  updates: Partial<Organizer>
): Promise<Organizer> => {
  return request<Organizer>(`/organizers/${marketId}`, {
    method: "PATCH",
    body: JSON.stringify(updates)
  });
};

// VENDORS

export const updateVendor = (
  vendorId: string,
  updates: Partial<Vendor>
): Promise<Vendor> => {
  return request<Vendor>(`/vendors/${vendorId}`, {
    method: "PATCH",
    body: JSON.stringify(updates)
  });
};

// REVIEWS

export const addReview = (
  entityType: "market" | "vendor" | "organizer",
  entityId: string,
  reviewData: Omit<Review, "id" | "date" | "status">
): Promise<Review> => {
  const { rating, comment, author, userId, reviewerAccountType } = reviewData;

  return request<Review>("/reviews", {
    method: "POST",
    body: JSON.stringify({
      entityType,
      entityId,
      rating,
      comment,
      author,
      ...(userId ? { userId } : {}),
      ...(reviewerAccountType ? { reviewerAccountType } : {})
    })
  });
};

// All reviews, any status (admin only)
export const getAllReviews = (): Promise<Review[]> => {
  return request<Review[]>("/reviews");
};

// Pending + approved reviews about the signed-in member's own listing
export const getMyListingReviews = (): Promise<Review[]> => {
  return request<Review[]>("/reviews/mine");
};

// Listing owner asks the admin to remove a review of their listing
export const requestReviewRemoval = (
  reviewId: string,
  reason: string
): Promise<{ ok: true; removalRequest: NonNullable<Review["removalRequest"]> }> => {
  return request(`/reviews/${reviewId}/removal-request`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
};

// Admin decides on a removal request: remove (decline the review) or keep it
export const resolveReviewRemoval = (reviewId: string, action: "remove" | "keep"): Promise<Review> => {
  return request<Review>(`/reviews/${reviewId}/removal-request/resolve`, {
    method: "POST",
    body: JSON.stringify({ action }),
  });
};

export const moderateReview = (
  entityId: string, // kept for signature compatibility
  reviewId: string,
  status: "approved" | "declined"
): Promise<void> => {
  return request<void>(`/reviews/${reviewId}`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
};

// APPLICATIONS

export const createApplication = (
  vendorId: string,
  organizerId: string,
  customResponses: { question: string; answer: string }[]
): Promise<Application> => {
  return request<Application>("/applications", {
    method: "POST",
    body: JSON.stringify({ vendorId, organizerId, customResponses })
  });
};

export const updateApplicationStatus = (
  applicationId: string,
  status: "approved" | "rejected"
): Promise<Application> => {
  return request<Application>(`/applications/${applicationId}`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
};

// ADMIN — send message to a member

export const sendAdminMessage = async (
  to: string,
  subject: string,
  body: string
): Promise<void> => {
  return request<void>("/admin/message", {
    method: "POST",
    body: JSON.stringify({ to, subject, body }),
  });
};

// NEWSLETTER SWITCH (Settings) — status comes from Brevo itself
export interface NewsletterStatus {
  subscribed: boolean;
  pendingVerification: boolean; // switched on, but waiting for email verification
}

export const getNewsletterStatus = (): Promise<NewsletterStatus> => {
  return request<NewsletterStatus>("/users/me/newsletter");
};

export const setNewsletterSubscription = (subscribed: boolean): Promise<NewsletterStatus> => {
  return request<NewsletterStatus>("/users/me/newsletter", {
    method: "PUT",
    body: JSON.stringify({ subscribed }),
  });
};

// After a verification link is clicked: lets the backend add the member to the
// Brevo list if eligible (it double-checks with Firebase that the email is verified)
export const notifyEmailVerified = (email: string): Promise<void> => {
  return request<void>("/users/email-verified", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
};

// EMAIL VERIFICATION — backend emails the signed-in user their own verification link

export const sendVerificationEmail = (): Promise<void> => {
  return request<void>("/brevo/send-verification", { method: "POST" });
};

// CONTACT — send a message via a vendor/market profile contact form

export const sendContactMessage = (params: {
  recipientEmail: string;
  recipientName: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
} & SpamGuardFields): Promise<void> => {
  return request<void>("/contact/send", {
    method: "POST",
    body: JSON.stringify(params),
  });
};

// MARKETS (the events people go to; OD-16)

export const getMarkets = async (params: {
  organizerId?: string;
  status?: string;
} = {}): Promise<Market[]> => {
  const qs = new URLSearchParams();
  if (params.organizerId) qs.set("organizerId", params.organizerId);
  if (params.status) qs.set("status", params.status);
  const query = qs.toString();
  return request<Market[]>(`/markets${query ? `?${query}` : ""}`);
};

export const createMarket = (
  data: Partial<Omit<Market, "id" | "createdAt" | "updatedAt">>
): Promise<Market> => {
  return request<Market>("/markets", {
    method: "POST",
    body: JSON.stringify(data),
  });
};

export const updateMarket = (
  id: string,
  updates: Partial<Market>
): Promise<Market> => {
  return request<Market>(`/markets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(updates),
  });
};

export const archiveMarket = (id: string): Promise<void> => {
  return request<void>(`/markets/${id}`, { method: "DELETE" });
};

// Admins only, unclaimed markets only: deletes it and vendors' links to it (T133)
export const deleteMarketPermanently = (id: string): Promise<void> => {
  return request<void>(`/markets/${id}?permanent=1`, { method: "DELETE" });
};

// ADMIN — hand checks (T151). collection: markets, organizers or vendors.

export type VerifiableCollection = "markets" | "organizers" | "vendors";

export const setVerification = (
  collection: VerifiableCollection,
  id: string,
  data: { method: VerificationMethod; note?: string }
): Promise<{ id: string; verified: true; verification: Verification }> => {
  return request(`/verification/${collection}/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
};

export const clearVerification = (
  collection: VerifiableCollection,
  id: string
): Promise<{ id: string; verified: false }> => {
  return request(`/verification/${collection}/${id}`, { method: "DELETE" });
};

export const getVerificationHistory = (
  collection: VerifiableCollection,
  id: string
): Promise<VerificationLogEntry[]> => {
  return request<VerificationLogEntry[]>(`/verification/${collection}/${id}/history`);
};

// ADMIN — hard delete (organizer/vendor + owner user + Firebase Auth)

export const hardDeleteMember = async (
  memberId: string,
  type: "organizer" | "vendor"
): Promise<void> => {
  return request<void>(`/admin/members/${type}/${memberId}`, {
    method: "DELETE",
  });
};

// FOLLOWS

// Fetch all follows for a user. Returns two arrays for easy consumption in App.tsx.
export const fetchFollows = async (
  followerUid: string
): Promise<{ marketIds: string[]; vendorIds: string[]; organizerIds: string[] }> => {
  const follows = await request<Follow[]>(
    `/follows?followerUid=${encodeURIComponent(followerUid)}`
  );
  return {
    marketIds: follows.filter(f => f.targetType === "market").map(f => f.targetId),
    vendorIds: follows.filter(f => f.targetType === "vendor").map(f => f.targetId),
    organizerIds: follows.filter(f => f.targetType === "organizer").map(f => f.targetId),
  };
};

// Create a follow. Returns the created Follow document.
export const addFollow = (
  followerUid: string,
  targetId: string,
  targetType: "market" | "vendor" | "organizer"
): Promise<Follow> => {
  return request<Follow>("/follows", {
    method: "POST",
    body: JSON.stringify({ followerUid, targetId, targetType }),
  });
};

// Remove a follow by uid + targetId lookup (no doc ID needed).
export const removeFollow = (
  followerUid: string,
  targetId: string
): Promise<void> => {
  return request<void>(
    `/follows?followerUid=${encodeURIComponent(followerUid)}&targetId=${encodeURIComponent(targetId)}`,
    { method: "DELETE" }
  );
};
