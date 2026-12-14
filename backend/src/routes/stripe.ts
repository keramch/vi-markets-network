import express, { Router } from "express";
import Stripe from "stripe";
import { db, auth } from "../firebase";
import { nextTermEnds } from "../utils/membership";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: "2026-06-24.dahlia" });

const router = Router();

const PRICE_MAP: Record<string, string | undefined> = {
  "6month":  process.env.STRIPE_PRICE_6MONTH,
  "12month": process.env.STRIPE_PRICE_12MONTH,
};

// POST /stripe/create-checkout-session
router.post("/create-checkout-session", express.json(), async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const token = authHeader.split("Bearer ")[1];

  let decoded: Awaited<ReturnType<typeof auth.verifyIdToken>>;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }

  const { priceId } = req.body as { priceId?: string };
  // The account being upgraded is always the signed-in caller (any uid in the body is ignored)
  const uid = decoded.uid;

  if (!priceId) {
    return res.status(400).json({ error: "priceId is required" });
  }

  const stripePriceId = PRICE_MAP[priceId];
  if (!stripePriceId) {
    return res.status(400).json({ error: "Invalid priceId" });
  }

  const billingCycle = priceId === "6month" ? "6month" : "annual";

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: stripePriceId, quantity: 1 }],
      currency: "cad",
      success_url: "https://vimarkets.ca/dashboard?payment=success&session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "https://vimarkets.ca/dashboard?payment=cancelled",
      customer_email: decoded.email,
      metadata: { uid, billingCycle },
      allow_promotion_codes: true,
      automatic_tax: { enabled: true },
      billing_address_collection: 'auto',
    });

    return res.json({ url: session.url });
  } catch (err) {
    console.error("Stripe checkout session error:", err);
    return res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// POST /stripe/webhook
// express.raw() is applied per-route so the raw body is preserved for signature verification.
// This router is mounted in index.ts BEFORE the global express.json() middleware.
router.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!sig || !webhookSecret) {
    console.error("Stripe webhook: missing signature header or STRIPE_WEBHOOK_SECRET env var");
    return res.status(400).json({ error: "Missing webhook configuration" });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error("Stripe webhook signature verification failed:", err);
    return res.status(400).json({ error: "Webhook signature verification failed" });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const { uid, billingCycle } = session.metadata ?? {};
    console.log("Stripe webhook session.metadata:", session.metadata);

    if (!uid || !billingCycle) {
      console.error("Stripe webhook: missing uid or billingCycle in session metadata", session.id);
      return res.sendStatus(200);
    }

    const stripeCustomerId =
      (typeof session.customer === "string" ? session.customer : null) ??
      session.customer_details?.email ??
      null;

    const stripePaymentId =
      typeof session.payment_intent === "string" ? session.payment_intent : null;

    const months = billingCycle === "6month" ? 6 : 12;
    let termDate: Date | null = null;

    try {
      const userRef = db.collection("users").doc(uid);
      // Read and write together: the new term is added to the current one, so
      // the same payment must never be counted twice (Stripe can redeliver).
      termDate = await db.runTransaction(async tx => {
        const current = (await tx.get(userRef)).data()?.subscription;
        const counted: string[] = current?.stripeSessionIds ?? [];
        if (counted.includes(session.id) || (stripePaymentId && current?.stripePaymentId === stripePaymentId)) {
          return null;
        }
        const ends = nextTermEnds(current, months);
        tx.set(
          userRef,
          {
            subscription: {
              tier: "pro",
              billingCycle,
              termEnds: ends.toISOString(),
              introRate: true,
              stripeCustomerId,
              stripePaymentId,
              stripeSessionIds: [...counted, session.id],
            },
          },
          { merge: true }
        );
        return ends;
      });
    } catch (err) {
      console.error("Stripe webhook: failed to update user subscription for uid", uid, err);
      // An error status makes Stripe try again later (for up to 3 days). Safe,
      // because a payment already counted is skipped above.
      return res.sendStatus(500);
    }

    // Already counted: there's no new term to tell Brevo about
    if (!termDate) return res.sendStatus(200);

    const contactEmail = session.customer_details?.email;
    if (contactEmail) {
      const dd = String(termDate.getDate()).padStart(2, '0');
      const mm = String(termDate.getMonth() + 1).padStart(2, '0');
      const yyyy = termDate.getFullYear();
      const brevoDate = `${mm}/${dd}/${yyyy}`;

      try {
        const brevoRes = await fetch(
          `https://api.brevo.com/v3/contacts/${encodeURIComponent(contactEmail)}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              "api-key": process.env.BREVO_API_KEY ?? "",
            },
            body: JSON.stringify({
              attributes: {
                MEMBERSHIP_ENDS: brevoDate,
                SUBSCRIPTION_TIER: "Pro",
                BILLING_CYCLE: billingCycle,
              },
            }),
          }
        );
        if (!brevoRes.ok) {
          const body = await brevoRes.text();
          console.error("Stripe webhook: Brevo contact update failed", brevoRes.status, body);
        }
      } catch (err) {
        console.error("Stripe webhook: Brevo contact update threw", err);
      }
    }
  }

  // checkout.session.expired — no action needed
  return res.sendStatus(200);
});

export default router;
