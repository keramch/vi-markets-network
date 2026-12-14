import { Router } from "express";
import { db } from "../firebase";
import { marketsHiddenWithOrganizer } from "../utils/listingAccess";

// GET /sitemap.xml (T107): every public page, for search engines. vimarkets.ca
// serves it through a rewrite in frontend/vercel.json. Lists only what a
// logged-out visitor can open: published markets, active organizers and vendors.

const router = Router();

// The address the site answers on (vimarkets.ca redirects here)
const SITE = "https://www.vimarkets.ca";
const FIXED_PAGES = ["/", "/markets", "/vendors", "/calendar", "/about", "/pricing", "/privacy", "/terms", "/member-agreement"];

// Built at most once an hour, so crawlers can't run up database reads
const MAX_AGE_MS = 60 * 60 * 1000;
let cache: { xml: string; built: number } | null = null;

// Slugs are letters, numbers, - and _; anything else is left out, which also
// means nothing needs escaping in the XML
function pagePath(section: string, data: FirebaseFirestore.DocumentData): string | null {
  return typeof data.slug === "string" && /^[A-Za-z0-9_-]+$/.test(data.slug) ? `/${section}/${data.slug}` : null;
}

async function buildSitemap(): Promise<string> {
  const [markets, organizers, vendors] = await Promise.all([
    db.collection("markets").where("status", "==", "published").get(),
    db.collection("organizers").get(),
    db.collection("vendors").where("status", "==", "active").get(),
  ]);
  // Markets HQ hid along with their suspended organizer
  const hidden = new Set(organizers.docs.filter(d => marketsHiddenWithOrganizer(d.data())).map(d => d.id));

  const paths = [
    ...FIXED_PAGES,
    ...markets.docs.filter(d => !hidden.has(d.data().organizerId)).map(d => pagePath("markets", d.data())),
    ...organizers.docs
      .filter(d => d.data().status === "active" && d.data().pageHidden !== true)
      .map(d => pagePath("organizers", d.data())),
    ...vendors.docs.map(d => pagePath("vendors", d.data())),
  ].filter((p): p is string => p !== null);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map(p => `  <url><loc>${SITE}${p}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");
}

router.get("/", async (_req, res) => {
  try {
    if (!cache || Date.now() - cache.built > MAX_AGE_MS) {
      cache = { xml: await buildSitemap(), built: Date.now() };
    }
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(cache.xml);
  } catch (err) {
    console.error("Error building sitemap:", err);
    return res.status(500).send("Sitemap unavailable");
  }
});

export default router;
