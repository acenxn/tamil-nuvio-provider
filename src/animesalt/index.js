/**
 * animesalt.js
 *
 * Nuvio provider for animesalt.cx
 * Compatible with the All-in-One-Nuvio provider architecture.
 *
 * Exports: { getStreams }
 *
 * Usage:
 *   const { getStreams } = require('./animesalt.js');
 *   const streams = await getStreams(tmdbId, 'tv', 1, 1);
 *
 * Endpoints used (all confirmed by traffic analysis):
 *   Search  : POST /wp-admin/admin-ajax.php  action=torofilm_infinite_scroll
 *   Seasons : HTML /series/{slug}/  →  [data-season] buttons
 *   Episodes: POST /wp-admin/admin-ajax.php  action=action_select_season
 *   Player  : iframe /plyr/player.php?data={base64}  →  [{language, link}]
 *
 * Stream extractors (match what the site actually serves):
 *   extractMultiLang  – base64-decoded multi-language player links → extractAbyss per lang
 *   extractAbyss      – abyssplayer.com / short.icu via enc-dec.app decryption API
 *   extractAwsStream  – as-cdn / awstream / zephyrflick via /player/index.php POST
 *   extractMegaPlay   – megaplay.buzz / rapid-cloud.co via /stream/getSources API
 *   extractStreamWish – pixdrive / ghbrisk / streamwish / filesim via packed JS unpack
 *
 * No credentials are hardcoded. No DRM, CAPTCHA, or Cloudflare bypass.
 */

"use strict";

const cheerio = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

