/**
 * Shared TMDB & HTTP helpers for catalog syncing.
 * Resolves scraped titles or TMDB IDs into standardized Stremio/Nuvio MetaPreview objects.
 */

"use strict";

const TMDB_KEY = process.env.TMDB_API_KEY || "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const TMDB_IMG_POSTER = "https://image.tmdb.org/t/p/w500";
const TMDB_IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HTML_HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const GENRE_MAP = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
  27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Science Fiction",
  10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western",
  10759: "Action & Adventure", 10762: "Kids", 10763: "News", 10764: "Reality",
  10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics",
};

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;/g, "-")
    .replace(/&#8217;|&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .trim();
}

function normalizeImageUrl(u) {
  if (!u) return "";
  const s = String(u).trim();
  if (!s || s.startsWith("data:")) return "";
  if (s.startsWith("//")) return "https:" + s;
  return s;
}

function normalizeTitle(s) {
  return decodeEntities(s)
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strip common Indian streaming site decorations from scraped titles:
 * e.g. "Watch Coolie (2025) Tamil Movie Online HD" -> { title: "Coolie", year: 2025 }
 */
function parseScrapedTitle(raw) {
  let s = decodeEntities(raw);
  // Extract 4-digit year if present
  const yearMatch = s.match(/\b((?:19|20)\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;

  s = s
    .replace(/^watch\s+/i, "")
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\bseason\s*\d+\b.*$/i, " ")
    .replace(/\bs\d+\s*e\d+\b.*$/i, " ")
    .replace(/\(\s*epi(?:sode)?\s*\d+[^)]*\)/gi, " ")
    .replace(/\bepi(?:sode)?\s*\d+.*$/i, " ")
    .replace(/\b(?:tamil|telugu|hindi|malayalam|kannada|english|japanese|multi\s*audio|dual\s*audio)\b.*$/i, " ")
    .replace(/\b(?:full\s*movie|movie\s*online|online\s*free|web\s*series|hdrip|web-?dl|bluray|dvdrip|pre-?dvd|hdts|camrip|4k|1080p|720p|480p|hd)\b/gi, " ")
    .replace(/[\[\(][^\]\)]*(?:dub|sub|hd|tamil|hindi|telugu|season|ep)[^\]\)]*[\]\)]/gi, " ")
    .replace(/\s*[:|\-–—]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  return { title: s || decodeEntities(raw).trim(), year };
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: { ...HTML_HEADERS, ...(opts.headers || {}) },
    body: opts.body,
    signal: AbortSignal.timeout(opts.timeoutMs || 15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.text();
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: { "User-Agent": UA, Accept: "application/json", ...(opts.headers || {}) },
    body: opts.body,
    signal: AbortSignal.timeout(opts.timeoutMs || 15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.json();
}

// Global TMDB concurrency limiter (prevents 429 rate-limits during parallel catalog syncs)
const MAX_TMDB_CONCURRENCY = 12;
let tmdbInFlight = 0;
const tmdbWaitQueue = [];

function acquireTmdbSlot() {
  if (tmdbInFlight < MAX_TMDB_CONCURRENCY) {
    tmdbInFlight++;
    return Promise.resolve();
  }
  return new Promise((resolve) => tmdbWaitQueue.push(resolve));
}

function releaseTmdbSlot() {
  if (tmdbWaitQueue.length) {
    const next = tmdbWaitQueue.shift();
    next();
  } else {
    tmdbInFlight = Math.max(0, tmdbInFlight - 1);
  }
}

async function tmdbGet(pathAndQuery) {
  await acquireTmdbSlot();
  try {
    const sep = pathAndQuery.includes("?") ? "&" : "?";
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const base of TMDB_HOSTS) {
        try {
          const res = await fetch(`${base}${pathAndQuery}${sep}api_key=${TMDB_KEY}`, {
            headers: { "User-Agent": UA, Accept: "application/json" },
            signal: AbortSignal.timeout(10000),
          });
          if (res.ok) return await res.json();
          if (res.status === 429) {
            const ra = Number(res.headers.get("retry-after")) || (attempt + 1);
            await new Promise((r) => setTimeout(r, Math.min(ra, 3) * 1000));
            continue;
          }
          if (res.status === 404) return null;
        } catch (_) {}
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    return null;
  } finally {
    releaseTmdbSlot();
  }
}

// In-memory caches for a single sync run
const tmdbDetailsCache = new Map();
const tmdbSearchCache = new Map();

/**
 * Fetch TMDB details + external_ids for a known TMDB ID.
 * mediaType is "movie" or "tv".
 */
async function getTmdbById(tmdbId, mediaType) {
  const ep = mediaType === "series" || mediaType === "tv" ? "tv" : "movie";
  const key = `${ep}:${tmdbId}`;
  if (tmdbDetailsCache.has(key)) return tmdbDetailsCache.get(key);

  const data = await tmdbGet(`/${ep}/${tmdbId}?append_to_response=external_ids`);
  if (data) tmdbDetailsCache.set(key, data);
  return data || null;
}

/**
 * Search TMDB by title + optional year, return best matching full details (+ external_ids).
 */
async function searchTmdb(title, mediaType, year) {
  const ep = mediaType === "series" || mediaType === "tv" ? "tv" : "movie";
  const clean = normalizeTitle(title);
  if (!clean) return null;
  const key = `${ep}:${clean}:${year || ""}`;
  if (tmdbSearchCache.has(key)) return tmdbSearchCache.get(key);

  const q = encodeURIComponent(title.trim());
  const yearParam = year ? (ep === "movie" ? `&year=${year}` : `&first_air_date_year=${year}`) : "";
  let res = await tmdbGet(`/search/${ep}?query=${q}${yearParam}`);
  let results = (res && Array.isArray(res.results)) ? res.results : [];

  // Retry without year filter if year-filtered search returned nothing
  if (!results.length && year) {
    res = await tmdbGet(`/search/${ep}?query=${q}`);
    results = (res && Array.isArray(res.results)) ? res.results : [];
  }

  if (!results.length) {
    tmdbSearchCache.set(key, null);
    return null;
  }

  // Score candidates by title similarity + year proximity + poster presence
  const targetWords = new Set(clean.split(" ").filter(Boolean));
  let best = results[0];
  let bestScore = -1;

  for (const r of results.slice(0, 8)) {
    const rTitle = normalizeTitle(r.title || r.name || "");
    const rOrig = normalizeTitle(r.original_title || r.original_name || "");
    let score = 0;

    if (rTitle === clean || rOrig === clean) score += 100;
    else if (rTitle.includes(clean) || clean.includes(rTitle)) score += 60;
    else {
      const words = new Set(rTitle.split(" ").filter(Boolean));
      let overlap = 0;
      for (const w of targetWords) if (words.has(w)) overlap++;
      score += (overlap * 50) / Math.max(targetWords.size, words.size, 1);
    }

    const rYear = Number(String(r.release_date || r.first_air_date || "").slice(0, 4)) || 0;
    if (year && rYear) {
      const diff = Math.abs(year - rYear);
      if (diff === 0) score += 30;
      else if (diff === 1) score += 15;
      else if (diff > 4) score -= 20;
    }

    if (r.poster_path) score += 5;
    if (r.original_language === "ta") score += 4;

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  if (bestScore < 25) {
    tmdbSearchCache.set(key, null);
    return null;
  }

  const details = await getTmdbById(best.id, ep);
  const finalObj = details || best;
  tmdbSearchCache.set(key, finalObj);
  return finalObj;
}

function isImdbId(id) {
  return /^tt\d+$/.test(String(id || ""));
}

/**
 * Convert a TMDB details object into a clean Stremio/Nuvio MetaPreview object.
 */
function tmdbToMeta(d, stremioType, fallback = {}, opts = {}) {
  if (!d || !d.id) return null;
  const imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null;
  const hasImdb = Boolean(imdbId && /^tt\d+$/.test(imdbId));
  if (opts && opts.requireImdb && !hasImdb) return null;
  const id = hasImdb ? imdbId : `tmdb:${d.id}`;
  const name = d.title || d.name || fallback.name || "";
  if (!name) return null;

  const poster = d.poster_path
    ? `${TMDB_IMG_POSTER}${d.poster_path}`
    : normalizeImageUrl(fallback.poster);
  const background = d.backdrop_path
    ? `${TMDB_IMG_BACKDROP}${d.backdrop_path}`
    : normalizeImageUrl(fallback.background);
  const releaseInfo = String(d.release_date || d.first_air_date || fallback.releaseInfo || "").slice(0, 4);
  const genres = Array.isArray(d.genres) && d.genres.length
    ? d.genres.map((g) => g.name).filter(Boolean)
    : Array.isArray(d.genre_ids)
      ? d.genre_ids.map((gid) => GENRE_MAP[gid]).filter(Boolean)
      : (fallback.genres || []);

  const meta = {
    id,
    type: stremioType,
    name,
  };
  if (poster) meta.poster = poster;
  if (background) meta.background = background;
  if (releaseInfo) meta.releaseInfo = releaseInfo;
  if (d.vote_average && Number(d.vote_average) > 0) {
    meta.imdbRating = Number(d.vote_average).toFixed(1);
  }
  if (genres.length) meta.genres = genres;
  if (d.overview || fallback.description) {
    meta.description = (d.overview || fallback.description || "").trim();
  }
  if (d.original_language) {
    metaOriginalLang.set(id, String(d.original_language).toLowerCase());
  }
  return meta;
}

/**
 * Run async mapper with bounded concurrency.
 */
async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      try {
        results[cur] = await fn(items[cur], cur);
      } catch (_) {
        results[cur] = null;
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

const metaOriginalLang = new Map();

function getMetaOriginalLanguage(id) {
  return metaOriginalLang.get(id) || "";
}

/**
 * Deduplicate MetaPreview items by ID and normalized title+year while preserving order.
 */
function dedupeMetas(metas) {
  const seenIds = new Set();
  const seenKeys = new Set();
  const out = [];
  for (const m of metas) {
    if (!m || !m.id || !m.name) continue;
    if (seenIds.has(m.id)) continue;
    const key = `${m.type}:${normalizeTitle(m.name)}:${m.releaseInfo || ""}`;
    if (seenKeys.has(key)) continue;
    seenIds.add(m.id);
    seenKeys.add(key);
    out.push(m);
  }
  return out;
}

module.exports = {
  UA,
  HTML_HEADERS,
  decodeEntities,
  normalizeImageUrl,
  normalizeTitle,
  parseScrapedTitle,
  fetchText,
  fetchJson,
  tmdbGet,
  getTmdbById,
  searchTmdb,
  tmdbToMeta,
  isImdbId,
  getMetaOriginalLanguage,
  mapPool,
  dedupeMetas,
};
