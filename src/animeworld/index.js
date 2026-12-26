/**
 * animeworld.js
 *
 * Nuvio provider for watchanimeworld.one (AnimeWorld India).
 * Same WordPress/torofilm theme and Zephyrix player as animesalt.cx, so the
 * extractors and the as-cdn host workaround are shared with animesalt.js.
 *
 *   Search  : GET  /?s={query}                         -> <article> cards
 *   Seasons : HTML /series/{slug}/                     -> [data-season][data-post]
 *   Episodes: POST /wp-admin/admin-ajax.php action=action_select_season
 *             (.num-epi is "SxE"; some shows number episodes absolutely, e.g. 2x58)
 *   Player  : iframe play.zephyrix.org/video/{hash}    -> /player/index.php?do=getVideo
 *             (the /dub-player/ Abyss iframe is skipped: its links only play in Abyss's web player)
 */

"use strict";

const cheerio = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

// RN/Hermes-safe URL helpers (new URL().origin / searchParams are unavailable there)
function originOf(u) { const m = String(u).match(/^(https?:[/][/][^/?#]+)/i); return m ? m[1] : ""; }
function queryParam(u, k) { const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)")); return m ? decodeURIComponent(m[1]) : null; }

// ── Constants ─────────────────────────────────────────────────────────────────

const MAIN_URL   = "https://watchanimeworld.one";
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

function cleanTitle(str) {
  return (str || "")
    .toLowerCase()
    .replace(/[-_–—/:]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
    lc.includes("watchanimeworld.one") || lc.includes("youtube.com") ||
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
    const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`;
    const res = await tmdbFetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      title: mediaType === "movie"
        ? (d.title || d.original_title || "")
        : (d.name  || d.original_name  || ""),
      year:   parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null,
      imdbId: d.external_ids?.imdb_id || null,
      // episode count per regular season, for shows the site numbers absolutely
      seasonCounts: (d.seasons || []).filter((x) => x.season_number > 0)
        .reduce((m, x) => { m[x.season_number] = x.episode_count || 0; return m; }, {}),
    };
  } catch {
    return null;
  }
}

// ── AnimeWorld search ─────────────────────────────────────────────────────────

/**
 * Full-text search using the torofilm_infinite_scroll AJAX action.
 * Returns [{ title, href }] – the href is the canonical content page URL.
 *
 * Endpoint: POST /wp-admin/admin-ajax.php
 * Body:     action=torofilm_infinite_scroll&page=1&per_page=40
 *           &query_type=search&query_args[s]={query}
 * Response: { success: true, data: { content: "<HTML articles>" } }
 */
async function searchAnimeWorld(query) {
  try {
    const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.animeworld;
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
    const res = await fetch(`${MAIN_URL}/?s=${encodeURIComponent(query)}`, {
      headers: { ...HEADERS, "Referer": `${MAIN_URL}/` },
    });
    if (!res.ok) return [];
    const $ = cheerio.load(await res.text());
    const results = [];
    $("article").each((_, el) => {
      const title = $(el).find("header h2").text().trim() || $(el).find("h2").text().trim();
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
          name:    `AnimeWorld [${serverName} \xB7 ${langName}] (${codec} ${quality})`,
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

    // Step 1: load the player page to obtain the session cookie
    // (Zephyrix answers 404 unless the embed is requested from the site)
    const pageRes = await fetch(url, { headers: { ...HEADERS, Referer: `${MAIN_URL}/` } });
    if (!pageRes.ok) return null;

    // Extract Set-Cookie (name=value pairs only; drop Expires/Path/etc.)
    const rawSetCookie = pageRes.headers.get("set-cookie") || "";
    const sessionCookie = rawSetCookie
      .split(/,(?=\s*\w+=)/)          // split on commas that start a new cookie
      .map((c) => c.trim().split(";")[0])
      .filter(Boolean)
      .join("; ");

    // Step 2: call the getVideo API
    const postRes = await fetch(
      `${origin}/player/index.php?data=${hash}&do=getVideo`,
      {
        method:  "POST",
        headers: {
          ...HEADERS,
          "x-requested-with": "XMLHttpRequest",
          "Content-Type":     "application/x-www-form-urlencoded",
          "Origin":           origin,
          "Referer":          url,
          ...(sessionCookie ? { Cookie: sessionCookie } : {}),
        },
        body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`,
      }
    );
    if (!postRes.ok) return null;
    const json = await postRes.json();

    // Prefer the signed/secured URL (contains expiry token), fall back to plain
    const m3u8 = json?.securedLink || json?.videoSource;
    if (!m3u8) return null;

    return {
      name:      `AnimeWorld [${serverName}] (HLS 1080p)`,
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
      name:      "AnimeWorld [MegaPlay] (Auto M3U8)",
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
          name:    "AnimeWorld [StreamWish] (Auto M3U8)",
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
async function extractStreamsFromPage(pageUrl) {
  const res = await fetch(pageUrl, { headers: { ...HEADERS, "Referer": MAIN_URL } });
  if (!res.ok) return [];
  const html = await res.text();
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
      // Matches both /plyr/player.php and /multi-lang-plyr/player.php
      if (iframeUrl.includes("player.php")) {
        try {
          const dataParam = queryParam(iframeUrl, "data");
          if (dataParam) {
            return extractMultiLang(dataParam, serverName).then((r) => {
              if (r?.length) streams.push(...r);
            });
          }
        } catch {}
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
            name:      `AnimeWorld [${serverName}] (HLS 1080p)`,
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
        return extractAbyss(iframeUrl, "Default", serverName).then((r) => {
          if (r?.length) streams.push(...r);
        });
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
async function fetchSeasonEpisodes(seriesUrl, postId, season) {
  const epRes = await fetch(AJAX_URL, {
    method: "POST",
    headers: {
      ...HEADERS,
      "Content-Type":     "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      "Referer":          seriesUrl,
    },
    body: `action=action_select_season&season=${season}&post=${postId}`,
  });
  if (!epRes.ok) return [];
  const $e = cheerio.load(await epRes.text());
  const eps = [];
  $e("li article").each((_, el) => {
    // .num-epi reads "SxE"
    const m    = $e(el).find(".num-epi").text().trim().match(/(\d+)\s*$/);
    const href = $e(el).find("a.lnk-blk").attr("href") || $e(el).find("a").first().attr("href");
    if (href) eps.push({ n: m ? parseInt(m[1], 10) : NaN, href });
  });
  return eps;
}

/**
 * Episode page URL for a TMDB season/episode.
 * Most shows number episodes 1..N per season. Some (Naruto) number straight
 * through and split seasons differently from TMDB (site S1 = 1-57, TMDB S1 =
 * 1-52), so for those the TMDB episode is turned into an absolute number and
 * looked up across the site's seasons.
 */
async function findEpisodeUrl(seriesUrl, seasonNum, episodeNum, seasonCounts) {
  const seriesRes = await fetch(seriesUrl, { headers: HEADERS });
  if (!seriesRes.ok) return null;
  const $s = cheerio.load(await seriesRes.text());
  const seasons = [];
  $s("[data-season][data-post]").each((_, el) => {
    const n = parseInt($s(el).attr("data-season"), 10);
    if (n && !seasons.some((x) => x.n === n)) seasons.push({ n, post: $s(el).attr("data-post") });
  });
  if (!seasons.length) return null;
  seasons.sort((x, y) => x.n - y.n);

  const target = seasons.find((x) => x.n === seasonNum);
  if (target) {
    const eps = await fetchSeasonEpisodes(seriesUrl, target.post, target.n);
    if (eps.some((e) => e.n === 1)) {
      const hit = eps.find((e) => e.n === episodeNum);
      if (hit) return hit.href;
      return null;
    }
  }

  // Absolute numbering: TMDB season/episode -> overall episode number
  let abs = episodeNum;
  for (let k = 1; k < seasonNum; k++) {
    if (!seasonCounts || !seasonCounts[k]) return null;
    abs += seasonCounts[k];
  }
  for (const sn of seasons) {
    const eps = await fetchSeasonEpisodes(seriesUrl, sn.post, sn.n);
    if (!eps.length) continue;
    if (sn.n > 1 && eps.some((e) => e.n === 1)) return null; // per-season numbering after all
    const hit = eps.find((e) => e.n === abs);
    if (hit) return hit.href;
    const max = Math.max(...eps.map((e) => e.n).filter((n) => n === n));
    if (max >= abs) return null;
  }
  return null;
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
async function expandRavokStream(stream, maxQualities = 3) {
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

    // Fetch the other media playlists we need (in order: the runtime would
    // serialize a Promise.all anyway).
    const videoLines = [firstLines];
    for (let i = 1; i < chosen.length; i++) {
      const t = await ravokText(chosen[i].url, headers);
      videoLines.push(t ? ravokAbsolutize(t, chosen[i].url) : null);
    }
    const audioLines = [];
    for (const a of audios) {
      const t = await ravokText(a.url, headers);
      audioLines.push(t ? ravokAbsolutize(t, a.url) : null);
    }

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
      `⚡ Source: AnimeWorld • ${srvLabel}${note ? ` (${note})` : ""}`,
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
 * Fetch playable streams for a TMDB title from watchanimeworld.one.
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
  try {
    // ── 1. Resolve title/year from TMDB ──────────────────────────────────────
    const details = await fetchTmdbDetails(tmdbId, mediaType);
    if (!details?.title) return [];

    // ── 2. Search watchanimeworld.one for the title ─────────────────────────────────
    // Only /series/ pages have episodes and only /movies/ pages are films, so a
    // same-name result of the other kind (e.g. "Ben 10: Alien X-Tinction" for the
    // Ben 10 series) must never be picked.
    const kind = mediaType === "movie" ? "/movies/" : "/series/";
    let results = (await searchAnimeWorld(details.title)).filter((r) => r.href.includes(kind));
    if (!results.length) {
      // Retry with cleaned title (removes punctuation that might confuse search)
      const alt = cleanTitle(details.title);
      if (alt && alt !== details.title.toLowerCase()) {
        results = (await searchAnimeWorld(alt)).filter((r) => r.href.includes(kind));
      }
    }

    // ── 3. Pick the best-matching result ─────────────────────────────────────
    let best    = null;
    let bestSim = 0;
    for (const item of results) {
      const sim = titleSimilarity(details.title, item.title);
      if (sim > bestSim) { bestSim = sim; best = item; }
    }
    // Search ranks spin-offs first and caps the result count, so an exact title
    // can be missing from it: try the page the site would use for that title.
    if (bestSim < 1) {
      const slug = cleanTitle(details.title).replace(/\s+/g, "-");
      const direct = `${MAIN_URL}${kind}${slug}/`;
      if (slug && (!best || best.href !== direct)) {
        const res = await fetch(direct, { headers: HEADERS }).catch(() => null);
        if (res && res.ok) { best = { title: details.title, href: direct }; bestSim = 1; }
      }
    }
    // No confident title match: return nothing rather than a different show
    if (!best || bestSim < 0.5) return [];

    // ── 4. Navigate to the episode/movie page ─────────────────────────────────
    let targetUrl = best.href;
    if (mediaType === "tv") {
      const epUrl = await findEpisodeUrl(best.href, seasonNum, episodeNum, details.seasonCounts);
      // No episode page means no stream: the series page can carry a player for a
      // different episode, which would play the wrong thing.
      if (!epUrl) return [];
      targetUrl = epUrl;
    }

    // ── 5. Extract all streams from the target page ──────────────────────────
    const rawStreams = await extractStreamsFromPage(targetUrl);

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
          name:      s.name || "AnimeWorld",
          title:     label,
          description: [
            `🎬 ${label}`,
            `🎞️ ${q} • ${fmtType}`,
            `⚡ Source: AnimeWorld${srvLabel ? ` • ${srvLabel}` : ""}`,
            subs ? `📄 Subtitles: ${subs}` : "",
          ].filter(Boolean).join("\n"),
          url:       s.url,
          quality:   q,
          headers:   s.headers   || {},
          subtitles: s.subtitles || [],
          provider:  "animeworld",
          type:      s.type      || "m3u8",
        });
      }
    }

    // ── 7. Probe each candidate to verify it is reachable ─────────────────────
    const probed = await Promise.all(
      candidates.map(async (s) => ({ s, ok: await isPlayableStream(s) }))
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

  } catch {
    return [];
  }
}

module.exports = { name: "animeworld", getStreams };