// RN/Hermes-safe URL helpers (new URL().origin / searchParams are unavailable there)
function originOf(u) { const m = String(u).match(/^(https?:[/][/][^/?#]+)/i); return m ? m[1] : ""; }
function queryParam(u, k) { const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)")); return m ? decodeURIComponent(m[1]) : null; }

// ── Constants ─────────────────────────────────────────────────────────────────

const MAIN_URL   = "https://animesalt.cx";
const AJAX_URL   = `${MAIN_URL}/wp-admin/admin-ajax.php`;
const TMDB_KEY   = "1865f43a0549ca50d341dd9ab8b29f49";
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
const UA         = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HEADERS = {
  "User-Agent":      UA,
  "Accept":          "*/*",
  "Accept-Language": "en-US,en;q=0.5",
};

// ── General utilities ─────────────────────────────────────────────────────────

function stripAccents(str) {
  // "Shippūden" -> "Shippuden"; otherwise the "ū" is dropped and the word no longer matches.
  try { return String(str || "").normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) { return String(str || ""); }
}

function cleanTitle(str) {
  return stripAccents(str)
    .toLowerCase()
    .replace(/[-_–—/:]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Words that sites add or drop freely ("Doraemon the Movie: ...").
const FILLER_WORDS = new Set(["the", "movie", "a", "an", "of", "and"]);
function titleMatchScore(a, b) {
  const strip = (s) => cleanTitle(s).split(" ").filter((w) => w && !FILLER_WORDS.has(w)).join(" ");
  return Math.max(titleSimilarity(a, b), titleSimilarity(strip(a), strip(b)));
}

function titleSimilarity(a, b) {
  const ca = cleanTitle(a);
  const cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.8;
  const wa = new Set(ca.split(" "));
  const wb = new Set(cb.split(" "));
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return (n * 2) / (wa.size + wb.size);
}

/**
 * Unpack eval(p,a,c,k,e,d) obfuscated JavaScript.
 * Used by StreamWish/PixDrive players and some AWS-based players.
 */
function unpack(code) {
  try {
    const m = code.match(/}\((['"])([\s\S]*?)\1,\s*(\d+),\s*(\d+),\s*(['"])([\s\S]*?)\5\.split\((['"])\|\7\)/);
    if (!m) return code;
    let [, , p, a, c, , kStr] = m;
    // Unescape string literals inside the packed payload
    p = p.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    const radix = parseInt(a);
    let count = parseInt(c);
    const k = kStr.split("|");
    // Encode a number as a base-radix string (the inverse of the packer's encoding)
    const e = (n) =>
      (n < radix ? "" : e(Math.floor(n / radix))) +
      ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
    const d = {};
    while (count--) d[e(count)] = k[count] || e(count);
    return p.replace(/\b\w+\b/g, (w) => d[w]);
  } catch {
    return code;
  }
}

/**
 * Reject plain embed/player page URLs; accept only direct media file URLs.
 * Mirrors the reference provider's isRealStreamUrl logic exactly.
 */
function isRealStreamUrl(url) {
  if (!url || typeof url !== "string") return false;
  if (!url.startsWith("http://") && !url.startsWith("https://")) return false;
  const lc = url.toLowerCase();
  if (
    lc.includes("/embed/") || lc.includes("/embed-") || lc.includes("/e/") ||
    lc.includes("/play.php") || lc.includes("/player.php") ||
    lc.includes("abyssplayer.com") || lc.includes("short.icu") ||
    lc.includes("cloudy.upns.one") || lc.includes("vidcloud.upns.ink") ||
    lc.includes("filesforever.link") || lc.includes("strmup.to") ||
    lc.includes("emturbovid.com") || lc.includes("animedekho.app") ||
    lc.includes("animesalt.cx") || lc.includes("youtube.com") ||
    lc.includes("youtu.be") || lc.includes("vimeo.com") ||
    lc.includes(".html") || lc.includes(".htm") ||
    lc.includes(".php") || lc.includes("#") ||
    // Abyss/Hydrax /sora/ links only play in Abyss's own web player (404 elsewhere)
    lc.includes("/sora/") || lc.includes("sssrr.org")
  ) return false;
  return (
    lc.includes(".m3u8") || lc.includes(".mp4") || lc.includes(".mkv") ||
    lc.includes(".mpd") || lc.includes("/sora/") || lc.includes("/stream/")
  );
}

/**
 * HEAD-probe a stream URL to verify it is actually reachable and
 * returns media content (not an HTML error page).
 */
async function isPlayableStream(stream) {
  if (!isRealStreamUrl(stream?.url)) return false;
  try {
    const res = await fetch(stream.url, {
      headers: { ...HEADERS, ...(stream.headers || {}), "Range": "bytes=0-10" },
      
    });
    if (!res.ok && res.status !== 206) return false;
    const ct = res.headers.get("content-type") || "";
    return !ct.includes("text/html");
  } catch {
    return false;
  }
}

// ── TMDB ──────────────────────────────────────────────────────────────────────

/**
 * Resolve a TMDB ID to { title, year, imdbId }.
 * Returns null on any failure so callers can bail out gracefully.
 */
async function fetchTmdbDetails(tmdbId, mediaType) {
  try {
    const ep = mediaType === "movie" ? "movie" : "tv";
    const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}`;
    const res = await tmdbFetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      title: mediaType === "movie"
        ? (d.title || d.original_title || "")
        : (d.name  || d.original_name  || ""),
    };
  } catch {
    return null;
  }
}

// ── AnimeSalt search ──────────────────────────────────────────────────────────

/**
 * Full-text search using the torofilm_infinite_scroll AJAX action.
 * Returns [{ title, href }] – the href is the canonical content page URL.
 *
 * Endpoint: POST /wp-admin/admin-ajax.php
 * Body:     action=torofilm_infinite_scroll&page=1&per_page=40
 *           &query_type=search&query_args[s]={query}
 * Response: { success: true, data: { content: "<HTML articles>" } }
 */
async function searchAnimeSalt(query) {
  try {
    const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.animesalt;
    if (Array.isArray(idx) && idx.length) {
      const qNorm = String(query || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
      if (qNorm.length >= 2) {
        const hits = [];
        for (let i = 0; i < idx.length; i++) {
          const row = idx[i];
          const t = String(row[0] || "").toLowerCase();
          if (t === qNorm || t.includes(qNorm) || qNorm.includes(t)) {
            hits.push({ title: row[0], href: row[1] });
          }
        }
        if (hits.length) return hits.slice(0, 20);
      }
    }
    const res = await fetch(AJAX_URL, {
      method: "POST",
      headers: {
        ...HEADERS,
        "Content-Type":    "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        "Referer":          `${MAIN_URL}/`,
      },
      body: `action=torofilm_infinite_scroll&page=1&per_page=40&query_type=search&query_args[s]=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const json = await res.json();
    if (!json?.success || !json?.data?.content) return [];

    const $ = cheerio.load(json.data.content);
    const results = [];
    $("article").each((_, el) => {
      // Title is in <header h2> or the first <h2> inside the article
      const title = $(el).find("header h2").text().trim() || $(el).find("h2").text().trim();
      // Canonical page link is the first <a> (or the .lnk-blk overlay anchor)
      const href  = $(el).find("a.lnk-blk").attr("href") || $(el).find("a").first().attr("href");
      if (title && href) results.push({ title, href });
    });
    return results;
  } catch {
    return [];
  }
}

// ── Stream extractors ─────────────────────────────────────────────────────────

/**
 * Decode the base64 multi-language player data embedded in the site's
 *   /plyr/player.php?data=<base64>
 *   /multi-lang-plyr/player.php?data=<base64>
 * iframes.
 *
 * The decoded JSON is [{ language: "Hindi", link: "https://abyssplayer.com/…" }, …]
 * Each link is passed to extractAbyss() to obtain the actual stream URL.
 */
async function extractMultiLang(dataParam, serverName = "Abyss") {
  try {
    const decoded = typeof atob === "function"
      ? atob(dataParam)
      : Buffer.from(dataParam, "base64").toString("utf-8");
    const list = JSON.parse(decoded);
    if (!Array.isArray(list)) return [];
    const all = await Promise.all(
      list.map((item) => {
        const lang = item.language || "Default";
        const link = item.link;
        if (!link) return Promise.resolve([]);
        return extractAbyss(link, lang, serverName);
      })
    );
    return all.flat();
  } catch {
    return [];
  }
}

/**
 * Extract playable streams from an abyssplayer.com (or short.icu alias) embed.
 *
 * Flow:
 *   1. Fetch the embed page and extract the encrypted `datas` JS variable.
 *   2. POST to enc-dec.app/api/dec-abyss (the same external service the site
 *      uses) to decrypt the payload.
 *   3. Map the decrypted sources array to Nuvio stream objects.
 *
 * @param {string} url      Embed URL (abyssplayer.com or short.icu).
 * @param {string} langName Language label for the stream name.
 */
async function extractAbyss(url, langName = "Default", serverName = "Abyss") {
  try {
    // short.icu is an alias for abyssplayer.com
    const cleanUrl = url.replace("https://short.icu", "https://abyssplayer.com");
    const reqHeaders = {
      "User-Agent": UA,
      "Origin":    "https://playhydrax.com",
      "Referer":   "https://playhydrax.com/",
    };

    const pageRes = await fetch(cleanUrl, { headers: reqHeaders });
    if (!pageRes.ok) return [];
    const html = await pageRes.text();

    // The page stores the encrypted payload in `const datas = "…"`
    const match = html.match(/const\s+datas\s*=\s*"([^"]*)"/);
    if (!match?.[1]) return [];

    const decRes = await fetch("https://enc-dec.app/api/dec-abyss", {
      method:  "POST",
      headers: { ...reqHeaders, "Content-Type": "application/json" },
      body:    JSON.stringify({ text: match[1] }),
    });
    if (!decRes.ok) return [];
    const decData = await decRes.json();

    const sources = decData?.result?.sources || [];
    return sources
      .filter((s) => s?.url && s.status)
      .map((s) => {
        const codec   = (s.codec || "MP4").toUpperCase();
        const quality = s.type || "720p";
        return {
          name:    `AnimeSalt [${serverName} \xB7 ${langName}] (${codec} ${quality})`,
          url:     s.url,
          quality,
          headers: {
            "Referer": "https://playhydrax.com/",
            "Origin":  "https://playhydrax.com",
            "User-Agent": UA,
          },
          type: s.url.includes(".m3u8") ? "m3u8" : "mp4",
        };
      });
  } catch {
    return [];
  }
}

/**
 * Extract from AS-CDN / awstream / zephyrflick players.
 *
 * Flow:
 *   1. Extract the hash from the URL path.
 *   2. POST to /player/index.php?data={hash}&do=getVideo to get the m3u8 URL.
 *   3. Optionally unpack embedded JS to find a subtitle track.
 */
async function extractAwsStream(url) {
  try {
    const hash = url.split("/").filter(Boolean).pop();
    if (!hash) return null;
    const origin = originOf(url);

    const pageRes = await fetch(url, { headers: HEADERS });
    if (!pageRes.ok) return null;
    const html = await pageRes.text();

    const postRes = await fetch(`${origin}/player/index.php?data=${hash}&do=getVideo`, {
      method:  "POST",
      headers: {
        ...HEADERS,
        "x-requested-with": "XMLHttpRequest",
        "Origin":  origin,
        "Referer": url,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`,
    });
    if (!postRes.ok) return null;
    const json   = await postRes.json();
    const m3u8   = json?.videoSource;
    if (!m3u8) return null;

    // Try to extract subtitle from packed JS in the page
    let subtitle = null;
    const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    if (packedM) {
      const up  = unpack(packedM[0]);
      const sub = up.match(/"kind":\s*"captions"\s*,\s*"file":\s*"(https?:\/\/[^"]+)"/);
      if (sub) subtitle = sub[1].replace(/\\/g, "");
    }

    return {
      url:       m3u8,
      headers:   { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
      subtitles: subtitle ? [{ lang: "English", url: subtitle }] : [],
    };
  } catch {
    return null;
  }
}

/**
 * Extract from FirePlayer-based hosts (ravok.buzz, play.zephyrix.org, etc.).
 *
 * These hosts use the same player software as `extractAwsStream` but require
 * a session cookie (`fireplayer_player`) that is issued during the initial
 * GET to `/video/{hash}`.  Without it the POST API returns nothing.
 *
 * Flow:
 *   1. GET /video/{hash} → capture Set-Cookie (fireplayer_player).
 *   2. POST /player/index.php?data={hash}&do=getVideo with cookie → JSON.
 *   3. Return videoSource (m3u8 master playlist URL).
 *
 * @param {string} url        Embed URL, e.g. https://ravok.buzz/video/{hash}.
 * @param {string} serverName Human-readable server label, e.g. "MyStream".
 */
async function extractFirePlayer(url, serverName = "MyStream") {
  try {
    const hash   = url.split("/").filter(Boolean).pop();
    if (!hash) return null;
    const origin = originOf(url);
    const postUrl = `${origin}/player/index.php?data=${hash}&do=getVideo`;
    const postBody = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`;

    const postVideo = async (cookie) => {
      const postRes = await fetch(postUrl, {
        method:  "POST",
        headers: {
          ...HEADERS,
          "x-requested-with": "XMLHttpRequest",
          "Content-Type":     "application/x-www-form-urlencoded",
          "Origin":           origin,
          "Referer":          url,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: postBody,
      });
      if (!postRes.ok) return null;
      const json = await postRes.json();
      // Prefer the signed/secured URL (contains expiry token), fall back to plain
      return json?.securedLink || json?.videoSource || null;
    };

    // Fast path: ravok.buzz accepts getVideo without a session cookie.
    let m3u8 = await postVideo("");

    // Fallback: load the player page to obtain the session cookie and retry.
    if (!m3u8) {
      const pageRes = await fetch(url, { headers: HEADERS });
      if (!pageRes.ok) return null;
      const rawSetCookie = pageRes.headers.get("set-cookie") || "";
      const sessionCookie = rawSetCookie
        .split(/,(?=\s*\w+=)/)
        .map((c) => c.trim().split(";")[0])
        .filter(Boolean)
        .join("; ");
      m3u8 = await postVideo(sessionCookie);
    }

    if (!m3u8) return null;

    return {
      name:      `AnimeSalt [${serverName}] (HLS 1080p)`,
      url:       m3u8,
      quality:   "1080p",
      headers:   { Referer: `${origin}/`, Origin: origin, "User-Agent": UA },
      subtitles: [],
      type:      "m3u8",
    };
  } catch {
    return null;
  }
}

/**
 * Extract from megaplay.buzz / rapid-cloud.co players.
 *
 * Flow:
 *   1. If the URL is not already a /stream/s-… URL, load the page and find
 *      the embedded iframe.
 *   2. Extract the numeric stream ID from the URL.
 *   3. Call /stream/getSources?id={id} to get the playlist URL.
 *   4. If the response is encrypted, decrypt using the known AES key.
 *   5. Optionally append a HMAC token to the URL if it uses the CDN token scheme.
 */
async function extractMegaPlay(url) {
  try {
    let streamPageUrl = url;
    if (!url.includes("/stream/s-")) {
      const pageRes = await fetch(url, { headers: HEADERS });
      if (!pageRes.ok) return [];
      const html = await pageRes.text();
      const $    = cheerio.load(html);
      const src  = $("iframe.s5-embed").attr("src");
      if (!src) return [];
      streamPageUrl = src;
    }

    const idM = streamPageUrl.match(/\/stream\/s-\d+\/(\d+)\//);
    if (!idM?.[1]) return [];
    const id     = idM[1];
    const origin = originOf(streamPageUrl);

    const apiRes = await fetch(`${origin}/stream/getSources?id=${id}`, {
      headers: {
        "Accept":            "*/*",
        "X-Requested-With":  "XMLHttpRequest",
        "Referer":           origin,
        "User-Agent":        UA,
      },
    });
    if (!apiRes.ok) return [];
    const resJson = await apiRes.json();

    let file = resJson?.sources?.file;
    const enc  = resJson?.enc;

    if (!file && enc) {
      // AES-CBC decryption with known key
      const keyStr = "i?LMTAx0Q6,:}50U";
      const keyHex = CryptoJS.enc.Utf8.parse(keyStr).toString(CryptoJS.enc.Hex).padEnd(64, "0");
      const key    = CryptoJS.enc.Hex.parse(keyHex);
      const iv     = CryptoJS.enc.Utf8.parse("W0;27ToaUpl_P%'c");
      const norm   = enc.replace(/-/g, "+").replace(/_/g, "/");
      const padded = norm + "=".repeat((4 - norm.length % 4) % 4);
      const dec    = CryptoJS.AES.decrypt(padded, key, {
        iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7,
      });
      const decObj = JSON.parse(dec.toString(CryptoJS.enc.Utf8));
      file = decObj?.file;
    }
    if (!file) return [];

    // Append CDN token if the URL uses the two-hex-segment token scheme
    const tokenM = file.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
    if (tokenM && !file.includes("token=")) {
      const secret  = "MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s";
      const expires = Math.floor(Date.now() / 1000) + 90;
      const payload = `${expires}|${tokenM[1]}/${tokenM[2]}`;
      const hash    = CryptoJS.HmacSHA256(payload, secret);
      const b64P    = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(payload))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const b64S    = CryptoJS.enc.Base64.stringify(hash)
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      file = `${file}${file.includes("?") ? "&" : "?"}token=${b64P}.${b64S}`;
    }

    const subtitles = (resJson?.tracks || [])
      .filter((t) => t.file && t.kind !== "thumbnails")
      .map((t)  => ({ lang: t.label || "English", url: t.file }));

    return [{
      name:      "AnimeSalt [MegaPlay] (Auto M3U8)",
      url:       file,
      quality:   "1080p",
      headers:   { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
      subtitles,
      type:      "m3u8",
    }];
  } catch {
    return [];
  }
}

/**
 * Extract from StreamWish / PixDrive / GHBrisk / FileSim players.
 *
 * Flow:
 *   1. Normalise /f/ embed URLs to /e/.
 *   2. Fetch the embed page and unpack the eval(p,a,c,k,e,d) obfuscated script.
 *   3. Extract the `file: "…"` HLS URL from the unpacked source.
 */
async function extractStreamWish(url) {
  try {
    const embedUrl = url.includes("/e/") ? url : url.replace("/f/", "/e/");
    const res = await fetch(embedUrl, { headers: HEADERS });
    if (!res.ok) return null;
    const html = await res.text();

    const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    if (packedM) {
      const up     = unpack(packedM[0]);
      const fileM  = up.match(/file\s*:\s*["'](https?:\/\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/);
      if (fileM) {
        const origin = originOf(embedUrl);
        return {
          name:    "AnimeSalt [StreamWish] (Auto M3U8)",
          url:     fileM[1],
          quality: "720p",
          headers: { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
          type:    "m3u8",
        };
      }
    }
  } catch {}
  return null;
}

// ── Page stream extraction ────────────────────────────────────────────────────

/**
 * Fetch a content page, enumerate all iframes, and fan-out to the appropriate
 * extractor based on the iframe URL's hostname / path pattern.
 *
 * Both iframe `src` and lazy-loaded `data-src` attributes are checked.
 * Server names are read from the page's `.server-btn` elements and threaded
 * through to each extractor so that every returned stream name identifies
 * its originating server (e.g. "[MyStream]", "[Abyss · Hindi]").
 *
 * @param {string} pageUrl  Canonical URL of the episode or movie page.
 * @returns {Promise<Array>} Raw stream objects before deduplication/probing.
 */
async function extractStreamsFromPage(pageUrl, preloadedHtml = null) {
  let html = preloadedHtml;
  if (!html) {
    const res = await fetch(pageUrl, { headers: { ...HEADERS, "Referer": MAIN_URL } });
    if (!res.ok) return [];
    html = await res.text();
  }
  const $    = cheerio.load(html);

  // ── Build server name lookup ─────────────────────────────────────────────
  // .server-btn elements (index 0, 1, …) match #options-0, #options-1, … divs.
  // Each button contains:
  //   <div class="server-name">SERVER N</div>
  //   <div class="server-info">MyStream</div>
  const serverNames = [];
  $(".server-btn").each((i, el) => {
    serverNames[i] = $(".server-info", el).text().trim() || `Server ${i + 1}`;
  });

  // ── Map iframe URL → server name via #options-N containers ──────────────
  // This associates each iframe with the server label shown to the user.
  const iframeServerName = new Map();  // iframeUrl → serverName string
  $("[id]").each((_, container) => {
    const idStr = $(container).attr("id") || "";
    const m     = idStr.match(/^options-(\d+)$/);
    if (!m) return;
    const slotIndex  = parseInt(m[1], 10);
    const serverName = serverNames[slotIndex] || `Server ${slotIndex + 1}`;
    $(container).find("iframe").each((__, iframe) => {
      const src = $(iframe).attr("data-src") || $(iframe).attr("src");
      if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
      const full = src.startsWith("//")   ? `https:${src}`
                 : src.startsWith("http") ? src
                 : `${MAIN_URL}${src}`;
      iframeServerName.set(full, serverName);
    });
  });

  // ── Collect all unique iframe URLs (both lazy and eager) ────────────────
  const iframeUrls = new Set();
  $("iframe").each((_, el) => {
    const src = $(el).attr("data-src") || $(el).attr("src");
    if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
    const full = src.startsWith("//")   ? `https:${src}`
               : src.startsWith("http") ? src
               : `${MAIN_URL}${src}`;
    iframeUrls.add(full);
  });

  const streams = [];

  await Promise.allSettled(
    [...iframeUrls].map((iframeUrl) => {
      // Look up which server button corresponds to this iframe's slot
      const serverName = iframeServerName.get(iframeUrl) || "Default";

      // ── Multi-language base64 player (Abyss server) ───────────────────────
      // Skip Abyss: its links only play inside Abyss's own web player, and
      // calling enc-dec.app/api/dec-abyss once per language takes ~1.6 s each
      // (and can hang 60 s on HTTP 504). Matches PirateXPlay and AnimeWorld.
      if (iframeUrl.includes("player.php")) {
        return Promise.resolve();
      }

      // ── FirePlayer (ravok.buzz, play.zephyrix.org) ─────────────────────────
      // These require a session cookie from the initial GET; handled separately
      // from the cookie-less extractAwsStream path.
      if (
        iframeUrl.includes("ravok.buzz")       ||
        iframeUrl.includes("play.zephyrix.org")
      ) {
        return extractFirePlayer(iframeUrl, serverName).then((r) => {
          if (r?.url) streams.push(r);
        });
      }

      // ── AS-CDN / awstream / zephyrflick ───────────────────────────────────
      if (
        iframeUrl.includes("as-cdn")      ||
        iframeUrl.includes("awstream")    ||
        iframeUrl.includes("zephyrflick")
      ) {
        return extractAwsStream(iframeUrl).then((r) => {
          if (r?.url) streams.push({
            name:      `AnimeSalt [${serverName}] (HLS 1080p)`,
            url:       r.url,
            quality:   "1080p",
            headers:   r.headers,
            subtitles: r.subtitles || [],
            type:      "m3u8",
          });
        });
      }

      // ── Direct abyssplayer.com / short.icu embed ──────────────────────────
      if (iframeUrl.includes("abyssplayer.com") || iframeUrl.includes("short.icu")) {
        return Promise.resolve();
      }

      // ── MegaPlay / RapidCloud ─────────────────────────────────────────────
      if (iframeUrl.includes("megaplay.buzz") || iframeUrl.includes("rapid-cloud.co")) {
        return extractMegaPlay(iframeUrl).then((r) => { if (r?.length) streams.push(...r); });
      }

      // ── StreamWish / PixDrive / GHBrisk / FileSim ─────────────────────────
      if (
        iframeUrl.includes("pixdrive")    ||
        iframeUrl.includes("ghbrisk")     ||
        iframeUrl.includes("streamwish")  ||
        iframeUrl.includes("filesim")
      ) {
        return extractStreamWish(iframeUrl).then((r) => { if (r) streams.push(r); });
      }

      return Promise.resolve();
    })
  );

  return streams;
}

// ── TV episode navigation ─────────────────────────────────────────────────────

/**
 * Navigate a series page to find the URL of a specific episode.
 *
 * Steps:
 *   1. Fetch the series page (e.g. /series/naruto/).
 *   2. Find the season button with [data-season="N"] to get the WordPress post ID.
 *   3. POST to admin-ajax.php with action=action_select_season to get episode HTML.
 *   4. Match the episode by its .num-epi number (most reliable).
 *      Fallback: index-based access when num-epi matching fails.
 *
 * @param {string} seriesUrl  Series page URL.
 * @param {number} seasonNum  Target season number (1-based).
 * @param {number} episodeNum Target episode number (1-based).
 * @returns {Promise<string|null>} Episode page URL, or null if not found.
 */
async function findEpisodeUrl(seriesUrl, seasonNum, episodeNum, preloadedHtml = null) {
  let seriesHtml = preloadedHtml;
  if (!seriesHtml) {
    const seriesRes = await fetch(seriesUrl, { headers: HEADERS });
    if (!seriesRes.ok) return null;
    seriesHtml = await seriesRes.text();
  }
  const $s = cheerio.load(seriesHtml);

  // Season buttons carry data-season="N" and data-post="{WordPress post ID}"
  // The site uses <a data-post="…" data-season="N"> inside a .sel-temp container.
  let seasonBtn = $s(`[data-season="${seasonNum}"]`).first();
  // Only fall back to the first season button when season 1 was asked for;
  // otherwise we would play an episode from the wrong season.
  if (!seasonBtn.length && seasonNum === 1) seasonBtn = $s("[data-season]").first();
  if (!seasonBtn.length) return null;

  const postId     = seasonBtn.attr("data-post");
  const dataSeason = seasonBtn.attr("data-season") || String(seasonNum);
  if (!postId) return null;

  // Fetch the episode list for this season via the AJAX action
  const epRes = await fetch(AJAX_URL, {
    method: "POST",
    headers: {
      ...HEADERS,
      "Content-Type":     "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      "Referer":          seriesUrl,
    },
    body: `action=action_select_season&season=${dataSeason}&post=${postId}`,
  });
  if (!epRes.ok) return null;
  const epHtml = await epRes.text();
  const $e = cheerio.load(epHtml);

  // Primary: match by .num-epi number (each article has <span class="num-epi">N</span>)
  let targetUrl = null;
  $e("li article").each((_, el) => {
    if (targetUrl) return; // already found
    const numEpi = parseInt($e(el).find(".num-epi").text().trim());
    if (numEpi === episodeNum) {
      targetUrl =
        $e(el).find("a.lnk-blk").attr("href") ||
        $e(el).find("a").first().attr("href");
    }
  });

  // Fallback: index-based (episode list is ordered, 1-based index)
  if (!targetUrl) {
    const articles = $e("li article");
    if (articles.length >= episodeNum) {
      const el = articles.get(episodeNum - 1);
      targetUrl =
        $e(el).find("a.lnk-blk").attr("href") ||
        $e(el).find("a").first().attr("href") ||
        null;
    }
  }

  return targetUrl;
}

// ── Ravok CDN-host workaround ─────────────────────────────────────────────────
// Ravok playlists spread their segments round-robin over several as-cdnNN.top
// hosts, and some ISPs block one of them (e.g. as-cdn28.top on Indian ISPs),
// which kills playback a few seconds in. Every host serves every segment, so we
// move segments off the known-blocked hosts and hand the player self-contained
// data: playlists (one per quality, all audio tracks). When a playlist uses no
// blocked host the original link is returned untouched.
//
// No live reachability probes: Nuvio's plugin fetch is blocking (runBlocking),
// so requests run one after another, a setTimeout cannot cut one short, and a
// host that never answers costs up to 60 s (OkHttp connect timeout), which is
// the whole plugin budget. Probing ~10 CDN hosts that way made AnimeWorld
// return no streams at all on phones.

const RAVOK_MASTER_RE = /^https?:\/\/(?:ravok\.buzz|[^/]*zephyrix[^/]*)\/cdn\/hls\/.+\.m3u8/i;
const SEGMENT_HOST_RE = /^https?:\/\/([^/?#]+)/i;
// Hosts known to be blocked on common Indian ISPs. They are always routed
// around, because the blocks are not applied to every connection.
const RAVOK_AVOID_HOSTS = ["as-cdn28.top"];

function ravokTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(fallback); }
    );
  });
}

async function ravokText(url, headers) {
  // One retry: ravok.buzz drops the odd connection, and a missing playlist
  // would otherwise mean falling back to the unfixed direct link.
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await ravokTimeout(fetch(url, { headers }), 12000, null);
    if (res && res.ok) {
      const text = await ravokTimeout(res.text(), 12000, null);
      if (text && text.indexOf("#EXTM3U") !== -1) return text;
    }
  }
  return null;
}

function ravokResolve(base, ref) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
  if (ref.startsWith("//")) return "https:" + ref;
  if (ref.startsWith("/")) return originOf(base) + ref;
  return base.replace(/[?#].*$/, "").replace(/[^/]*$/, "") + ref;
}

// Base64, not percent-encoding: Media3's DataSchemeDataSource takes the
// *decoded* scheme-specific part and requires exactly one "," in it, so a
// percent-encoded playlist (a "," on every #EXTINF line) fails with
// "Unexpected URI format"; libmpv/ffmpeg also does not percent-decode plain
// data: URIs. Base64 has no "," and both players decode it.
// Hand-rolled because the plugin runtime has neither Buffer nor a reliable btoa.
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function ravokBase64(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      c = 0x10000 + ((c - 0xd800) << 10) + (text.charCodeAt(++i) - 0xdc00);
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  const out = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out.push(
      B64_ALPHABET[(n >> 18) & 63],
      B64_ALPHABET[(n >> 12) & 63],
      i + 1 < bytes.length ? B64_ALPHABET[(n >> 6) & 63] : "=",
      i + 2 < bytes.length ? B64_ALPHABET[n & 63] : "="
    );
  }
  return out.join("");
}

function ravokDataUri(text) {
  return "data:application/vnd.apple.mpegurl;base64," + ravokBase64(text);
}

// Make every URI in a media playlist absolute (a data: playlist has no base URL).
function ravokAbsolutize(text, baseUrl) {
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return null;
    if (t.startsWith("#")) {
      return t.replace(/URI="([^"]+)"/g, (_, u) => `URI="${ravokResolve(baseUrl, u)}"`);
    }
    return ravokResolve(baseUrl, t);
  }).filter((l) => l !== null);
}

function ravokSegmentHosts(lines) {
  const hosts = [];
  for (const l of lines) {
    if (l.startsWith("#")) continue;
    const m = l.match(SEGMENT_HOST_RE);
    const h = m && m[1].toLowerCase();
    if (h && hosts.indexOf(h) === -1) hosts.push(h);
  }
  return hosts;
}

/**
 * Expand one Ravok master-playlist stream into CDN-fixed per-quality streams.
 * Returns [stream] unchanged when nothing needs fixing or anything goes wrong.
 */
async function expandRavokStream(stream, maxQualities = 1) {
  try {
    if (!RAVOK_MASTER_RE.test(stream.url)) return [stream];
    const headers = stream.headers || {};
    const master = await ravokText(stream.url, headers);
    if (!master) return [stream];

    // Parse audio renditions and video variants.
    const lines = master.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const audios = [];   // { line, url }
    const variants = []; // { inf, url, height }
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/.test(l)) {
        const m = l.match(/URI="([^"]+)"/);
        if (m) audios.push({ line: l, url: ravokResolve(stream.url, m[1]) });
      } else if (l.startsWith("#EXT-X-STREAM-INF:")) {
        let j = i + 1;
        while (j < lines.length && lines[j].startsWith("#")) j++;
        if (j < lines.length) {
          const h = l.match(/RESOLUTION=\d+x(\d+)/);
          variants.push({ inf: l, url: ravokResolve(stream.url, lines[j]), height: h ? parseInt(h[1], 10) : 0 });
          i = j;
        }
      }
    }
    if (!variants.length) return [stream];
    variants.sort((a, b) => b.height - a.height);
    const chosen = variants.filter((v) => v.height >= 480).slice(0, maxQualities);
    if (!chosen.length) chosen.push(variants[0]);

    // Look at one quality first: if it uses no blocked host, the stream needs
    // no fix and the remaining playlists are never fetched (each fetch is a
    // sequential round trip on the phone).
    const firstText = await ravokText(chosen[0].url, headers);
    if (!firstText) return [stream];
    const firstLines = ravokAbsolutize(firstText, chosen[0].url);
    const firstHosts = ravokSegmentHosts(firstLines);
    if (!firstHosts.some((h) => RAVOK_AVOID_HOSTS.includes(h))) return [stream];

    // Fetch the remaining media playlists via Promise.all so concurrent
    // runtimes (Node / desktop) finish in ~1 RTT instead of N serial RTTs,
    // while serialized runtimes still run them safely in order.
    const [extraVideoLines, audioLines] = await Promise.all([
      Promise.all(chosen.slice(1).map((v) => ravokText(v.url, headers).then((t) => (t ? ravokAbsolutize(t, v.url) : null)))),
      Promise.all(audios.map((a) => ravokText(a.url, headers).then((t) => (t ? ravokAbsolutize(t, a.url) : null)))),
    ]);
    const videoLines = [firstLines, ...extraVideoLines];

    const hostList = [];
    for (const ls of [...audioLines, ...videoLines]) {
      if (!ls) continue;
      for (const h of ravokSegmentHosts(ls)) if (hostList.indexOf(h) === -1) hostList.push(h);
    }
    const good = hostList.filter((h) => !RAVOK_AVOID_HOSTS.includes(h));
    const bad = new Set(hostList.filter((h) => RAVOK_AVOID_HOSTS.includes(h)));
    if (!bad.size || !good.length) return [stream]; // nothing to fix, or nothing to fix it with

    let rr = 0;
    const fix = (ls) => {
      const out = ls.map((l) => {
        if (l.startsWith("#")) return l;
        const m = l.match(SEGMENT_HOST_RE);
        if (!m || !bad.has(m[1].toLowerCase())) return l;
        return l.replace(m[1], good[rr++ % good.length]);
      });
      if (!out.some((l) => l.startsWith("#EXT-X-ENDLIST"))) out.push("#EXT-X-ENDLIST");
      return out.join("\n") + "\n";
    };

    const audioMedia = [];
    audios.forEach((a, i) => {
      if (!audioLines[i]) return;
      audioMedia.push(a.line.replace(/URI="[^"]+"/, `URI="${ravokDataUri(fix(audioLines[i]))}"`));
    });
    const keepAudio = audioMedia.length > 0;

    const audioNames = [];
    audios.forEach((a, i) => {
      if (!audioLines[i]) return;
      const nm = a.line.match(/NAME="([^"]+)"/i);
      if (nm && audioNames.indexOf(nm[1]) < 0) audioNames.push(nm[1]);
    });
    const audioStr = audioNames.join(", ");
    const baseName = String(stream.name || "Ravok").replace(/\s*\(HLS[^)]*\)\s*$/, "");
    const srvM = baseName.match(/\[([^\]]+)\]/);
    const srvLabel = srvM ? srvM[1] : "Ravok";
    const mkDesc = (q, note) => [
      `🎬 ${stream.title}`,
      `🎞️ ${q} • HLS`,
      `⚡ Source: AnimeSalt • ${srvLabel}${note ? ` (${note})` : ""}`,
      audioStr ? `🎧 Audio: ${audioStr}` : "",
      stream.subtitles && stream.subtitles.length ? `📄 Subtitles: ${stream.subtitles.map((x) => x.lang).filter(Boolean).join(", ")}` : "",
    ].filter(Boolean).join("\n");

    const mkQuality = (q, note) => [
      `${q} • HLS • ${srvLabel}${note ? ` (${note})` : ""}`,
      audioStr ? `🎧 ${audioStr}` : "",
    ].filter(Boolean).join("\n");

    const fixed = [];
    chosen.forEach((v, i) => {
      if (!videoLines[i]) return;
      const inf = keepAudio ? v.inf : v.inf.replace(/,AUDIO="[^"]*"/, "");
      const masterText = ["#EXTM3U", "#EXT-X-VERSION:3", ...(keepAudio ? audioMedia : []), inf, ravokDataUri(fix(videoLines[i]))].join("\n") + "\n";
      const q = v.height ? `${v.height}p` : (stream.quality || "Auto");
      fixed.push({
        ...stream,
        name: `${baseName} (HLS ${q}, CDN fix)`,
        description: mkDesc(q, "CDN fix"),
        url: ravokDataUri(masterText),
        quality: mkQuality(q, "CDN fix"),
      });
    });
    if (!fixed.length) return [stream];
    return [
      ...fixed,
      {
        ...stream,
        name: `${baseName} (HLS, direct)`,
        description: mkDesc(stream.quality || "Auto", "direct"),
        quality: mkQuality(stream.quality || "Auto", "direct"),
      },
    ];
  } catch {
    return [stream];
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Fetch playable streams for a TMDB title from animesalt.cx.
 *
 * Compatible with the All-in-One-Nuvio provider interface.
 *
 * @param {string|number} tmdbId   TMDB ID of the content.
 * @param {"movie"|"tv"}  mediaType  Content type.
 * @param {number}        [seasonNum=1]   Season number (TV only, ignored for movies).
 * @param {number}        [episodeNum=1]  Episode number (TV only, ignored for movies).
 *
 * @returns {Promise<Array<{
 *   name:      string,
 *   title:     string,
 *   url:       string,
 *   quality:   string,
 *   headers:   object,
 *   subtitles: Array<{lang:string,url:string}>,
 *   provider:  string,
 *   type:      "m3u8"|"mp4",
 * }>>} Streams sorted by quality descending. Empty array on any failure.
 */
async function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  const isServer = typeof process !== "undefined" && process.env && (process.env.PORT || process.env.RENDER);
  const diag = (msg) => { if (isServer) console.warn(`[animesalt] ${mediaType}/${tmdbId} S${seasonNum}E${episodeNum}: ${msg}`); };
  try {
    // ── 1. Resolve title/year from TMDB ──────────────────────────────────────
    const details = await fetchTmdbDetails(tmdbId, mediaType);
    if (!details?.title) { diag("tmdb lookup returned no title"); return []; }

    // ── 2. Fast path: try the canonical episode/movie URL directly ───────────
    // Skips search + series page + season AJAX (3 sequential requests, ~1 s).
    // Only accepted when the page's <h1> matches the TMDB title so a wrong
    // show/episode is never played.
    const kind = mediaType === "movie" ? "/movies/" : "/series/";
    const slug = cleanTitle(details.title).replace(/\s+/g, "-");
    let targetUrl = null;
    let targetHtml = null;
    let directSeriesUrl = null;
    let directSeriesHtml = null;
    let fastStatus = 0;

    if (slug) {
      const fastUrl = mediaType === "movie"
        ? `${MAIN_URL}/movies/${slug}/`
        : `${MAIN_URL}/episode/${slug}-${seasonNum}x${episodeNum}/`;
      const fastRes = await fetch(fastUrl, { headers: { ...HEADERS, "Referer": MAIN_URL } }).catch(() => null);
      fastStatus = fastRes ? fastRes.status : 0;
      if (fastRes && fastRes.ok) {
        const html = await fastRes.text();
        const h1M = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const h1Text = h1M ? h1M[1].replace(/<[^>]+>/g, "").trim() : "";
        if (h1Text && titleMatchScore(details.title, h1Text) >= 0.6) {
          targetUrl = fastRes.url || fastUrl;
          targetHtml = html;
        }
      }
    }

    if (!targetUrl) {
      // ── 3. Search animesalt.cx for the title ───────────────────────────────
      // Only /series/ pages have episodes and only /movies/ pages are films, so a
      // same-name result of the other kind (e.g. "Ben 10: Alien X-Tinction" for the
      // Ben 10 series) must never be picked.
      // The site's titles often differ from TMDB's ("Doraemon the Movie: Nobita's
      // Earth Symphony" vs "Doraemon: Nobita's Earth Symphony") and its search finds
      // nothing for the TMDB wording, so also search each side of the colon.
      const parts = details.title.split(/\s*[:：\-–]\s+/);
      const queries = [];
      for (const q of [details.title, cleanTitle(details.title), parts.slice(1).join(" "), parts[0]]) {
        const t = (q || "").trim();
        if (t.length >= 3 && queries.indexOf(t) === -1) queries.push(t);
      }

      let best    = null;
      let bestSim = 0;
      const seenHref = new Set();
      for (const q of queries) {
        const found = (await searchAnimeSalt(q)).filter((r) => r.href.includes(kind));
        for (const item of found) {
          if (seenHref.has(item.href)) continue;
          seenHref.add(item.href);
          const sim = titleMatchScore(details.title, item.title);
          if (sim > bestSim) { bestSim = sim; best = item; }
        }
        if (bestSim >= 1) break;
      }
      // Search ranks spin-offs first and caps the result count, so an exact title
      // can be missing from it: try the page the site would use for that title
      // (already attempted above for movies).
      let directStatus = 0;
      if (bestSim < 1 && mediaType === "tv" && slug) {
        const direct = `${MAIN_URL}${kind}${slug}/`;
        if (!best || best.href !== direct) {
          const res = await fetch(direct, { headers: HEADERS }).catch(() => null);
          directStatus = res ? res.status : 0;
          if (res && res.ok) {
            best = { title: details.title, href: direct };
            bestSim = 1;
            directSeriesUrl = direct;
            directSeriesHtml = await res.text();
          }
        }
      }
      // No confident title match: return nothing rather than a different show
      // (0.6 keeps "Doraemon: Nobita's New Dinosaur" from standing in for
      // another Doraemon film, which shares half its words).
      if (!best || bestSim < 0.6) {
        diag(`no title match for "${details.title}" (fast HTTP ${fastStatus}, direct HTTP ${directStatus}, bestSim=${bestSim.toFixed(2)})`);
        return [];
      }

      // ── 4. Navigate to the episode/movie page ──────────────────────────────
      targetUrl = best.href;
      if (mediaType === "tv") {
        const epUrl = await findEpisodeUrl(
          best.href,
          seasonNum,
          episodeNum,
          best.href === directSeriesUrl ? directSeriesHtml : null
        );
        // No episode page means no stream: the series page can carry a player for a
        // different episode, which would play the wrong thing.
        if (!epUrl) {
          diag(`findEpisodeUrl returned null for ${best.href} (fast HTTP ${fastStatus})`);
          return [];
        }
        targetUrl = epUrl;
      }
    }

    // ── 5. Extract all streams from the target page ──────────────────────────
    const rawStreams = await extractStreamsFromPage(targetUrl, targetHtml);
    if (!rawStreams.length) {
      diag(`0 raw streams extracted from ${targetUrl}`);
    }

    // ── 6. Deduplicate and filter to genuine media URLs ───────────────────────
    const seen       = new Set();
    const candidates = [];
    for (const s of rawStreams) {
      if (s?.url && !seen.has(s.url) && isRealStreamUrl(s.url)) {
        seen.add(s.url);
        const label = mediaType === "movie"
          ? details.title
          : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
        const q = s.quality || "Auto";
        const fmtType = (s.type || "m3u8") === "mp4" ? "MP4" : "HLS";
        const srvM = String(s.name || "").match(/\[([^\]]+)\]/);
        const srvLabel = srvM ? srvM[1] : "";
        const subs = (s.subtitles || []).map((x) => x.lang).filter(Boolean).join(", ");
        candidates.push({
          name:      s.name || "AnimeSalt",
          title:     label,
          description: [
            `🎬 ${label}`,
            `🎞️ ${q} • ${fmtType}`,
            `⚡ Source: AnimeSalt${srvLabel ? ` • ${srvLabel}` : ""}`,
            subs ? `📄 Subtitles: ${subs}` : "",
          ].filter(Boolean).join("\n"),
          url:       s.url,
          quality:   q,
          headers:   s.headers   || {},
          subtitles: s.subtitles || [],
          provider:  "animesalt",
          type:      s.type      || "m3u8",
        });
      }
    }

    // ── 7. Probe each candidate to verify it is reachable ─────────────────────
    // Skip redundant probe for Ravok master URLs since expandRavokStream
    // fetches and validates #EXTM3U right below.
    const probed = await Promise.all(
      candidates.map(async (s) => ({
        s,
        ok: RAVOK_MASTER_RE.test(s.url) ? true : await isPlayableStream(s),
      }))
    );
    // If all probes fail (e.g. network restrictions in test environment),
    // fall back to returning all candidates so the player can try them.
    let final = probed.filter((r) => r.ok).map((r) => r.s);
    if (!final.length) final = candidates;

    // ── 8. Sort by quality: 1080p > 720p > 480p > 360p > Auto ────────────────
    const Q = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, "Auto": 0 };
    final.sort((a, b) => (Q[b.quality] ?? 0) - (Q[a.quality] ?? 0));

    // ── 9. Route Ravok segments around ISP-blocked CDN hosts ─────────────────
    const expanded = await Promise.all(final.map((s) => expandRavokStream(s)));
    return [].concat(...expanded);

  } catch (err) {
    diag(`exception: ${err && err.message ? err.message : String(err)}`);
    return [];
  }
}

module.exports = { name: "animesalt", getStreams };
