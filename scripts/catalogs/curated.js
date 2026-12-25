/**
 * Static fallback generator for the 8 Cinemeta-style TMDB catalogs.
 *
 * Uses the exact same 100% TMDB/IMDb engine as the live /catalogs/manifest.json
 * endpoint (zero provider scraping), so the static GitHub raw addon/manifest.json
 * mirror stays identical in quality.
 */

"use strict";

const { CURATED_CATALOG_DEFS, getCatalog } = require("../../lib/cinemeta-catalog");
const { dedupeMetas } = require("./tmdb");

const PAGES_PER_CATALOG = 5; // 5 x 20 = up to 100 items per static catalog file

async function fetchCatalogPages(def, pages = PAGES_PER_CATALOG) {
  const all = [];
  for (let p = 0; p < pages; p++) {
    const skip = p * 20;
    const extra = skip > 0 ? `skip=${skip}` : "";
    const res = await getCatalog(def.type, def.id, extra);
    const list = (res && Array.isArray(res.metas)) ? res.metas : [];
    if (!list.length) break;
    all.push(...list);
  }
  return dedupeMetas(all);
}

async function buildAllCuratedCatalogs() {
  console.log("[1/1] Fetching 8 Cinemeta-style catalogs live from TMDB (zero provider scraping)...");

  const catalogs = {};
  const sources = {};

  await Promise.all(
    CURATED_CATALOG_DEFS.map(async (def) => {
      const t0 = Date.now();
      try {
        const items = await fetchCatalogPages(def, PAGES_PER_CATALOG);
        catalogs[def.id] = items;
        sources[def.id] = { ok: items.length > 0, count: items.length, error: null };
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`  [tmdb] ${def.id.padEnd(23)} ${String(items.length).padStart(3)} items (${sec}s)`);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        catalogs[def.id] = [];
        sources[def.id] = { ok: false, count: 0, error: msg };
        console.warn(`  [tmdb] ${def.id.padEnd(23)} FAILED: ${msg}`);
      }
    })
  );

  return { catalogs, sources };
}

module.exports = {
  CURATED_CATALOG_DEFS,
  buildAllCuratedCatalogs,
};
