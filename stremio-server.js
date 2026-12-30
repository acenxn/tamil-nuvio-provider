#!/usr/bin/env node

/**
 * Stremio / Nuvio HTTP Addon Server for tamil-nuvio-provider.
 *
 * Wraps the existing providers/*.js scrapers + addon/ catalogs into a fast,
 * parallel, cached Stremio-protocol HTTP addon ready for Render Free Tier
 * (or any Node.js host).
 *
 * Environment variables (all optional):
 *   PORT                Server port (default: 7000; Render sets this automatically)
 *   PROVIDER_TIMEOUT_MS Per-provider timeout in ms (default: 15000, minimum: 15000)
 *   STREAM_CACHE_TTL_MS In-memory stream cache TTL in ms (default: 900000 = 15 min)
 *   DISABLED_PROVIDERS  Comma-separated provider IDs to skip (e.g. "animesalt,animeworld")
 */

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const hlsProxy = require("./lib/hls-proxy");
const configPage = require("./lib/config-page");
const streamFormatter = require("./lib/stream-formatter");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 7000;
const RAW_PROVIDER_TIMEOUT_MS = Number(process.env.PROVIDER_TIMEOUT_MS) || 15000;
const PROVIDER_TIMEOUT_MS = Math.max(RAW_PROVIDER_TIMEOUT_MS, 15000);
const STREAM_CACHE_TTL_MS = Number(process.env.STREAM_CACHE_TTL_MS) || 15 * 60 * 1000;
const TMDB_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const DISABLED = new Set(
  String(process.env.DISABLED_PROVIDERS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// ── Load manifests & provider modules ────────────────────────────────────────

const rootManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const staticAddonManifest = fs.existsSync(path.join(ROOT, "addon", "manifest.json"))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, "addon", "manifest.json"), "utf8"))
  : { catalogs: [] };

// ── Load pre-built sitemap indexes (0 ms startup lookup for Moviesda/TamilYogi/TamilCrow/AnimeSalt/AnimeWorld) ──

const prebuiltIndexes = {};
const indexDir = path.join(ROOT, "addon", "indexes");
if (fs.existsSync(indexDir)) {
  for (const file of fs.readdirSync(indexDir)) {
    if (!file.endsWith(".json")) continue;
    const id = file.replace(/\.json$/i, "").toLowerCase();
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(indexDir, file), "utf8"));
      if (parsed && Array.isArray(parsed.items)) {
        prebuiltIndexes[id] = parsed.items;
      }
    } catch (_) {}
  }
}
globalThis.__TAMIL_NUVIO_INDEXES__ = prebuiltIndexes;

// ── Shared deduplicated fetch cache for TMDB & domains.json ──────────────────
// Eliminates 20x duplicate TLS handshakes & requests at t=0ms on cold loads.

const SHARED_FETCH_TTL_MS = 10 * 60 * 1000;
const sharedFetchCache = new Map();
const sharedFetchInFlight = new Map();
const origGlobalFetch = typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null;

function sharedFetchKey(urlStr, opts) {
  const method = String((opts && opts.method) || "GET").toUpperCase();
  if (method !== "GET") return "";
  const hdrs = opts && opts.headers;
  if (hdrs) {
    if (typeof hdrs.get === "function") {
      if (hdrs.get("range")) return "";
    } else if (typeof hdrs === "object") {
      for (const k of Object.keys(hdrs)) {
        if (k.toLowerCase() === "range") return "";
      }
    }
  }
  const tmdbM = urlStr.match(/^https:\/\/api\.(?:tmdb\.org|themoviedb\.org)(\/3\/.+)$/i);
  if (tmdbM) return "tmdb:" + tmdbM[1];
  if (urlStr === "https://cdn.jsdelivr.net/gh/phisher98/TVVVV@main/domains.json") return "domains:tvvvv";
  return "";
}

function makeReplayResponse(snap) {
  return {
    ok: snap.ok,
    status: snap.status,
    statusText: snap.statusText,
    url: snap.url,
    headers: { get: (name) => snap.headers[String(name || "").toLowerCase()] || null },
    text: () => Promise.resolve(snap.text),
    json: () => {
      try {
        return Promise.resolve(JSON.parse(snap.text));
      } catch (e) {
        return Promise.reject(e);
      }
    },
    arrayBuffer: () => Promise.resolve(snap.buf.buffer.slice(snap.buf.byteOffset, snap.buf.byteOffset + snap.buf.byteLength)),
  };
}

