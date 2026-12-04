import { Router } from "express";
import admin from "firebase-admin";
import { db } from "../firebase";
import { requireAuth, requireAdmin } from "../middleware/auth";
import {
  VERIFICATION_METHODS,
  VERIFIABLE_COLLECTIONS,
  VerifiableCollection,
  Verification,
  VerificationMethod,
  logVerification,
} from "../utils/verification";

// Hand checks (T151). Admins only: no other route can write `verification`.
//   PUT    /verification/:collection/:id          { method, note? } → set (or replace)
//   DELETE /verification/:collection/:id          → clear
//   GET    /verification/:collection/:id/history  → every change, newest first
// :collection is markets, organizers or vendors.

const router = Router();
router.use(requireAuth, requireAdmin);

const NOTE_MAX = 500;

function collectionParam(value: string): VerifiableCollection | null {
  return (VERIFIABLE_COLLECTIONS as string[]).includes(value) ? (value as VerifiableCollection) : null;
}

router.put("/:collection/:id", async (req, res) => {
  const collection = collectionParam(req.params.collection);
  if (!collection) return res.status(400).json({ error: "Unknown record type" });
  const { method, note } = req.body ?? {};
  if (!(VERIFICATION_METHODS as readonly string[]).includes(method)) {
    return res.status(400).json({ error: "Please choose how it was checked." });
  }
  if (note !== undefined && typeof note !== "string") return res.status(400).json({ error: "note must be text" });
  const cleanNote = typeof note === "string" ? note.trim().slice(0, NOTE_MAX) : "";

  try {
    const docRef = db.collection(collection).doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ error: "Not found" }); // never create a record by checking it

    const verification: Verification = {
      status: "verified",
      method: method as VerificationMethod,
      at: new Date().toISOString(),
      by: req.user!.uid,
      ...(cleanNote ? { note: cleanNote } : {}),
    };
    await docRef.update({ verification });
    await logVerification({
      collection,
      recordId: doc.id,
      action: "set",
      by: req.user!.uid,
      verification,
      previous: doc.data()?.verification ?? null,
    });
    return res.json({ id: doc.id, verified: true, verification });
  } catch (err) {
    console.error("Error setting verification:", err);
    return res.status(500).json({ error: "Failed to save the check" });
  }
});

router.delete("/:collection/:id", async (req, res) => {
  const collection = collectionParam(req.params.collection);
  if (!collection) return res.status(400).json({ error: "Unknown record type" });

  try {
    const docRef = db.collection(collection).doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ error: "Not found" });
    const previous = doc.data()?.verification;
    if (previous) {
      await docRef.update({ verification: admin.firestore.FieldValue.delete() });
      await logVerification({ collection, recordId: doc.id, action: "cleared", by: req.user!.uid, previous });
    }
    return res.json({ id: doc.id, verified: false });
  } catch (err) {
    console.error("Error clearing verification:", err);
    return res.status(500).json({ error: "Failed to clear the check" });
  }
});

router.get("/:collection/:id/history", async (req, res) => {
  const collection = collectionParam(req.params.collection);
  if (!collection) return res.status(400).json({ error: "Unknown record type" });

  try {
    // Filtered on one field and sorted here, so no composite index is needed
    const snap = await db.collection("verificationLog").where("recordId", "==", req.params.id).get();
    const entries = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as Record<string, any>))
      .filter(e => e.collection === collection)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return res.json(entries);
  } catch (err) {
    console.error("Error reading verification history:", err);
    return res.status(500).json({ error: "Failed to load the history" });
  }
});

export default router;
