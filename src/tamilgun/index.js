/**
 * tamilgun.js
 *
 * Nuvio provider for tamilgun.now (Tamil movies, HLS).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> tamilgun search -> movie page -> player iframe(s):
 *   - player3.spirituallifewell.com/embed/<id> (Next.js): M3U8 sits in __NEXT_DATA__
 *     (props.pageProps.moviesRedis[*].urlStream); the CDN needs that player as Referer.
 *   - play.playallu.xyz (older uploads): decrypt idfile/iduser -> signed POST to
 *     playiframe API -> decrypt M3U8.
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const cheerio  = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

// RN/Hermes-safe URL helpers (new URL().origin / searchParams are unavailable there)

// Every request gets a deadline: one slow or ISP-blocked host must not stall the whole
// provider until Nuvio kills it at 60 s (the stream list would just keep loading).
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 8000);
    fetch(url, options).then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

function originOf(u) { const m = String(u).match(/^(https?:[/][/][^/?#]+)/i); return m ? m[1] : ""; }
function queryParam(u, k) { const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)")); return m ? decodeURIComponent(m[1]) : null; }

const TMDB_KEY  = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
async function tmdbFetch(pathAndQuery, options) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetchT(base + pathAndQuery, options);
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
  const ROMAN = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6" };
  return (s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi)\b/g, (r) => ROMAN[r]).replace(/\s+/g, " ").trim();
}

// Site titles carry release tags ("Leo HD", "Napoleon (2023) Cam [English]"); drop them
// so "LEO (2023) Kids Movie HD" no longer outranks "Leo HD" for TMDB "Leo".
const NOISE_WORDS = /\b(hd|hq|cam|camrip|hdrip|hdtv|predvd|dvdrip|dvdscr|webrip|web|dl|tc|ts|4k|1080p|720p|480p|tamil|dubbed|full|movie|uncut|original|audio|new|print|watch|online)\b/gi;
function siteTitle(s) {
  return (s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(NOISE_WORDS, " ");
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
  const res = await fetchT(url, { headers: { ...HEADERS, ...headers } });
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
    const year = parseInt($el.find(".year").text().trim()) || null;
    out.push({ title: $el.find(".item-title").text().trim(), url: href, quality: $el.find(".top-button").text().trim(), year });
  });
  return out;
}

// Regex over the raw HTML instead of cheerio selectors: Nuvio's reduced cheerio
// ignores attribute selectors and some players are lazy-loaded via data-src.
async function getPlayers(movieUrl) {
  const html = await getText(movieUrl, { Referer: BASE_URL });
  const players = [];
  const seen = {};
  const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["'](https?:[^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const src = m[1].replace(/&amp;/g, "&");
    if (seen[src]) continue;
    if (/spirituallifewell\.com\/(?:embed|videos)\//i.test(src) || /play\.playallu\.xyz/i.test(src)) {
      seen[src] = true;
      players.push({ index: players.length + 1, src });
    }
  }
  return players;
}

async function resolveNextEmbed(playerUrl, movieUrl) {
  const html = await getText(playerUrl, { Referer: movieUrl });
  const out = [];
  const seen = {};
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const servers = (data && data.props && data.props.pageProps && data.props.pageProps.moviesRedis) || {};
      for (const k of Object.keys(servers)) {
        const s = servers[k];
        if (s && typeof s.urlStream === "string" && /^https?:/.test(s.urlStream) && !seen[s.urlStream]) {
          seen[s.urlStream] = true;
          out.push({ url: s.urlStream, label: s.name || "Server", main: !!s.isMainServer, type: s.type || "direct" });
        }
      }
    } catch (e) {}
  }
  // Fallback for Next.js App Router RSC pages (e.g. player4.spirituallifewell.com/videos/<uuid>)
  if (!out.length) {
    const normalized = html.replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/&amp;/g, "&");
    const m3u8Re = /https?:\/\/[^"'\\\s<>]+\.m3u8(?:\?[^"'\\\s<>]*)?/gi;
    let mm;
    while ((mm = m3u8Re.exec(normalized))) {
      const url = mm[0];
      if (seen[url]) continue;
      seen[url] = true;
      out.push({ url, label: "Main Server", main: true, type: "direct" });
    }
  }
  if (!out.length) throw new Error("no stream URL found in spirituallifewell player");
  out.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));
  return out;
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

  const res = await fetchT(`${d[1]}/playiframe`, {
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

// ── Quality: label by real resolution and give each rendition its own stream ──

const QUALITY_RANK = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, HD: 0 };
function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  return "360p";
}
function resolveRel(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return base.split("?")[0].replace(/[^/]*$/, "") + rel;
}
// A master with several renditions becomes one stream per quality (best first);
// a single-rendition master or a media playlist stays one stream, labelled when possible.
function splitMaster(text, url, headers, name) {
  const hlsSpecs = extractHlsMasterSpecs(text);
  const byQ = {};
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^#EXT-X-STREAM-INF/i.test(lines[i])) continue;
    const r = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i);
    const bw = lines[i].match(/[^-]BANDWIDTH=(\d+)/i);
    let uri = "";
    for (let j = i + 1; j < lines.length; j++) { if (lines[j] && !lines[j].startsWith("#")) { uri = lines[j].trim(); break; } }
    if (!uri || !r) continue;
    const q = qualityLabel(+r[1], +r[2]);
    const b = bw ? +bw[1] : 0;
    if (!byQ[q] || b > byQ[q].bw) byQ[q] = { url: resolveRel(url, uri), bw: b };
  }
  const qs = Object.keys(byQ);
  if (qs.length <= 1) return [{ name: `${name} ${qs[0] || "HD"}`, url, headers, quality: qs[0] || "HD", hlsSpecs }];
  qs.sort((a, b) => QUALITY_RANK[b] - QUALITY_RANK[a]);
  return qs.map((q) => ({ name: `${name} ${q}`, url: byQ[q].url, headers, quality: q, hlsSpecs }));
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  partial = partial || [];
  try {
    if (mediaType !== "movie") return [];
    const info = await fetchTmdbMovie(tmdbId);
    if (!info || !info.titles.length) return [];

    let best = null, bestScore = 0;
    // Site search is an AND over words, so "Viduthalai: Part II" finds nothing while
    // "Viduthalai" finds "Viduthalai Part 2". Try the full title, then the part before
    // ":", then the first word. Skip non-Latin titles: they clean down to stray digits.
    const titles = info.titles.filter((t) => /[a-z]{3}/.test(cleanTitle(t)));
    const queries = [];
    for (const t of titles) {
      const head = t.split(/[:\-–(]/)[0].trim();
      const first = cleanTitle(t).split(" ")[0];
      for (const q of [t, head, first]) {
        if (q && q.length >= 3 && !queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) queries.push({ q, t });
      }
    }
    const searchResults = await Promise.all(
      queries.map(({ q, t }) => searchSite(q).then((results) => ({ t, results })).catch(() => ({ t, results: [] })))
    );
    for (const { t, results } of searchResults) {
      for (const r of results) {
        let score = titleSimilarity(t, siteTitle(r.title));
        if (info.year && r.year) {
          const diff = Math.abs(r.year - info.year);
          if (diff === 0) score += 0.1;
          else if (diff > 1) score -= 0.3;
        }
        if (score > bestScore) { bestScore = score; best = r; }
      }
    }
    if (!best || bestScore < 0.7) return [];

    const players = await getPlayers(best.url);

    // Candidates: direct M3U8s from the Next.js player, plus playallu embeds
    // (found on the page itself or listed as a backup inside the Next.js player).
    const direct = [];
    const playallu = [];
    const seen = {};
    const addPlayallu = (src) => { if (!seen[src]) { seen[src] = true; playallu.push(src); } };
    for (const p of players) {
      if (/play\.playallu\.xyz/i.test(p.src)) { addPlayallu(p.src); continue; }
      try {
        const origin = originOf(p.src);
        for (const s of await resolveNextEmbed(p.src, best.url)) {
          if (seen[s.url]) continue;
          if (/play\.playallu\.xyz/i.test(s.url)) { addPlayallu(s.url); continue; }
          if (s.type !== "direct") continue; // other embed hosts (tamils.life...) are not resolvable
          seen[s.url] = true;
          direct.push({ url: s.url, label: s.label, origin });
        }
      } catch (e) { /* skip failed player */ }
    }

    const fmt = (s) => {
      const q = s.quality || best.quality || "HD";
      const srv = String(s.name || "TamilGun").replace(/^TamilGun\s*/i, "").replace(/\s+(?:\d{3,4}p|4K|HD|Auto)$/i, "").trim();
      const releaseMeta = [s.hlsSpecs, best.title].filter(Boolean).join(" ");
      const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: q });
      return {
        name: s.name,
        title: best.title,
        description: [
          `🎬 ${best.title}`,
          `🎞️ ${specs.video.join(" • ")}`,
          specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
          `⚡ Source: TamilGun${srv ? ` • ${srv}` : ""}`,
          "🎧 Audio: Tamil",
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: `${q} • HLS${srv ? ` • ${srv}` : ""}\n🎧 Tamil`,
        releaseMeta: releaseMeta || undefined,
        headers: s.headers,
        subtitles: [],
        provider: "tamilgun",
        type: "hls",
      };
    };
    const tasks = [];
    for (const d of direct) {
      tasks.push((async () => {
        const headers = { "Referer": `${d.origin}/`, "Origin": d.origin, "User-Agent": UA };
        // Drop dead links (e.g. expired Vimeo externals) before handing them to the player.
        const res = await fetchT(d.url, { headers }, 8000);
        if (!res.ok) return [];
        const text = await res.text();
        if (!/^\s*#EXTM3U/.test(text)) return [];
        return splitMaster(text, res.url || d.url, headers, `TamilGun ${d.label}`);
      })().catch(() => []));
    }
    playallu.forEach((src, i) => {
      tasks.push((async () => {
        const m3u8 = await resolvePlayallu(src, best.url);
        const headers = { "Referer": `${PLAYER_ORIGIN}/`, "Origin": PLAYER_ORIGIN, "User-Agent": UA };
        const name = `TamilGun Playallu${playallu.length > 1 ? " " + (i + 1) : ""}`;
        let text = "";
        try { const r = await fetchT(m3u8, { headers }, 8000); if (r.ok) text = await r.text(); } catch (e) {}
        return splitMaster(text, m3u8, headers, name);
      })().catch(() => []));
    });

    const resolved = [].concat.apply([], await Promise.all(tasks.map((t) =>
      t.then((g) => { (g || []).forEach((s) => partial.push(fmt(s))); return g || []; }))));
    if (!resolved.length && typeof process !== "undefined" && process.env && (process.env.PORT || process.env.RENDER)) {
      console.warn(`[tamilgun] movie/${tmdbId} ("${best.title}"): 0 streams (players=${players.length}, direct=${direct.length}, playallu=${playallu.length})`);
    }
    resolved.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
    return resolved.map(fmt);
  } catch {
    return [];
  }
}

// Overall deadline: per-request timeouts still add up across the TMDB -> search -> page
// -> embed -> playlist chain, so cap the whole call well under Nuvio's 60 s limit.
const OVERALL_DEADLINE_MS = 25000;
// Streams found so far are kept in `partial`, so hitting the deadline returns
// what was already resolved instead of an empty list.
const RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
function qRank(q) { return RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0; }
function byQuality(list) { return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality)); }
function getStreams(tmdbId, mediaType, season, episode) {
  const partial = [];
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); });
  });
}

module.exports = { name: "tamilgun", getStreams };