if (origGlobalFetch) {
  globalThis.fetch = function cachedSharedFetch(input, init) {
    const urlStr = typeof input === "string" ? input : (input && input.url) || "";
    const key = urlStr ? sharedFetchKey(urlStr, init) : "";
    if (!key) return origGlobalFetch(input, init);

    const hit = sharedFetchCache.get(key);
    if (hit) {
      if (Date.now() <= hit.expiresAt) {
        return Promise.resolve(makeReplayResponse(hit.snap));
      }
      sharedFetchCache.delete(key);
    }

    let pending = sharedFetchInFlight.get(key);
    if (!pending) {
      pending = origGlobalFetch(input, init)
        .then(async (res) => {
          const ab = await res.arrayBuffer();
          const buf = Buffer.from(ab);
          const headers = {};
          res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
          const snap = {
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
            url: res.url || urlStr,
            headers,
            buf,
            text: buf.toString("utf8"),
          };
          if (res.status === 200) {
            if (sharedFetchCache.has(key)) sharedFetchCache.delete(key);
            sharedFetchCache.set(key, { snap, expiresAt: Date.now() + SHARED_FETCH_TTL_MS });
            while (sharedFetchCache.size > 1000) {
              sharedFetchCache.delete(sharedFetchCache.keys().next().value);
            }
          }
          return snap;
        })
        .finally(() => {
          sharedFetchInFlight.delete(key);
        });
      sharedFetchInFlight.set(key, pending);
    }

    return pending.then((snap) => makeReplayResponse(snap));
  };
}

const providers = [];
for (const entry of rootManifest.scrapers || []) {
  if (!entry.enabled || DISABLED.has(entry.id.toLowerCase())) continue;
  const modPath = path.join(ROOT, entry.filename);
  if (!fs.existsSync(modPath)) continue;
  try {
    const mod = require(modPath);
    if (typeof mod.getStreams === "function") {
      providers.push({
        id: entry.id,
        name: entry.name,
        supportedTypes: entry.supportedTypes || ["movie", "tv"],
        getStreams: mod.getStreams,
      });
    }
  } catch (err) {
    console.error(`[init] Failed to load provider ${entry.id}:`, err.message);
  }
}

const ADDON_GROUPS = {
  movies: {
    name: "Tamil Nuvio · Movies",
    description: "Tamil, Indian & multi-audio movie/series streams with 4 curated catalogs.",
    providerIds: [
      "india4movies", "movieshunt", "mallumv", "moviesda", "tamilgun", "movierulz", "tamilyogi", "tamilcrow", "tamilbulb", "einthusan",
      "4khdhub", "hdhub4u", "moviesdrive", "myflixbd", "desiremovies", "ssrmovies", "bollymod", "fourmovie", "movies4u",
    ],
    catalogIds: [
      "latest-tamil-releases",
      "popular-tamil-movies",
      "popular-tamil-series",
      "tamil-dubbed",
    ],
    types: ["movie", "series"],
    timeoutMs: 15000,
  },
  anime: {
    name: "Tamil Nuvio · Anime & Cartoons",
    description: "Multi-audio Tamil & Indian anime/cartoon streams with 4 curated catalogs.",
    providerIds: ["animesalt", "animeworld", "animesky", "piratexplay", "ls2allanimes", "thengamoodi", "animedubhindi"],
    catalogIds: [
      "popular-anime",
      "popular-cartoons",
      "tamil-anime",
      "tamil-cartoons",
    ],
    types: ["movie", "series"],
    timeoutMs: 15000,
  },
};

const ADDON_LOGO = "https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/assets/logo.png";
const LOGO_BUFFER = fs.existsSync(path.join(ROOT, "assets", "logo.png"))
  ? fs.readFileSync(path.join(ROOT, "assets", "logo.png"))
  : null;

