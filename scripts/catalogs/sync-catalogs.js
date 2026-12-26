/**
 * Syncs Stremio/Nuvio-compatible static catalog JSON files for the 8 curated
 * Tamil Nuvio catalogs and refreshes pre-built sitemap indexes.
 *
 * Usage:
 *   node scripts/catalogs/sync-catalogs.js
 *
 * Output layout (installable directly in Nuvio via Addons -> Add Addon):
 *   addon/manifest.json
 *   addon/health.json
 *   addon/catalog/movie/<catalogId>.json
 *   addon/catalog/movie/<catalogId>/skip=100.json  (when > 100 items)
 *   addon/catalog/series/<catalogId>.json
 *   addon/indexes/<providerId>.json
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { CURATED_CATALOG_DEFS, buildAllCuratedCatalogs } = require("./curated");
const { dedupeMetas, isImdbId } = require("./tmdb");

const ROOT = path.join(__dirname, "..", "..");
const ADDON_DIR = path.join(ROOT, "addon");
const CATALOG_DIR = path.join(ADDON_DIR, "catalog");
const PAGE_SIZE = 100;

function readJsonIfExists(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function writeJsonIfChanged(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const next = JSON.stringify(obj, null, 2) + "\n";
  try {
    const prev = fs.readFileSync(filePath, "utf8");
    if (prev === next) return false;
  } catch (_) {}
  fs.writeFileSync(filePath, next, "utf8");
  return true;
}

/**
 * Load all existing metas for a catalog (base page + skip=* pages) so we can
 * preserve last-known-good data if a build unexpectedly returns empty.
 */
function readExistingCatalog(type, catalogId) {
  const basePath = path.join(CATALOG_DIR, type, `${catalogId}.json`);
  const base = readJsonIfExists(basePath);
  if (!base || !Array.isArray(base.metas)) return [];
  const all = [...base.metas];
  const skipDir = path.join(CATALOG_DIR, type, catalogId);
  if (fs.existsSync(skipDir)) {
    const files = fs.readdirSync(skipDir)
      .filter((f) => /^skip=\d+\.json$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    for (const f of files) {
      const page = readJsonIfExists(path.join(skipDir, f));
      if (page && Array.isArray(page.metas)) all.push(...page.metas);
    }
  }
  return all;
}

/**
 * Write a catalog in Stremio-compatible pages of PAGE_SIZE (100).
 */
function writePaginatedCatalog(type, catalogId, metas) {
  const clean = dedupeMetas(metas || []).filter((m) => m && isImdbId(m.id));
  const firstPage = clean.slice(0, PAGE_SIZE);
  writeJsonIfChanged(path.join(CATALOG_DIR, type, `${catalogId}.json`), { metas: firstPage });

  const skipDir = path.join(CATALOG_DIR, type, catalogId);
  const writtenSkipFiles = new Set();

  for (let skip = PAGE_SIZE; skip < clean.length; skip += PAGE_SIZE) {
    const fname = `skip=${skip}.json`;
    writtenSkipFiles.add(fname);
    writeJsonIfChanged(path.join(skipDir, fname), { metas: clean.slice(skip, skip + PAGE_SIZE) });
  }

  // Remove stale skip pages if the catalog shrank
  if (fs.existsSync(skipDir)) {
    for (const f of fs.readdirSync(skipDir)) {
      if (/^skip=\d+\.json$/.test(f) && !writtenSkipFiles.has(f)) {
        fs.unlinkSync(path.join(skipDir, f));
      }
    }
    if (fs.readdirSync(skipDir).length === 0) {
      fs.rmdirSync(skipDir);
    }
  }

  return clean.length;
}

/**
 * Remove any old per-provider or obsolete catalog files/directories under addon/catalog/.
 */
function pruneStaleCatalogFiles() {
  const keepByType = { movie: new Set(), series: new Set() };
  for (const def of CURATED_CATALOG_DEFS) {
    if (keepByType[def.type]) keepByType[def.type].add(def.id);
  }

  for (const type of ["movie", "series"]) {
    const dir = path.join(CATALOG_DIR, type);
    if (!fs.existsSync(dir)) continue;
    const keep = keepByType[type];
    for (const entry of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, entry);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        if (!keep.has(entry)) {
          fs.rmSync(fullPath, { recursive: true, force: true });
          console.log(`[CLEAN] Removed stale catalog dir: ${type}/${entry}/`);
        }
      } else if (entry.endsWith(".json")) {
        const id = entry.slice(0, -5);
        if (!keep.has(id)) {
          fs.unlinkSync(fullPath);
          console.log(`[CLEAN] Removed stale catalog file: ${type}/${entry}`);
        }
      }
    }
  }
}

function buildManifest() {
  const rootManifest = readJsonIfExists(path.join(ROOT, "manifest.json"), { version: "1.0.0" });
  const catalogs = CURATED_CATALOG_DEFS.map((c) => ({
    type: c.type,
    id: c.id,
    name: c.name,
    extra: [{ name: "skip", isRequired: false }],
  }));

  return {
    id: "org.acenxn.tamilnuvio.catalogs",
    version: rootManifest.version || "1.0.0",
    name: "Tamil Nuvio · Catalogs",
    description: "Curated Tamil movies, Tamil series, Tamil dubbed, anime & cartoon catalogs (Latest Tamil Releases, Popular Tamil Movies/Series, Tamil Dubbed, Popular & Tamil Anime/Cartoons).",
    logo: "https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/assets/logo.png",
    resources: ["catalog"],
    types: ["movie", "series"],
    idPrefixes: ["tt"],
    catalogs,
  };
}

async function main() {
  const t0 = Date.now();
  const { catalogs, sources } = await buildAllCuratedCatalogs();

  const healthCatalogs = {};
  for (const def of CURATED_CATALOG_DEFS) {
    const fresh = Array.isArray(catalogs[def.id]) ? catalogs[def.id] : [];
    const items = fresh.length > 0 ? fresh : readExistingCatalog(def.type, def.id);
    const count = writePaginatedCatalog(def.type, def.id, items);
    healthCatalogs[def.id] = {
      type: def.type,
      name: def.name,
      count,
      usedFallback: fresh.length === 0,
    };
    console.log(`[OK] ${def.type.padEnd(6)} ${def.id.padEnd(23)} ${String(count).padStart(3)} items — ${def.name}`);
  }

  // Delete all old per-provider catalog JSONs
  pruneStaleCatalogFiles();

  // Write addon/manifest.json and addon/health.json
  const manifest = buildManifest();
  const health = {
    updatedAt: new Date().toISOString(),
    catalogs: healthCatalogs,
    sources,
  };
  writeJsonIfChanged(path.join(ADDON_DIR, "manifest.json"), manifest);
  writeJsonIfChanged(path.join(ADDON_DIR, "health.json"), health);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[DONE] Wrote addon/manifest.json (${manifest.catalogs.length} catalogs) & addon/health.json in ${elapsed}s`);

  // Refresh pre-built sitemap indexes for instant <1ms provider lookups
  try {
    const { buildAllIndexes } = require("./build-indexes");
    await buildAllIndexes();
  } catch (err) {
    console.warn("[INDEX] refresh warning:", err && err.message ? err.message : err);
  }
}

main().catch((err) => {
  console.error("sync-catalogs fatal error:", err);
  process.exit(1);
});
