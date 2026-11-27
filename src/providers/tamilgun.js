/**
 * tamilgun.js
 *
 * Nuvio provider for tamilgun.now (Tamil movies, playallu.xyz HLS player).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> tamilgun search -> movie page -> playallu iframe(s)
 *       -> decrypt idfile/iduser -> signed POST to playiframe API -> decrypt M3U8.
 */

const cheerio  = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

// RN/Hermes-safe URL helpers (new URL().origin / searchParams are unavailable there)
function originOf(u) { const m = String(u).match(/^(https?:[/][/][^/?#]+)/i); return m ? m[1] : ""; }
function queryParam(u, k) { const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)")); return m ? decodeURIComponent(m[1]) : null; }

const TMDB_KEY  = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
async function tmdbFetch(pathAndQuery, options) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetch(base + pathAndQuery, options);
      if (res.ok) return res;
    } catch (e) {}
  }
  return { ok: false, status: 0, json: () => Promise.resolve(null), text: () => Promise.resolve("") };
}
const BASE_URL  = "https://tamilgun.now";
const PLAYER_ORIGIN = "https://play.playallu.xyz";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const KEY_IDFILE   = "jcLycoRJT6OWjoWspgLMOZwS3aSS0lEn";
const KEY_IDUSER   = "PZZ3J3LDbLT0GY7qSA5wW5vchqgpO36O";
const KEY_PAYLOAD  = "vlVbUQhkOhoSfyteyzGeeDzU0BHoeTyZ";
const MD5_SALT     = "KRWN3AdgmxEMcd2vLN1ju9qKe8Feco5h";
const KEY_RESPONSE = "oJwmvmVBajMaRCTklxbfjavpQO7SZpsL";

const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── Crypto (no Buffer: works in React Native) ────────────────────────────────

function aesDecryptHex(hex, pass) {
  const b64 = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Hex.parse(hex));
  return CryptoJS.AES.decrypt(b64, pass).toString(CryptoJS.enc.Utf8);
}

function aesEncryptToHex(plain, pass) {
  const b64 = CryptoJS.AES.encrypt(plain, pass).toString();
  return CryptoJS.enc.Base64.parse(b64).toString(CryptoJS.enc.Hex);
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function cleanTitle(s) {
  return (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function titleSimilarity(a, b) {
  const ca = cleanTitle(a), cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.8;
  const wa = new Set(ca.split(" ")), wb = new Set(cb.split(" "));
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return (n * 2) / (wa.size + wb.size);
}

async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { ...HEADERS, ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchTmdbMovie(tmdbId) {
  const res = await tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`, { headers: HEADERS });
  if (!res.ok) return null;
  const d = await res.json();
  return {
    titles: [d.title, d.original_title].filter(Boolean),
    year: parseInt((d.release_date || "").slice(0, 4)) || null,
  };
}

// ── Site scraping ────────────────────────────────────────────────────────────

async function searchSite(query) {
  const html = await getText(`${BASE_URL}/?s=${encodeURIComponent(query)}`, { Referer: BASE_URL });
  const $ = cheerio.load(html);
  const out = [];
  $(".image-item").each((_, el) => {
    const $el = $(el);
    const href = $el.find("a").first().attr("href");
    if (!href || !href.includes("/video/")) return;
    out.push({ title: $el.find(".item-title").text().trim(), url: href, quality: $el.find(".top-button").text().trim() });
  });
  return out;
}

async function getPlayers(movieUrl) {
  const html = await getText(movieUrl, { Referer: BASE_URL });
  const $ = cheerio.load(html);
  const players = [];
  $('[id^="player-"] iframe, iframe[src*="playallu.xyz"], iframe[src*="player"]').each((i, el) => {
    const src = $(el).attr("src") || $(el).attr("data-src");
    if (src && src.includes("play.playallu.xyz")) players.push({ index: i + 1, src });
  });
  return players;
}

async function resolvePlayallu(playerUrl, movieUrl) {
  const html = await getText(playerUrl, { Referer: movieUrl });
  const f = html.match(/const\s+idfile_enc\s*=\s*["']([^"']+)["']/);
  const u = html.match(/const\s+idUser_enc\s*=\s*["']([^"']+)["']/);
  const d = html.match(/DOMAIN_API\s*=\s*['"]([^'"]+)['"]/);
  if (!f || !u || !d) throw new Error("player vars not found");

  const idfile = aesDecryptHex(f[1], KEY_IDFILE);
  const iduser = aesDecryptHex(u[1], KEY_IDUSER);

  const payload = JSON.stringify({
    idfile, iduser,
    domain_play: originOf(movieUrl),
    platform: "Win32",
    hlsSupport: true,
    jwplayer: {
      Browser: { androidNative: false, chrome: true, edge: false, facebook: false, firefox: false, ie: false, msie: false, safari: false, version: { version: "131.0.0.0", major: 131, minor: 0 } },
      OS: { android: false, iOS: false, mobile: false, mac: false, iPad: false, iPhone: false, windows: true, tizen: false, tizenApp: false, version: { version: "10.0", major: 10, minor: 0 } },
      Features: { iframe: true, passiveEvents: true, backgroundLoading: true },
    },
  });
  const hex = aesEncryptToHex(payload, KEY_PAYLOAD);
  const sig = CryptoJS.MD5(hex + MD5_SALT).toString();

  const res = await fetch(`${d[1]}/playiframe`, {
    method: "POST",
    headers: {
      ...HEADERS,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Accept": "*/*",
      "Origin": PLAYER_ORIGIN,
      "Referer": `${PLAYER_ORIGIN}/`,
    },
    body: `data=${hex}%7C${sig}`,
  });
  if (!res.ok) throw new Error(`playiframe HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 1) throw new Error(json.msg || "playiframe error");
  const m3u8 = aesDecryptHex(json.data, KEY_RESPONSE);
  if (!m3u8 || !m3u8.startsWith("http")) throw new Error("decrypt failed");
  return m3u8;
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function getStreams(tmdbId, mediaType) {
  try {
    if (mediaType !== "movie") return [];
    const info = await fetchTmdbMovie(tmdbId);
    if (!info || !info.titles.length) return [];

    let best = null, bestScore = 0;
    for (const t of info.titles) {
      const results = await searchSite(t);
      for (const r of results) {
        let score = titleSimilarity(t, r.title.replace(/\(?\b(19|20)\d{2}\b\)?/g, ""));
        if (info.year && r.title.includes(String(info.year))) score += 0.1;
        if (score > bestScore) { bestScore = score; best = r; }
      }
      if (bestScore >= 0.9) break;
    }
    if (!best || bestScore < 0.7) return [];

    const players = await getPlayers(best.url);
    const streams = [];
    for (const p of players) {
      try {
        const m3u8 = await resolvePlayallu(p.src, best.url);
        streams.push({
          name: `TamilGun Server ${p.index} (HLS)`,
          title: best.title,
          url: m3u8,
          quality: best.quality || "HD",
          headers: { "Referer": `${PLAYER_ORIGIN}/`, "Origin": PLAYER_ORIGIN, "User-Agent": UA },
          subtitles: [],
          provider: "tamilgun",
          type: "hls",
        });
      } catch { /* skip failed server */ }
    }
    return streams;
  } catch {
    return [];
  }
}

module.exports = { name: "tamilgun", getStreams };