function buildScopedManifest(scope) {
  const allCatalogs = staticAddonManifest.catalogs || [];
  const behaviorHints = {
    configurable: true,
    configurationRequired: false,
  };

  if (!scope) {
    return {
      id: "org.acenxn.tamilnuvio.addon",
      version: rootManifest.version || "1.0.0",
      name: "Tamil Nuvio Addon",
      description: `Tamil, Indian & anime streams from ${providers.length} sources with ${allCatalogs.length} curated catalogs.`,
      logo: ADDON_LOGO,
      resources: allCatalogs.length ? ["catalog", "stream"] : ["stream"],
      types: ["movie", "series"],
      idPrefixes: ["tt", "tmdb:"],
      catalogs: allCatalogs,
      behaviorHints,
    };
  }

  if (scope.kind === "catalogs") {
    return {
      id: scope.manifestId,
      version: rootManifest.version || "1.0.0",
      name: scope.name,
      description: scope.description,
      logo: scope.logo || ADDON_LOGO,
      resources: ["catalog"],
      types: ["movie", "series"],
      idPrefixes: ["tt"],
      catalogs: allCatalogs,
      behaviorHints,
    };
  }

  const allowedCats = Array.isArray(scope.catalogIds) ? new Set(scope.catalogIds) : null;
  const catalogs = allowedCats ? allCatalogs.filter((c) => allowedCats.has(c.id)) : [];
  const hasStreams = !Array.isArray(scope.providerIds) || scope.providerIds.length > 0;
  const resources = [];
  if (catalogs.length) resources.push("catalog");
  if (hasStreams) resources.push("stream");

  return {
    id: scope.manifestId,
    version: rootManifest.version || "1.0.0",
    name: scope.name,
    description: scope.description,
    logo: scope.logo || ADDON_LOGO,
    resources: resources.length ? resources : ["stream"],
    types: scope.types,
    idPrefixes: ["tt", "tmdb:"],
    catalogs,
    behaviorHints,
  };
}

const ADDON_MANIFEST = buildScopedManifest(null);

// ── Simple bounded TTL cache ─────────────────────────────────────────────────

function createCache(defaultTtlMs, maxEntries) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (Date.now() > hit.expiresAt) {
        map.delete(key);
        return undefined;
      }
      // Refresh LRU position
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key, value, ttlMs = defaultTtlMs) {
      if (map.has(key)) map.delete(key);
      map.set(key, { value, expiresAt: Date.now() + ttlMs });
      while (map.size > maxEntries) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
    },
    get size() {
      return map.size;
    },
  };
}

// Per-provider raw stream cache (shared across /, /group/*, and /p/* so late providers populate cache for everyone)
const providerStreamCache = createCache(STREAM_CACHE_TTL_MS, MAX_CACHE_ENTRIES * 4);
const tmdbCache = createCache(TMDB_CACHE_TTL_MS, 2000);
const providerInFlight = new Map();

// ── Helpers ──────────────────────────────────────────────────────────────────

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

const ANIME_PROVIDERS = new Set(["animesalt", "animeworld", "animesky", "piratexplay", "ls2allanimes", "thengamoodi", "animedubhindi"]);
const INDIAN_MOVIE_PROVIDERS = new Set(["tamilgun", "tamilcrow", "tamilbulb", "moviesda", "einthusan", "mallumv", "movierulz"]);
const PROVIDER_SPEED = {
  fourmovie: 6,
  india4movies: 5,
  movieshunt: 5,
  mallumv: 5,
  moviesda: 5,
  tamilgun: 5,
  hdhub4u: 5,
  "4khdhub": 5,
  myflixbd: 5,
  desiremovies: 5,
  ssrmovies: 5,
  movies4u: 5,
  moviesdrive: 4,
  bollymod: 4,
  animedubhindi: 4,
  tamilcrow: 4,
  tamilbulb: 4,
  movierulz: 4,
  piratexplay: 4,
  animesalt: 4,
  animesky: 4,
  tamilyogi: 3,
  thengamoodi: 3,
  animeworld: 2,
  ls2allanimes: 2,
  einthusan: 1,
};

function isAnimationFromTmdb(obj) {
  if (!obj) return null;
  const genreIds = Array.isArray(obj.genre_ids)
    ? obj.genre_ids
    : Array.isArray(obj.genres)
      ? obj.genres.map((g) => g && g.id)
      : null;
  const lang = obj.original_language || "";
  if (lang === "ja") return true;
  if (genreIds) return genreIds.includes(16);
  return null;
}

