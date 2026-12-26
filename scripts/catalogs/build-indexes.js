#!/usr/bin/env node

/**
 * Pre-builds compact sitemap/listing JSON indexes for providers with open sitemaps:
 *   - moviesda   (sitemap.xml + latest year pages + A-Z pages)
 *   - tamilyogi  (sitemap_index.xml -> post-sitemap*.xml)
 *   - tamilcrow  (sitemap_index.xml -> post-sitemap*.xml, movies only)
 *   - animesalt  (sitemap_index.xml -> movies-sitemap*.xml + series-sitemap*.xml)
 *   - animeworld (sitemap_index.xml -> movies-sitemap*.xml + series-sitemap*.xml)
 *   - animesky   (sitemap_index.xml -> movies-sitemap*.xml + series-sitemap*.xml)
 *
 * Saved to addon/indexes/<provider>.json as compact tuples:
 *   [cleanTitle, url, yearOrNull, type]  (type = "movie" | "tv")
 *
 * Loaded into memory at startup by stremio-server.js so lookups take <1 ms with
 * zero ?s= search HTTP requests. Refreshed automatically every 6h by sync-catalogs.
 */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const INDEX_DIR = path.join(ROOT, "addon", "indexes");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function fetchText(url, ms = 12000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/xml,text/xml,text/html,*/*;q=0.8" },
      signal: c.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

function extractLocs(xml) {
  const out = [];
  const re = /<loc>(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const i = idx++;
        out[i] = await fn(items[i], i).catch(() => null);
      }
    })
  );
  return out;
}

const SLUG_NOISE = /\b(watch|hd|hq|cam|camrip|hdrip|hdtc|predvd|dvdrip|dvdscr|webrip|web|dl|tc|ts|4k|2160p|1080p|720p|480p|360p|tamil|telugu|malayalam|hindi|kannada|english|dubbed|full|movie|movies|online|uncut|original|download|free|moviesda|tamilyogi|tamilcrow|ajith|kumar|vijay|surya|rajini|kamal)\b/gi;

function parseSlug(url) {
  const slug = String(url || "")
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/^(?:movies|series|anime)\//i, "")
    .replace(/\/+$/, "");
  const ym = slug.match(/(?:^|-)((?:19|20)\d{2})(?:-|$)/);
  const year = ym ? Number(ym[1]) : null;
  const raw = slug
    .replace(/-tamil-web-series.*$/i, "")
    .replace(/-tamil-movie.*$/i, "")
    .replace(/-web-series.*$/i, "")
    .replace(/-movie.*$/i, "")
    .replace(/-/g, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(SLUG_NOISE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { slug, title: raw, year };
}

function parseAnimeSlug(url) {
  const slug = String(url || "")
    .replace(/^https?:\/\/[^/]+\/(?:movies|series)\//i, "")
    .replace(/\/+$/, "");
  const ym = slug.match(/(?:^|-)((?:19|20)\d{2})(?:-|$)/);
  const year = ym ? Number(ym[1]) : null;
  const title = slug.replace(/-/g, " ").replace(/\s+/g, " ").trim();
  return { slug, title, year };
}

function writeIndex(id, items) {
  fs.mkdirSync(INDEX_DIR, { recursive: true });
  const filePath = path.join(INDEX_DIR, `${id}.json`);
  const payload = JSON.stringify({
    updatedAt: new Date().toISOString(),
    count: items.length,
    items,
  });
  fs.writeFileSync(filePath, payload, "utf8");
  const kb = (Buffer.byteLength(payload) / 1024).toFixed(1);
  console.log(`[INDEX] ${id.padEnd(12)} ${String(items.length).padStart(5)} items (${kb} KB)`);
}

// ── 1. Moviesda ──────────────────────────────────────────────────────────────

async function buildMoviesdaIndex() {
  const base = "https://moviesda38.com";
  const seen = new Set();
  const items = [];
  const addUrl = (url, label) => {
    if (!url || seen.has(url) || !/-tamil-movie\/?$/i.test(url)) return;
    if (/latest-updates|tamil-movies\//i.test(url)) return;
    seen.add(url);
    const p = parseSlug(url);
    const title = label
      ? label.replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
      : p.title;
    if (!title || title.length < 2) return;
    items.push([title, url, p.year, "movie"]);
  };

  // Source 1: sitemap.xml
  try {
    const xml = await fetchText(`${base}/sitemap.xml`, 15000);
    for (const loc of extractLocs(xml)) addUrl(loc);
  } catch (_) {}

  // Source 2: latest year pages + A-Z first pages
  const year = new Date().getFullYear();
  const listUrls = [
    `${base}/tamil-${year}-movies/`,
    `${base}/tamil-${year}-movies/?page=2`,
    `${base}/tamil-${year}-movies/?page=3`,
    `${base}/tamil-${year - 1}-movies/`,
    `${base}/tamil-${year - 1}-movies/?page=2`,
    ..."abcdefghijklmnopqrstuvwxyz".split("").map((ch) => `${base}/tamil-movies/${ch}/`),
  ];

  await mapLimit(listUrls, 6, async (u) => {
    const html = await fetchText(u, 10000);
    const re = /<a[^>]+href="([^"#]+-tamil-movie\/)"[^>]*>([\s\S]{0,120}?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
      const full = m[1].startsWith("http") ? m[1] : `${base}${m[1].startsWith("/") ? "" : "/"}${m[1]}`;
      const lbl = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      addUrl(full, lbl);
    }
  });

  if (items.length > 50) writeIndex("moviesda", items);
}

// ── 2. TamilYogi ─────────────────────────────────────────────────────────────

async function buildTamilYogiIndex() {
  const idxXml = await fetchText("https://1tamilyogi.ro/sitemap_index.xml");
  const subMaps = extractLocs(idxXml).filter((u) => /post-sitemap/i.test(u));
  const seen = new Set();
  const items = [];

  await mapLimit(subMaps, 4, async (smUrl) => {
    const xml = await fetchText(smUrl, 15000);
    for (const loc of extractLocs(xml)) {
      if (seen.has(loc) || /\/(category|tag|page)\//i.test(loc)) continue;
      seen.add(loc);
      const isEp = /season-?\d+-epi/i.test(loc);
      if (isEp) continue; // Keep movies index fast & clean; TV episodes fall back to live search
      const p = parseSlug(loc);
      if (!p.title || p.title.length < 2) continue;
      items.push([p.title, loc, p.year, "movie"]);
    }
  });

  if (items.length > 50) writeIndex("tamilyogi", items);
}

// ── 3. TamilCrow ─────────────────────────────────────────────────────────────

async function buildTamilCrowIndex() {
  const idxXml = await fetchText("https://www.tamilcrow1.com/sitemap_index.xml");
  const subMaps = extractLocs(idxXml).filter((u) => /post-sitemap/i.test(u));
  const seen = new Set();
  const items = [];

  await mapLimit(subMaps, 6, async (smUrl) => {
    const xml = await fetchText(smUrl, 15000);
    for (const loc of extractLocs(xml)) {
      if (seen.has(loc)) continue;
      if (!/watch-|movie/i.test(loc)) continue;
      if (/episode|season|day-\d+|live-stream|vijay-tv|serial|bigg-boss|promo|teaser|trailer|web-series/i.test(loc)) continue;
      seen.add(loc);
      const p = parseSlug(loc);
      if (!p.title || p.title.length < 2) continue;
      items.push([p.title, loc, p.year, "movie"]);
    }
  });

  if (items.length > 50) writeIndex("tamilcrow", items);
}

// ── 4. AnimeSalt & 5. AnimeWorld ─────────────────────────────────────────────

async function buildAnimeSiteIndex(id, baseUrl) {
  const idxXml = await fetchText(`${baseUrl}/sitemap_index.xml`);
  const subMaps = extractLocs(idxXml).filter((u) => /(?:movies|series)-sitemap/i.test(u));
  const seen = new Set();
  const items = [];

  await mapLimit(subMaps, 4, async (smUrl) => {
    const type = /movies-sitemap/i.test(smUrl) ? "movie" : "tv";
    const xml = await fetchText(smUrl, 15000);
    for (const loc of extractLocs(xml)) {
      if (seen.has(loc) || loc.replace(/\/+$/, "") === baseUrl) continue;
      if (!/\/(?:movies|series)\/[^/]+/i.test(loc)) continue;
      seen.add(loc);
      const p = parseAnimeSlug(loc);
      if (!p.title || p.title.length < 2) continue;
      items.push([p.title, loc, p.year, type]);
    }
  });

  if (items.length > 20) writeIndex(id, items);
}

async function buildAllIndexes() {
  const t0 = Date.now();
  await Promise.allSettled([
    buildMoviesdaIndex(),
    buildTamilYogiIndex(),
    buildTamilCrowIndex(),
    buildAnimeSiteIndex("animesalt", "https://animesalt.cx"),
    buildAnimeSiteIndex("animeworld", "https://watchanimeworld.one"),
    buildAnimeSiteIndex("animesky", "https://animesky.app"),
  ]);
  console.log(`[INDEX] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

if (require.main === module) {
  buildAllIndexes().catch((err) => {
    console.error("[INDEX] Fatal:", err);
    process.exit(1);
  });
}

module.exports = { buildAllIndexes };
