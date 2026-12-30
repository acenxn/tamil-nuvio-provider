/**
 * movierulz.js
 *
 * Nuvio provider for 5movierulz.equipment (Tamil & Tamil-dubbed movies only).
 * Exports: { name, getStreams }
 *
 * Note: The site's search endpoint (/?s= and /search_movies?s=) is gated by a Cloudflare
 * challenge, so this provider discovers movies via the open, Cloudflare-cached Tamil
 * category listing pages (/category/tamil-featured, /category/tamil-movies-<year>)
 * and strictly filters posts and StreamVin audio tracks to Tamil audio.
 *
 * Hosts extracted from each movie page (`var locations = [...]` + `a.stream-link-btn`):
 *   streamvin.com/video/<hash>   FirePlayer POST /player/index.php?data=<hash>&do=getVideo
 *                                -> HLS master.m3u8 (verified to contain Tamil audio if tracks are listed)
 *   *.vcdnlare.com/v/<id>        plain HTML <video><source src="..."/> -> HLS playlist
 *   minochinos.com/f/<id>        VidHide/Filelions packed eval(p,a,c,k,e,d) -> HLS master
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://www.5movierulz.equipment";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── RN/Hermes-safe helpers (no URL class there) ──────────────────────────────

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 6000);
    fetch(url, options).then(
      (r) => { clearTimeout(timer); resolve(r); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

function originOf(u) { const m = String(u).match(/^(https?:\/\/[^/?#]+)/i); return m ? m[1] : ""; }
function resolveUrl(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return "https:" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return base.split("?")[0].replace(/[^/]*$/, "") + rel;
}
function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;/g, "-")
    .replace(/&#8217;|&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

async function tmdbFetch(pathAndQuery) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetchT(base + pathAndQuery, { headers: HEADERS });
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

async function getText(url, headers) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return { text: await res.text(), url: res.url || url };
}

// ── Title matching ───────────────────────────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase()
    .replace(/[-_:]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}
// "Killer (2026) HDRip [Tamil]" -> "Killer"
const NOISE = /\b(hd|hq|cam|camrip|hdrip|dvdscr|dvdrip|predvd|webrip|web|dl|tc|ts|4k|1080p|720p|480p|tamil|telugu|malayalam|hindi|kannada|english|dubbed|full|movie|movies|watch|online|original|esub|hc|rip|brrip|bluray|hqrip|uncut)\b/gi;
function siteTitle(s) {
  return String(s || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\(?\b(19|20)\d{2}\b\)?/g, " ")
    .replace(NOISE, " ");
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
function yearOf(s) { const m = String(s).match(/\b(19|20)\d{2}\b/); return m ? +m[0] : null; }

// ── Category discovery (no Cloudflare-challenged search endpoint) ────────────

const LISTING_CACHE_TTL_MS = 15 * 60 * 1000;
const listingCache = {};

function isTamilPost(item) {
  if (!item) return false;
  return /\btamil\b/i.test(item.title || "") || /-tamil(?:-[a-z0-9-]+)?\.html$/i.test(item.url || "");
}

function categoryUrlsFor(info) {
  const urls = [
    `${BASE_URL}/category/tamil-featured`,
    `${BASE_URL}/category/tamil-featured/page/2`,
    `${BASE_URL}/category/tamil-featured/page/3`,
  ];
  if (info && info.year) {
    urls.push(`${BASE_URL}/category/tamil-movies-${info.year}`);
    urls.push(`${BASE_URL}/category/tamil-movies-${info.year}/page/2`);
    urls.push(`${BASE_URL}/category/tamil-movies-${info.year}/page/3`);
  }
  return urls;
}

function parseListing(html) {
  const out = [];
  const seen = {};
  const cardRe = /<div\s+class="cont_display">[\s\S]*?<a\b([^>]+)>/gi;
  let cm;
  while ((cm = cardRe.exec(html))) {
    const attrs = cm[1];
    const hrefM = attrs.match(/\bhref="([^"]+)"/i);
    if (!hrefM) continue;
    const url = hrefM[1];
    // Domain rotates periodically (5movierulz.boutique -> 5movierulz.equipment -> ...), so match any 5movierulz.* host.
    if (!/^https?:\/\/(?:www\.)?5movierulz\.[a-z0-9.-]+\/[^"]+\.html$/i.test(url) || seen[url]) continue;
    seen[url] = true;
    const titleM = attrs.match(/\btitle="([^"]*)"/i);
    const title = decodeEntities(titleM ? titleM[1] : "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    out.push({ url, title, year: yearOf(title) });
  }
  return out;
}

async function fetchListingCached(url) {
  const now = Date.now();
  const hit = listingCache[url];
  if (hit && now < hit.exp) return hit.items;
  try {
    const html = (await getText(url, { Referer: BASE_URL + "/" })).text;
    const items = parseListing(html);
    if (items.length) listingCache[url] = { items, exp: now + LISTING_CACHE_TTL_MS };
    return items;
  } catch (e) {
    return [];
  }
}

async function findPost(info) {
  const urls = categoryUrlsFor(info);
  const pages = await Promise.all(urls.map(fetchListingCached));
  let best = null, bestScore = 0;

  for (const items of pages) {
    for (const r of items) {
      if (!isTamilPost(r)) continue;
      const cleanedSite = siteTitle(r.title);
      for (const t of info.titles) {
        let score = titleSimilarity(t, cleanedSite);
        if (info.year && r.year) {
          const diff = Math.abs(r.year - info.year);
          if (diff === 0) score += 0.1;
          else if (diff > 1) score -= 0.3;
        }
        if (score > bestScore) { bestScore = score; best = r; }
      }
    }
  }
  return best && bestScore >= 0.7 ? best : null;
}

// ── Embed discovery ──────────────────────────────────────────────────────────

function extractEmbedUrls(html) {
  const out = [];
  const add = (u) => {
    const clean = decodeEntities(String(u || "")).replace(/\\\//g, "/").replace(/\s+/g, "").trim();
    if (!clean || !/^https?:\/\//i.test(clean)) return;
    if (/youtube\.com|facebook\.com|googletagmanager|easysyncr|uperbox|hglink\.to/i.test(clean)) return;
    if (out.indexOf(clean) < 0) out.push(clean);
  };

  // Primary player array embedded in the page script
  const locM = html.match(/var\s+locations\s*=\s*(\[[^\]]*\])/i);
  if (locM) {
    try {
      const arr = JSON.parse(locM[1].replace(/\\\//g, "/"));
      if (Array.isArray(arr)) arr.forEach(add);
    } catch (e) {
      const uRe = /"((?:https?:)?\\?\/\\?\/[^"]+)"/g;
      let m;
      while ((m = uRe.exec(locM[1]))) add(m[1]);
    }
  }

  // Stream buttons (some hrefs contain stray \r characters in the site HTML,
  // and href may appear before or after class="stream-link-btn").
  const btnRe = /<a\b([^>]*\bstream-link-btn\b[^>]*)>/gi;
  let bm;
  while ((bm = btnRe.exec(html))) {
    const hrefM = bm[1].match(/\bhref="([^"]+)"/i);
    if (hrefM) add(hrefM[1]);
  }

  return out;
}

// ── Host extractors ──────────────────────────────────────────────────────────

const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, Auto: 0 };

function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  if (w > 0 || h > 0) return "360p";
  return "Auto";
}

function unpack(code) {
  const m = code.match(/}\((['"])([\s\S]*?)\1,\s*(\d+),\s*(\d+),\s*(['"])([\s\S]*?)\5\.split\((['"])\|\7\)/);
  if (!m) return null;
  const p = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const radix = parseInt(m[3]);
  let count = parseInt(m[4]);
  const k = m[6].split("|");
  const enc = (n) => (n < radix ? "" : enc(Math.floor(n / radix))) + ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
  const d = {};
  while (count--) d[enc(count)] = k[count] || enc(count);
  return p.replace(/\b\w+\b/g, (w) => d[w]);
}

async function expandMaster(master, referer, host) {
  const headers = { Referer: referer, Origin: referer.replace(/\/$/, ""), "User-Agent": UA };
  const res = await fetchT(master, { headers });
  if (!res.ok) return [];
  const body = await res.text();
  if (!/#EXTM3U/.test(body)) return [];
  const hlsSpecs = extractHlsMasterSpecs(body);
  const byQ = {};
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^#EXT-X-STREAM-INF/i.test(lines[i])) continue;
    const r = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i);
    const bw = lines[i].match(/[^-]BANDWIDTH=(\d+)/i);
    let uri = "";
    for (let j = i + 1; j < lines.length; j++) { if (lines[j] && !lines[j].startsWith("#")) { uri = lines[j].trim(); break; } }
    if (!uri) continue;
    const v = { url: resolveUrl(res.url || master, uri), quality: r ? qualityLabel(+r[1], +r[2]) : "Auto", bw: bw ? +bw[1] : 0 };
    if (!byQ[v.quality] || v.bw > byQ[v.quality].bw) byQ[v.quality] = v;
  }
  const uniq = Object.keys(byQ).map((q) => byQ[q]);
  if (uniq.length <= 1) return [{ url: master, quality: uniq.length ? uniq[0].quality : "Auto", headers, host, kind: "m3u8", hlsSpecs }];
  uniq.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
  return uniq.map((v) => ({ url: v.url, quality: v.quality, headers, host, kind: "m3u8", hlsSpecs }));
}

// StreamVin (FirePlayer): cookie-less POST first, GET+cookie fallback.
async function extractStreamVin(embedUrl) {
  const hash = embedUrl.split("#")[0].split("?")[0].split("/").filter(Boolean).pop();
  if (!hash) return [];
  const origin = originOf(embedUrl);
  const postUrl = `${origin}/player/index.php?data=${hash}&do=getVideo`;
  const postBody = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`;

  const postVideo = async (cookie) => {
    const res = await fetchT(postUrl, {
      method: "POST",
      headers: Object.assign({}, HEADERS, {
        "x-requested-with": "XMLHttpRequest",
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: origin,
        Referer: embedUrl,
      }, cookie ? { Cookie: cookie } : {}),
      body: postBody,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return (json && (json.securedLink || json.videoSource)) || null;
  };

  let master = await postVideo("");
  if (!master) {
    const pageRes = await fetchT(embedUrl, { headers: Object.assign({}, HEADERS, { Referer: BASE_URL + "/" }) });
    if (!pageRes.ok) return [];
    const rawCookie = pageRes.headers.get("set-cookie") || "";
    const cookie = rawCookie.split(/,(?=\s*\w+=)/).map((c) => c.trim().split(";")[0]).filter(Boolean).join("; ");
    master = await postVideo(cookie);
  }
  if (!master) return [];

  // Hand back the master playlist so all audio tracks (Tamil/Hindi/Malayalam/Kannada) stay available.
  const headers = { Referer: origin + "/", Origin: origin, "User-Agent": UA };
  const check = await fetchT(master, { headers });
  if (!check.ok) return [];
  const text = await check.text();
  if (!/#EXTM3U/.test(text)) return [];
  const hlsSpecs = extractHlsMasterSpecs(text);
  let bestQ = "Auto";
  const rRe = /RESOLUTION=(\d+)x(\d+)/gi;
  let rm;
  while ((rm = rRe.exec(text))) {
    const q = qualityLabel(+rm[1], +rm[2]);
    if ((QUALITY_RANK[q] || 0) > (QUALITY_RANK[bestQ] || 0)) bestQ = q;
  }
  const audioNames = [];
  let audioCount = 0;
  let hasTamil = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/^#EXT-X-MEDIA:/i.test(line) || !/\bTYPE=AUDIO\b/i.test(line)) continue;
    audioCount++;
    const nameM = line.match(/\bNAME="([^"]+)"/i);
    const langM = line.match(/\bLANGUAGE="([^"]+)"/i);
    const nameVal = nameM ? nameM[1].trim() : "";
    const langVal = langM ? langM[1].trim() : "";
    if (/\b(?:tamil|tam|ta)\b/i.test(`${nameVal} ${langVal}`)) hasTamil = true;
    const display = nameVal || (/\b(?:tamil|tam|ta)\b/i.test(langVal) ? "Tamil" : langVal);
    if (display && audioNames.indexOf(display) < 0) audioNames.push(display);
  }
  // Strict Tamil filter: reject any playlist that explicitly declares audio tracks without Tamil
  if (audioCount > 0 && !hasTamil) return [];
  const taIdx = audioNames.findIndex((n) => /\b(?:tamil|tam|ta)\b/i.test(n));
  if (taIdx > 0) {
    const taName = audioNames.splice(taIdx, 1)[0];
    audioNames.unshift(taName);
  }
  return [{
    url: master,
    quality: bestQ,
    headers,
    host: "StreamVin",
    kind: "m3u8",
    audio: audioNames.length ? audioNames.join(", ") : "Tamil",
    hlsSpecs,
  }];
}

// Streamlare / vcdnlare: plain HTML <source src="https://hls2.vcdnx.com/hls/...">
async function extractVcdnlare(embedUrl) {
  const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const m = text.match(/<source[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  if (!m) return [];
  const src = decodeEntities(m[1]);
  const origin = originOf(url);
  const headers = { Referer: origin + "/", Origin: origin, "User-Agent": UA };
  return [{ url: src, quality: "Auto", headers, host: "Streamlare", kind: "m3u8" }];
}

// VidHide / Filelions (minochinos.com, morencius.com, etc.): packed jwplayer config.
async function extractVidHide(embedUrl) {
  const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const origin = originOf(url);
  const packed = text.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
  const src = packed ? unpack(packed[0]) || "" : text;
  const links = {};
  const lre = /"(hls\d)"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = lre.exec(src))) links[m[1]] = m[2];
  const masters = [];
  for (const k of ["hls3", "hls4", "hls2"]) {
    if (links[k] && /\.m3u8/.test(links[k])) masters.push(resolveUrl(url, links[k]));
  }
  const f = src.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  if (f) masters.push(resolveUrl(url, f[1]));
  for (const master of masters) {
    try {
      const out = await expandMaster(master, origin + "/", "Filelions");
      if (out.length) return out;
    } catch (e) {}
  }
  return [];
}

async function resolveEmbed(src) {
  if (/streamvin\.com/i.test(src)) return extractStreamVin(src);
  if (/vcdnlare\./i.test(src)) return extractVcdnlare(src);
  if (/minochinos\.|morencius\.|callistanise\.|filelions\.|vidhide/i.test(src)) return extractVidHide(src);
  if (/\/(embed|e|v)\/[A-Za-z0-9]+/.test(src)) return extractVidHide(src);
  return [];
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  partial = partial || [];
  try {
    if (mediaType !== "movie") return [];
    const d = await tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];
    const info = {
      titles: [d.title, d.original_title].filter(Boolean),
      year: parseInt((d.release_date || "").slice(0, 4)) || null,
      lang: d.original_language || "",
    };
    if (!info.titles.length) return [];

    const post = await findPost(info);
    if (!post) return [];

    const { text: pageHtml } = await getText(post.url, { Referer: BASE_URL + "/" });
    const embeds = extractEmbedUrls(pageHtml);
    if (!embeds.length) return [];

    const fmt = (s) => {
      const releaseMeta = [s.hlsSpecs, post.title].filter(Boolean).join(" ");
      const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: s.quality });
      const audioLabel = s.audio || "Tamil";
      return {
        name: `MovieRulz [${s.host}] (${s.quality})`,
        title: post.title,
        description: [
          `🎬 ${post.title}`,
          `🎞️ ${specs.video.join(" • ")}`,
          specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
          `⚡ Source: MovieRulz • ${s.host}`,
          `🎧 Audio: ${audioLabel}`,
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: `${s.quality} • HLS • ${s.host}\n🎧 ${audioLabel}`,
        releaseMeta: releaseMeta || undefined,
        headers: s.headers,
        subtitles: [],
        provider: "movierulz",
        type: s.kind || "m3u8",
      };
    };

    const groups = await Promise.all(
      embeds.map((src) =>
        resolveEmbed(src)
          .catch(() => [])
          .then((g) => {
            (g || []).forEach((s) => partial.push(fmt(s)));
            return g || [];
          })
      )
    );

    const seen = {};
    const streams = [];
    for (const s of [].concat.apply([], groups).map(fmt)) {
      if (!s.url || seen[s.url]) continue;
      seen[s.url] = true;
      streams.push(s);
    }
    streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
    return streams;
  } catch (e) {
    return [];
  }
}

const OVERALL_DEADLINE_MS = 25000;
function qRank(q) { return QUALITY_RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0; }
function byQuality(list) { return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality)); }
function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  if (typeof onStream === "function") {
    const origPush = partial.push.bind(partial);
    partial.push = function () {
      for (let i = 0; i < arguments.length; i++) {
        try { onStream(arguments[i]); } catch (e) {}
      }
      return origPush.apply(partial, arguments);
    };
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "movierulz", getStreams };