async function resolveTmdbMeta(rawId, mediaType) {
  let tmdbId = null;
  if (/^tmdb:\d+$/i.test(rawId)) tmdbId = rawId.split(":")[1];
  else if (/^\d+$/.test(rawId)) tmdbId = rawId;

  const cacheKey = `${mediaType}:${rawId}`;
  const cached = tmdbCache.get(cacheKey);
  if (cached !== undefined) return cached;

  if (!tmdbId && /^tt\d+$/i.test(rawId)) {
    for (const host of TMDB_HOSTS) {
      try {
        const res = await withTimeout(
          fetch(`${host}/find/${encodeURIComponent(rawId)}?api_key=${TMDB_KEY}&external_source=imdb_id`, {
            headers: { "User-Agent": UA },
          }),
          5000
        );
        if (!res.ok) continue;
        const data = await res.json();
        const list = mediaType === "tv"
          ? [...(data.tv_results || []), ...(data.movie_results || [])]
          : [...(data.movie_results || []), ...(data.tv_results || [])];
        const hit = list[0];
        if (hit && hit.id) {
          const meta = {
            id: String(hit.id),
            titles: [hit.title || hit.name, hit.original_title || hit.original_name].filter(Boolean),
            year: parseInt(((hit.release_date || hit.first_air_date || "").slice(0, 4)), 10) || null,
            lang: hit.original_language || "",
            isAnimation: isAnimationFromTmdb(hit),
          };
          tmdbCache.set(cacheKey, meta);
          return meta;
        }
        tmdbCache.set(cacheKey, null);
        return null;
      } catch (_) {}
    }
    return null;
  }

  if (!tmdbId) return null;

  // Fetch TMDB metadata for movies (to separate live-action movies from anime).
  if (mediaType !== "movie") {
    const meta = { id: tmdbId, titles: [], year: null, lang: "", isAnimation: null };
    tmdbCache.set(cacheKey, meta);
    return meta;
  }

  const ep = mediaType === "tv" ? "tv" : "movie";
  for (const host of TMDB_HOSTS) {
    try {
      const res = await withTimeout(
        fetch(`${host}/${ep}/${tmdbId}?api_key=${TMDB_KEY}`, { headers: { "User-Agent": UA } }),
        5000
      );
      if (!res.ok) continue;
      const d = await res.json();
      const meta = {
        id: tmdbId,
        titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
        year: parseInt(((d.release_date || d.first_air_date || "").slice(0, 4)), 10) || null,
        lang: d.original_language || "",
        isAnimation: isAnimationFromTmdb(d),
      };
      tmdbCache.set(cacheKey, meta);
      return meta;
    } catch (_) {}
  }
  return { id: tmdbId, titles: [], year: null, lang: "", isAnimation: null };
}

const QUALITY_RANK = { "2160p": 7, "4k": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, hd: 3.8, auto: 2.5 };

const extractQualityToken = streamFormatter.extractQualityToken;

function qualityScore(s, providerId) {
  const tok = extractQualityToken(s).toLowerCase();
  let score = QUALITY_RANK[tok] ?? 0;
  // Einthusan's upstream CDN (~2.7 Mbps MP4) buffers much slower than HLS hosts (TamilGun/MovieRulz/TamilYogi),
  // so rank fast 720p/1080p/HD HLS streams ahead of Einthusan while keeping Tamil audio first among Einthusan copies.
  if (providerId === "einthusan") {
    score -= 1.5;
    if (/\btamil\b/i.test(`${s.name || ""} ${s.quality || ""} ${s.description || ""}`)) score += 0.1;
  }
  return score;
}

