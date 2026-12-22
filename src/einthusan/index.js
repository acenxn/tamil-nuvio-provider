/**
 * einthusan.js
 *
 * Nuvio provider for Einthusan (einthusan.tv) Indian movies, via the public
 * EinthusanTV Stremio addon (einthusan.asaddon.com), which is keyed by IMDb id:
 *
 *   GET https://einthusan.asaddon.com/{language}/stream/movie/{imdbId}.json
 *     -> { streams: [{ url: "https://cdn1.einthusan.io/d/etv/content/X.mp4?e=..&md5=..", title }] }
 *
 * The CDN links are signed, range-capable MP4s (usually 1080p) and play as-is;
 * they must not be rewritten (dropping "/d/" or switching cdn1->cdn2 gives 404).
 * Movies only: Einthusan has no series.
 */

"use strict";

const ADDON = "https://einthusan.asaddon.com";
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Einthusan languages, keyed by TMDB original_language
const LANGS = {
  ta: { path: "tamil",     label: "Tamil" },
  hi: { path: "hindi",     label: "Hindi" },
  te: { path: "telugu",    label: "Telugu" },
  ml: { path: "malayalam", label: "Malayalam" },
  kn: { path: "kannada",   label: "Kannada" },
  bn: { path: "bengali",   label: "Bengali" },
  mr: { path: "marathi",   label: "Marathi" },
  pa: { path: "punjabi",   label: "Punjabi" },
};
const DEFAULT_ORDER = ["ta", "hi", "te", "ml", "kn", "bn", "mr", "pa"];

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

async function getJson(url) {
  const res = await withTimeout(fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } }), 15000);
  if (!res || !res.ok) return null;
  try { return await res.json(); } catch (e) { return null; }
}

async function fetchTmdb(tmdbId) {
  for (const base of TMDB_HOSTS) {
    const d = await getJson(`${base}/movie/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`);
    if (d && d.id) return d;
  }
  return null;
}

function pick(re, text) {
  const m = String(text || "").match(re);
  return m ? m[1].trim() : "";
}

async function getStreams(tmdbId, mediaType) {
  try {
    if (mediaType && mediaType !== "movie") return [];
    const d = await fetchTmdb(tmdbId);
    const imdbId = d && ((d.external_ids && d.external_ids.imdb_id) || d.imdb_id);
    if (!imdbId) return [];
    const title = d.title || d.original_title || "";
    const year = (d.release_date || "").slice(0, 4);

    // Original language first; the addon returns nothing for languages a film lacks
    const order = DEFAULT_ORDER.slice();
    const orig = d.original_language;
    if (LANGS[orig]) order.splice(order.indexOf(orig), 1), order.unshift(orig);

    const results = await Promise.all(order.map(async (code) => {
      const json = await getJson(`${ADDON}/${LANGS[code].path}/stream/movie/${imdbId}.json`);
      return { code, streams: (json && Array.isArray(json.streams)) ? json.streams : [] };
    }));

    const seen = new Set();
    const out = [];
    for (const { code, streams } of results) {
      for (const s of streams) {
        if (!s || !s.url || !/^https?:\/\//.test(s.url) || seen.has(s.url)) continue;
        seen.add(s.url);
        const quality = pick(/(\d{3,4}p)/i, s.title) || "1080p";
        const size = pick(/💾\s*([^\n]+)/, s.title);
        const lang = LANGS[code].label;
        const desc = [
          `🎬 ${title}${year ? ` (${year})` : ""}`,
          `🎞️ ${quality} • MP4`,
          size ? `📦 ${size}` : "",
          "⚡ Source: Einthusan",
          `🎧 Audio: ${lang}`,
        ].filter(Boolean).join("\n");
        out.push({
          name: `Einthusan [${lang}] (MP4 ${quality})`,
          title: `${title}${year ? ` (${year})` : ""}\n${lang}${size ? ` · ${size}` : ""}`,
          description: desc,
          url: s.url,
          quality: `${quality} • MP4\n🎧 ${lang}`,
          size: size || undefined,
          headers: { "User-Agent": UA },
          provider: "einthusan",
          type: "mp4",
        });
      }
    }
    return out;
  } catch (e) {
    return [];
  }
}

module.exports = { name: "einthusan", getStreams };
