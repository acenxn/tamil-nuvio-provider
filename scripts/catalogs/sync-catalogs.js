/**
 * Syncs Stremio/Nuvio-compatible static catalog JSON files for all 9 providers.
 *
 * Usage:
 *   node scripts/catalogs/sync-catalogs.js                  # sync all providers
 *   node scripts/catalogs/sync-catalogs.js --provider tamilgun
 *
 * Output layout (installable directly in Nuvio via Addons -> Add Addon):
 *   addon/manifest.json
 *   addon/health.json
 *   addon/catalog/movie/<catalogId>.json
 *   addon/catalog/movie/<catalogId>/skip=100.json  (when > 100 items)
 *   addon/catalog/series/<catalogId>.json
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { PROVIDER_CATALOGS } = require("./providers");
const { dedupeMetas } = require("./tmdb");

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
 * preserve last-known-good data when a source is temporarily unreachable.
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
  const clean = dedupeMetas(metas || []);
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
 * Interleave multiple catalog arrays round-robin so combined "All Providers" rows
 * surface fresh titles from every provider rather than all of one source first.
 */
function interleaveMetas(lists) {
  const out = [];
  const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const l of lists) {
      if (i < l.length) out.push(l[i]);
    }
  }
  return dedupeMetas(out);
}

function buildManifest() {
  const rootManifest = readJsonIfExists(path.join(ROOT, "manifest.json"), { version: "1.0.0" });
  const catalogs = [
    {
      type: "movie",
      id: "tamil-all-movies",
      name: "Tamil Nuvio - Latest Movies",
      extra: [{ name: "skip", isRequired: false }],
    },
    {
      type: "series",
      id: "tamil-all-series",
      name: "Tamil Nuvio - Latest Series",
      extra: [{ name: "skip", isRequired: false }],
    },
  ];

  for (const p of PROVIDER_CATALOGS) {
    if (p.types.includes("movie")) {
      catalogs.push({
        type: "movie",
        id: `${p.id}-movies`,
        name: `${p.name} - Movies`,
        extra: [{ name: "skip", isRequired: false }],
      });
    }
    if (p.types.includes("series")) {
      catalogs.push({
        type: "series",
        id: `${p.id}-series`,
        name: `${p.name} - Series`,
        extra: [{ name: "skip", isRequired: false }],
      });
    }
  }

  return {
    id: "org.acenxn.tamilnuvio.catalog",
    version: rootManifest.version || "1.0.0",
    name: "Tamil Nuvio Catalogs",
    description: "Movies & Series catalogs for all Tamil Nuvio providers (AnimeSalt, AnimeWorld, PirateXPlay, Ls2allAnimes, ThengaMoodi, TamilGun, TamilYogi, MovieRulz, Einthusan).",
    logo: "https://www.google.com/s2/favicons?domain=1tamilyogi.ro&sz=128",
    resources: ["catalog"],
    types: ["movie", "series"],
    idPrefixes: ["tt", "tmdb:"],
    catalogs,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const provIdx = args.indexOf("--provider");
  const onlyProvider = provIdx >= 0 ? args[provIdx + 1] : null;

  const prevHealth = readJsonIfExists(path.join(ADDON_DIR, "health.json"), { providers: {} });
  const health = {
    updatedAt: new Date().toISOString(),
    providers: { ...(prevHealth.providers || {}) },
  };

  const targets = onlyProvider
    ? PROVIDER_CATALOGS.filter((p) => p.id === onlyProvider)
    : PROVIDER_CATALOGS;

  if (onlyProvider && !targets.length) {
    console.error(`Unknown provider: ${onlyProvider}`);
    console.error(`Available: ${PROVIDER_CATALOGS.map((p) => p.id).join(", ")}`);
    process.exit(1);
  }

  // Run providers concurrently (each provider already limits its own TMDB concurrency)
  await Promise.all(targets.map(async (p) => {
    const t0 = Date.now();
    try {
      const result = await p.scrape();
      const counts = {};
      let total = 0;

      for (const type of p.types) {
        const catalogId = `${p.id}-${type === "movie" ? "movies" : "series"}`;
        const fresh = Array.isArray(result[type]) ? result[type] : [];
        if (fresh.length > 0) {
          counts[type] = writePaginatedCatalog(type, catalogId, fresh);
        } else {
          // Keep existing data if scrape returned empty
          const existing = readExistingCatalog(type, catalogId);
          counts[type] = writePaginatedCatalog(type, catalogId, existing);
        }
        total += counts[type];
      }

      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      const reachable = total > 0;
      health.providers[p.id] = {
        name: p.name,
        reachable,
        counts,
        lastSuccess: reachable ? new Date().toISOString() : (health.providers[p.id]?.lastSuccess || null),
        error: reachable ? null : "no items returned",
      };
      console.log(`[OK] ${p.id.padEnd(13)} ${JSON.stringify(counts)} (${elapsed}s)`);
    } catch (err) {
      const counts = {};
      for (const type of p.types) {
        const catalogId = `${p.id}-${type === "movie" ? "movies" : "series"}`;
        const existing = readExistingCatalog(type, catalogId);
        counts[type] = writePaginatedCatalog(type, catalogId, existing);
      }
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      health.providers[p.id] = {
        name: p.name,
        reachable: false,
        counts,
        lastSuccess: health.providers[p.id]?.lastSuccess || null,
        error: err && err.message ? err.message : String(err),
      };
      console.warn(`[WARN] ${p.id.padEnd(11)} failed (${elapsed}s): ${err.message} (kept ${JSON.stringify(counts)} cached)`);
    }
  }));

  // Build combined "All Providers" catalogs from every provider's latest saved catalogs
  const allMovieLists = [];
  const allSeriesLists = [];
  for (const p of PROVIDER_CATALOGS) {
    if (p.types.includes("movie")) {
      const list = readExistingCatalog("movie", `${p.id}-movies`);
      if (list.length) allMovieLists.push(list);
    }
    if (p.types.includes("series")) {
      const list = readExistingCatalog("series", `${p.id}-series`);
      if (list.length) allSeriesLists.push(list);
    }
  }

  const combinedMovies = interleaveMetas(allMovieLists);
  const combinedSeries = interleaveMetas(allSeriesLists);
  const combinedMovieCount = writePaginatedCatalog("movie", "tamil-all-movies", combinedMovies);
  const combinedSeriesCount = writePaginatedCatalog("series", "tamil-all-series", combinedSeries);
  console.log(`[ALL] tamil-all-movies: ${combinedMovieCount} | tamil-all-series: ${combinedSeriesCount}`);

  // Write addon/manifest.json and addon/health.json
  const manifest = buildManifest();
  writeJsonIfChanged(path.join(ADDON_DIR, "manifest.json"), manifest);
  writeJsonIfChanged(path.join(ADDON_DIR, "health.json"), health);
  console.log(`[DONE] Wrote addon/manifest.json (${manifest.catalogs.length} catalogs) and addon/health.json`);
}

main().catch((err) => {
  console.error("sync-catalogs fatal error:", err);
  process.exit(1);
});