function toStremioStream(raw, provider, baseUrl, ctx) {
  if (!raw || typeof raw.url !== "string" || !raw.url.trim()) return null;
  const providerName = provider.name;
  const { name, description, filename } = streamFormatter.formatStremioStream(raw, provider, ctx);

  const reqHeaders = raw.headers && Object.keys(raw.headers).length ? raw.headers : null;
  const isDataHls = Boolean(baseUrl && hlsProxy.isDataPlaylist(raw.url));
  const useProxy = Boolean(!isDataHls && baseUrl && hlsProxy.shouldProxyStream(provider.id, raw.url));
  const rawType = String(raw.type || "").toLowerCase();
  const proxyKind = rawType === "mp4" || rawType === "mkv" || (!/\.m3u8(?:$|[?#])/i.test(raw.url) && rawType !== "m3u8" && rawType !== "hls")
    ? "mp4"
    : "m3u8";
  const finalUrl = isDataHls
    ? hlsProxy.registerDataPlaylist(baseUrl, raw.url)
    : useProxy
      ? hlsProxy.buildProxyUrl(baseUrl, proxyKind, raw.url, reqHeaders || {})
      : raw.url;

  const stream = {
    name,
    description,
    url: finalUrl,
  };

  if (!useProxy && reqHeaders) {
    stream.behaviorHints = {
      notWebReady: true,
      proxyHeaders: { request: reqHeaders },
    };
  }

  if (filename) {
    stream.behaviorHints = Object.assign({}, stream.behaviorHints, { filename });
  }

  if (Array.isArray(raw.subtitles) && raw.subtitles.length) {
    stream.subtitles = raw.subtitles
      .filter((sub) => sub && sub.url)
      .map((sub, idx) => ({
        id: `${raw.provider || providerName}-${idx}`,
        url: sub.url,
        lang: sub.lang || "eng",
      }));
  }

  return {
    stream,
    score: qualityScore(raw, provider.id),
    speed: PROVIDER_SPEED[provider.id] || 2,
    url: raw.url,
  };
}

function selectProviders(mediaType, tmdbMeta, scope) {
  let active = providers.filter((p) => p.supportedTypes.includes(mediaType));
  if (scope && Array.isArray(scope.providerIds)) {
    const allowed = new Set(scope.providerIds);
    active = active.filter((p) => allowed.has(p.id));
    if (scope.kind !== "custom") return active;
  }
  if (mediaType === "movie" && tmdbMeta && active.length > 1) {
    const hasMovie = active.some((p) => !ANIME_PROVIDERS.has(p.id));
    const hasAnime = active.some((p) => ANIME_PROVIDERS.has(p.id));
    if (tmdbMeta.isAnimation === false && hasMovie) {
      // Live-action movie: skip anime-only sites so they don't stall the request or return false matches.
      active = active.filter((p) => !ANIME_PROVIDERS.has(p.id));
    } else if (tmdbMeta.isAnimation === true && tmdbMeta.lang === "ja" && hasAnime) {
      // Japanese anime movie: skip Indian-only live-action providers.
      active = active.filter((p) => !INDIAN_MOVIE_PROVIDERS.has(p.id));
    }
  }
  return active;
}

/**
 * Runs a single provider with deduplicated in-flight tracking and persistent per-provider caching.
 * Even if the caller hits its response deadline (timeoutMs), the underlying scrape continues in
 * the background and populates providerStreamCache so subsequent requests get 100% of streams instantly.
 */
function runProviderCached(provider, tmdbId, mediaType, season, episode) {
  const key = `${provider.id}:${mediaType}:${tmdbId}:${season || 0}:${episode || 0}`;
  const cached = providerStreamCache.get(key);
  if (cached !== undefined) {
    return { promise: Promise.resolve({ provider, list: cached }), fromCache: true, entry: null };
  }

  let entry = providerInFlight.get(key);
  if (!entry) {
    entry = { provider, liveList: [], promise: null };
    const onStream = (s) => {
      if (s && typeof s.url === "string" && s.url.trim()) {
        entry.liveList.push(s);
      }
    };
    entry.promise = withTimeout(
      Promise.resolve().then(() => provider.getStreams(tmdbId, mediaType, season, episode, onStream)),
      22000
    )
      .then((list) => {
        const arr = Array.isArray(list) && list.length ? list : entry.liveList.slice();
        // Cache non-empty hits for full TTL (15m); cache empty results briefly (2m) to avoid hammering
        providerStreamCache.set(key, arr, arr.length ? STREAM_CACHE_TTL_MS : 2 * 60 * 1000);
        return { provider, list: arr };
      })
      .catch(() => {
        const arr = entry.liveList.slice();
        if (arr.length) {
          providerStreamCache.set(key, arr, STREAM_CACHE_TTL_MS);
        }
        return { provider, list: arr };
      })
      .finally(() => {
        providerInFlight.delete(key);
      });
    providerInFlight.set(key, entry);
  }
  return { promise: entry.promise, fromCache: false, entry };
}

async function fetchAllStreams(stremioType, stremioId, opts = {}) {
  const mediaType = stremioType === "series" ? "tv" : "movie";
  const parts = stremioId.split(":");
  let baseId = parts[0];
  let season;
  let episode;

  if (baseId.toLowerCase() === "tmdb" && parts.length >= 2) {
    baseId = `tmdb:${parts[1]}`;
    if (mediaType === "tv") {
      season = Number(parts[2]) || 1;
      episode = Number(parts[3]) || 1;
    }
  } else if (mediaType === "tv") {
    season = Number(parts[1]) || 1;
    episode = Number(parts[2]) || 1;
  }

  const tmdbMeta = await resolveTmdbMeta(baseId, mediaType);
  if (!tmdbMeta || !tmdbMeta.id) return { streams: [], cached: false, complete: false };

  const active = selectProviders(mediaType, tmdbMeta, opts.scope);
  if (!active.length) return { streams: [], cached: false, complete: true };

  const waitMs = (opts.scope && opts.scope.timeoutMs) || PROVIDER_TIMEOUT_MS;
  let allCached = true;
  let isComplete = true;

  const seen = new Set();
  const collected = [];
  const pendingEntries = new Map();

  const pushStream = (item, provider) => {
    const mapped = toStremioStream(item, provider, opts.baseUrl, { mediaType, season, episode, tmdbMeta });
    if (!mapped || seen.has(mapped.url)) return;
    seen.add(mapped.url);
    collected.push(mapped);
  };

  await new Promise((resolve) => {
    let remaining = active.length;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      isComplete = remaining <= 0;
      if (pendingEntries.size > 0) {
        for (const entry of pendingEntries.values()) {
          for (const item of entry.liveList) {
            pushStream(item, entry.provider);
          }
        }
      }
      resolve();
    };

    const hardTimer = setTimeout(finish, waitMs);

    for (const p of active) {
      const { promise, fromCache, entry } = runProviderCached(p, tmdbMeta.id, mediaType, season, episode);
      if (!fromCache) allCached = false;
      if (entry) pendingEntries.set(p.id, entry);
      promise
        .then(({ provider, list }) => {
          pendingEntries.delete(provider.id);
          if (!settled) {
            for (const item of list) {
              pushStream(item, provider);
            }
          }
        })
        .catch(() => {
          pendingEntries.delete(p.id);
        })
        .finally(() => {
          remaining--;
          if (remaining <= 0) finish();
        });
    }
  });

  collected.sort((a, b) => (b.score - a.score) || (b.speed - a.speed));
  return { streams: collected.map((x) => x.stream), cached: allCached, complete: isComplete };
}

// ── Catalog serving ──────────────────────────────────────────────────────────

function readCatalogFile(type, id, extra) {
  if (!/^(movie|series)$/.test(type) || !/^[a-z0-9-]+$/i.test(id)) return null;
  let filePath;
  if (extra) {
    const skipM = extra.match(/^skip=(\d+)$/);
    if (!skipM) return { metas: [] };
    filePath = path.join(ROOT, "addon", "catalog", type, id, `skip=${skipM[1]}.json`);
  } else {
    filePath = path.join(ROOT, "addon", "catalog", type, `${id}.json`);
  }
  if (!fs.existsSync(filePath)) return { metas: [] };
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return { metas: [] };
  }
}

// ── Scope resolver (/group/<id>/... or /p/<providerId>/...) ──────────────────

function resolveScope(pathname) {
  const customMatch = pathname.match(/^\/(c-[A-Za-z0-9_-]+)(\/.*)?$/);
  if (customMatch) {
    const token = customMatch[1];
    const allProviderIds = providers.map((p) => p.id.toLowerCase());
    const allCatalogIds = (staticAddonManifest.catalogs || []).map((c) => c.id.toLowerCase());
    const cfg = configPage.decodeConfig(token, allProviderIds, allCatalogIds);
    if (!cfg) return { error: 400 };
    const selectedNames = providers
      .filter((p) => cfg.providerIds.includes(p.id.toLowerCase()))
      .map((p) => p.name);
    return {
      scope: {
        kind: "custom",
        key: token,
        manifestId: "org.acenxn.tamilnuvio.addon",
        name: "Tamil Nuvio Addon",
        description: selectedNames.length
          ? (cfg.catalogIds.length
              ? `Tamil, Indian & anime streams (${selectedNames.length} sources, ${cfg.catalogIds.length} catalogs).`
              : `Tamil, Indian & anime streams (${selectedNames.length} sources).`)
          : `Curated Tamil, anime & cartoon catalogs (${cfg.catalogIds.length} catalogs).`,
        providerIds: cfg.providerIds,
        catalogIds: cfg.catalogIds,
        types: ["movie", "series"],
        timeoutMs: PROVIDER_TIMEOUT_MS,
      },
      innerPath: customMatch[2] || "/configure",
    };
  }

  const catalogsMatch = pathname.match(/^\/catalogs(\/.*)?$/i);
  if (catalogsMatch) {
    return {
      scope: {
        kind: "catalogs",
        key: "catalogs",
        manifestId: "org.acenxn.tamilnuvio.catalogs",
        name: "Tamil Nuvio · Catalogs",
        description: "Curated Tamil movies, Tamil series, Tamil dubbed, anime & cartoon catalogs.",
        providerIds: [],
        catalogIds: (staticAddonManifest.catalogs || []).map((c) => c.id),
      },
      innerPath: catalogsMatch[1] || "/configure",
    };
  }

  const directMatch = pathname.match(/^\/(movies|anime)(\/.*)?$/i);
  if (directMatch) {
    const key = directMatch[1].toLowerCase();
    const g = ADDON_GROUPS[key];
    return {
      scope: {
        kind: "group",
        key,
        manifestId: `org.acenxn.tamilnuvio.${key}`,
        name: g.name,
        description: g.description,
        providerIds: g.providerIds,
        catalogIds: g.catalogIds,
        types: g.types,
        timeoutMs: g.timeoutMs,
      },
      innerPath: directMatch[2] || "/configure",
    };
  }

  const provMatch = pathname.match(/^\/p\/([a-z0-9-]+)(\/.*)?$/i);
  if (provMatch) {
    const pid = provMatch[1].toLowerCase();
    const p = providers.find((x) => x.id.toLowerCase() === pid);
    if (!p) return { error: 404 };
    const manifestEntry = (rootManifest.scrapers || []).find((s) => s.id.toLowerCase() === pid);
    const types = [];
    if (p.supportedTypes.includes("movie")) types.push("movie");
    if (p.supportedTypes.includes("tv")) types.push("series");
    return {
      scope: {
        kind: "provider",
        key: pid,
        manifestId: `org.acenxn.tamilnuvio.p.${pid}`,
        name: `Tamil Nuvio · ${p.name}`,
        description: (manifestEntry && manifestEntry.description) || `${p.name} streams.`,
        logo: manifestEntry && manifestEntry.logo,
        providerIds: [p.id],
        catalogIds: [],
        types: types.length ? types : ["movie"],
        timeoutMs: 18000,
      },
      innerPath: provMatch[2] || "/configure",
    };
  }

  return { scope: null, innerPath: pathname };
}

// ── HTTP Server ──────────────────────────────────────────────────────────────

function sendJson(res, status, obj, cacheControl = "no-store") {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": cacheControl,
  });
  res.end(body);
}

function requestBaseUrl(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`;
  const proto = req.headers["x-forwarded-proto"] || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

function renderConfigureForScope(req, scope) {
  const allCatalogs = staticAddonManifest.catalogs || [];
  const selectedProviderIds = scope && Array.isArray(scope.providerIds)
    ? scope.providerIds
    : providers.map((p) => p.id);
  const selectedCatalogIds = scope && Array.isArray(scope.catalogIds)
    ? scope.catalogIds
    : allCatalogs.map((c) => c.id);

  return configPage.renderConfigureHtml({
    baseUrl: requestBaseUrl(req),
    version: ADDON_MANIFEST.version,
    providers,
    catalogs: allCatalogs,
    selectedProviderIds,
    selectedCatalogIds,
    cacheCount: providerStreamCache.size,
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");

  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, "http://localhost");
  } catch (_) {
    return sendJson(res, 400, { error: "Bad request" });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch (_) {
    return sendJson(res, 400, { error: "Bad request" });
  }

  // Signed HLS/MP4 proxy endpoints for IP-locked hosts, PNG-wrapped TS segments & materialized data: playlists
  const memMatch = pathname.match(/^\/hls\/mem\/([a-f0-9]{16})\.m3u8$/i);
  if (memMatch) {
    return hlsProxy.handleMemoryPlaylistRequest(req, res, memMatch[1]);
  }
  if (pathname === "/hls/playlist.m3u8") {
    return hlsProxy.handlePlaylistRequest(req, res, parsedUrl, requestBaseUrl(req));
  }
  if (pathname === "/hls/seg.ts" || pathname === "/hls/video.mp4") {
    return hlsProxy.handleSegmentRequest(req, res, parsedUrl);
  }

  if ((pathname === "/logo.png" || pathname === "/favicon.ico") && LOGO_BUFFER) {
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Length": LOGO_BUFFER.length,
      "Cache-Control": "public, max-age=604800",
    });
    return res.end(req.method === "HEAD" ? undefined : LOGO_BUFFER);
  }

  if (pathname === "/health") {
    const indexes = {};
    for (const [k, v] of Object.entries(prebuiltIndexes)) indexes[k] = v.length;
    return sendJson(res, 200, {
      ok: true,
      version: ADDON_MANIFEST.version,
      providers: providers.map((p) => p.id),
      groups: Object.keys(ADDON_GROUPS),
      indexes,
      catalogs: (staticAddonManifest.catalogs || []).length,
      cache: { providerStreams: providerStreamCache.size, tmdb: tmdbCache.size },
      uptimeSec: Math.floor(process.uptime()),
    });
  }

  const scoped = resolveScope(pathname);
  if (scoped.error) return sendJson(res, scoped.error, { error: "Not found" });
  const { scope, innerPath } = scoped;

  if (innerPath === "/" || innerPath === "/configure" || innerPath === "/configure/") {
    const html = renderConfigureForScope(req, scope);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(req.method === "HEAD" ? undefined : html);
  }

  if (innerPath === "/manifest.json") {
    const manifest = scope ? buildScopedManifest(scope) : ADDON_MANIFEST;
    return sendJson(res, 200, manifest, "no-cache, must-revalidate");
  }

  const catMatch = innerPath.match(/^\/catalog\/(movie|series)\/([^/]+?)(?:\/([^/]+))?\.json$/);
  if (catMatch) {
    const data = readCatalogFile(catMatch[1], catMatch[2], catMatch[3]);
    if (!data) return sendJson(res, 404, { metas: [] });
    return sendJson(res, 200, data, "public, max-age=300, must-revalidate");
  }

  const streamMatch = innerPath.match(/^\/stream\/(movie|series)\/(.+)\.json$/);
  if (streamMatch) {
    if (scope && scope.kind === "catalogs") {
      return sendJson(res, 200, { streams: [] }, "public, max-age=60");
    }
    const t0 = Date.now();
    const label = scope ? `${scope.kind}:${scope.key}` : "all";
    try {
      const { streams, cached, complete } = await fetchAllStreams(streamMatch[1], streamMatch[2], {
        baseUrl: requestBaseUrl(req),
        scope,
      });
      console.log(`[stream:${label}] ${streamMatch[1]}/${streamMatch[2]} -> ${streams.length} stream(s) in ${Date.now() - t0}ms${cached ? " (cache)" : ""}${complete ? "" : " (partial)"}`);
      return sendJson(res, 200, { streams }, complete ? "public, max-age=60" : "no-store");
    } catch (err) {
      console.error(`[stream:${label}] ${streamMatch[1]}/${streamMatch[2]} error:`, err.message);
      return sendJson(res, 200, { streams: [] });
    }
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Tamil Nuvio Addon v${ADDON_MANIFEST.version} listening on http://0.0.0.0:${PORT}`);
  console.log(`Loaded ${providers.length} provider(s): ${providers.map((p) => p.id).join(", ")}`);
  console.log(`Groups: ${Object.keys(ADDON_GROUPS).join(", ")}`);
});
