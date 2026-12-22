/**
 * piratexplay.js
 *
 * Nuvio provider for piratexplay.cc (multi-audio anime / series / movies).
 * Exports: { getStreams }
 *
 * Flow: TMDB id -> piratexplay JSON search -> pick the entry whose slug ends in the
 * TMDB id -> (tv) season/episode page -> embed iframes -> host extractors
 * (Abyss multi-language, FirePlayer, AWS-stream, MegaPlay, StreamWish).
 */

"use strict";

const cheerio = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

// RN/Hermes-safe URL helpers (new URL().origin / searchParams are unavailable there)
function originOf(u) { const m = String(u).match(/^(https?:[/][/][^/?#]+)/i); return m ? m[1] : ""; }
function queryParam(u, k) { const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)")); return m ? decodeURIComponent(m[1]) : null; }

const MAIN_URL  = "https://piratexplay.cc";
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
const UA        = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HEADERS = {
  "User-Agent":      UA,
  "Accept":          "*/*",
  "Accept-Language": "en-US,en;q=0.5",
};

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
          name:    `PirateXPlay [${serverName} \xB7 ${langName}] (${codec} ${quality})`,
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
    const pageRes = await fetch(url, { headers: HEADERS });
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
      name:      `PirateXPlay [${serverName}] (HLS 1080p)`,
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
      name:      "PirateXPlay [MegaPlay] (Auto M3U8)",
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
          name:    "PirateXPlay [StreamWish] (Auto M3U8)",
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

// ── Site navigation ──────────────────────────────────────────────────────────

async function fetchTmdbDetails(tmdbId, mediaType) {
  try {
    const ep = mediaType === "movie" ? "movie" : "tv";
    const res = await tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      title: mediaType === "movie" ? (d.title || d.original_title || "") : (d.name || d.original_name || ""),
      original: mediaType === "movie" ? d.original_title : d.original_name,
      year: ((mediaType === "movie" ? d.release_date : d.first_air_date) || "").slice(0, 4),
      // episode counts per season number (season 0 = specials), for absolute numbering
      seasons: (d.seasons || []).reduce((acc, s) => { acc[s.season_number] = s.episode_count || 0; return acc; }, {}),
    };
  } catch {
    return null;
  }
}

async function getHtml(url) {
  const res = await fetch(url, { headers: { ...HEADERS, Accept: "text/html,*/*", Referer: `${MAIN_URL}/` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Search the site; returns [{ title, type, slug }]. */
async function searchSite(keyword) {
  try {
    const res = await fetch(`${MAIN_URL}/api/search.php/?keyword=${encodeURIComponent(keyword)}&page=1`, {
      headers: { ...HEADERS, Accept: "application/json", Referer: `${MAIN_URL}/` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || data.results || data.result || []).map((item) => {
      const info = item.tmdb || item;
      return {
        title: info.title || "",
        type: info.type || "",
        slug: String(info.url || "").replace(/^.*\/(?:series|movies)\//, "").replace(/\/$/, ""),
      };
    }).filter((r) => r.slug);
  } catch {
    return [];
  }
}

/** Find the site entry for a TMDB id: the slug ends with "-{tmdbId}". */
async function findEntry(details, tmdbId, mediaType) {
  const ascii = (details.title || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const queries = [...new Set([details.title, ascii, details.original].filter(Boolean))];
  for (const q of queries) {
    let results = await searchSite(q);
    if (!results.length) results = await searchSite(q); // one retry: the API is flaky
    const hit = results.find((r) => r.slug.endsWith(`-${tmdbId}`));
    if (hit) return hit;
  }
  // Fallback when search is unavailable: the site's slugs are "<title>-<tmdbId>" for
  // movies and "<title>-season-<n>-<tmdbId>" for series.
  const base = ascii.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!base) return null;
  return { title: details.title, type: mediaType === "movie" ? "movie" : "series", slug: mediaType === "movie" ? `${base}${details.year ? "-" + details.year : ""}-${tmdbId}` : `${base}-season-1-${tmdbId}`, guessed: true };
}

/** For TV: resolve the slug of the requested season from the series page. */
async function resolveSeasonSlug(slug, seasonNum) {
  try {
    const $ = cheerio.load(await getHtml(`${MAIN_URL}/series/${slug}/`));
    let found = null;
    $(".season-btn").each((_, el) => {
      const n = parseInt($(el).attr("data-season") || "0", 10);
      const href = $(el).attr("data-url") || $(el).attr("href") || "";
      const m = href.match(/([^/]+)\/?$/);
      if (n === seasonNum && m) found = m[1];
    });
    if (found) return found;
  } catch {}
  if (/season-\d+-/.test(slug)) return slug.replace(/season-\d+-/, `season-${seasonNum}-`);
  return slug;
}

async function extractStreamsFromPage(pageUrl) {
  const html = await getHtml(pageUrl);
  const $ = cheerio.load(html);

  const serverNames = [];
  $(".server").each((i, el) => { serverNames[i] = $(el).text().trim().split(" - ")[0] || `Server ${i + 1}`; });

  const iframes = new Map(); // url -> server name
  $("[id^='options-']").each((_, c) => {
    const idx = parseInt(($(c).attr("id") || "").replace("options-", ""), 10);
    const f = $(c).find("iframe").first();
    let src = f.attr("data-src") || f.attr("src");
    if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
    if (src.startsWith("//")) src = `https:${src}`;
    else if (!src.startsWith("http")) src = `${MAIN_URL}${src.startsWith("/") ? "" : "/"}${src}`;
    iframes.set(src, serverNames[idx] || `Server ${idx + 1}`);
  });

  const streams = [];
  const vidmolyUrls = [];
  await Promise.allSettled([...iframes].map(([rawUrl, serverName]) => {
    // The site wraps some embeds as /proxy/play.php?url=<real embed>
    let u = rawUrl.includes("/proxy/play.php") ? (queryParam(rawUrl, "url") || rawUrl) : rawUrl;
    // animedekho.*/moly.php?url=<id> is a wrapper around vidmoly embed-<id>.html
    if (/animedekho\.[a-z]+\/moly\.php/.test(u) && queryParam(u, "url")) {
      u = `https://vidmoly.net/embed-${queryParam(u, "url")}.html`;
    }

    // Abyss / Hydrax (abyssplayer.com, short.icu, multi.php) is skipped on purpose:
    // its /sora/ links only play inside Abyss's own chunked web player and
    // return 404 to normal players such as Nuvio's.
    if (u.includes("abyssplayer.com") || u.includes("short.icu") || u.includes("multi.php") || u.includes("player.php")) {
      return Promise.resolve();
    }
    if (u.includes("vidmoly")) {
      vidmolyUrls.push([u, serverName]); // done one at a time below; vidmoly rejects bursts
      return Promise.resolve();
    }
    if (u.includes("ravok.buzz") || u.includes("zephyrix")) {
      return extractFirePlayer(u, serverName).then((r) => { if (r?.url) streams.push(r); });
    }
    if (u.includes("as-cdn") || u.includes("awstream") || u.includes("zephyrflick")) {
      return extractAwsStream(u).then((r) => {
        if (r?.url) streams.push({ name: `PirateXPlay [${serverName}] (HLS)`, url: r.url, quality: "1080p", headers: r.headers, subtitles: r.subtitles || [], type: "m3u8" });
      });
    }
    if (u.includes("megaplay.buzz") || u.includes("rapid-cloud.co")) {
      return extractMegaPlay(u).then((r) => { if (r?.length) streams.push(...r); });
    }
    if (/rubystm|streamwish|pixdrive|ghbrisk|filesim|vidhide|hlswish/.test(u)) {
      return extractStreamWish(u).then((r) => { if (r) streams.push({ ...r, name: `PirateXPlay [${serverName}] (HLS)` }); });
    }
    return Promise.resolve();
  }));
  // One at a time (vidmoly rejects bursts), but keep every server that works:
  // stopping at the first one left most titles with a single stream.
  const seenVidmoly = new Set();
  for (const [u, serverName] of vidmolyUrls) {
    const r = await extractVidmoly(u, serverName);
    if (r && !seenVidmoly.has(r.url)) { seenVidmoly.add(r.url); streams.push(r); }
  }
  return streams;
}

// Indian ISPs reset TLS to vidmoly.net/.to/.me/.biz; vidmoly.org serves the same
// embeds and gets through, so it is tried first. Only mirrors that answer fast
// are listed: Nuvio's fetch is blocking, so a host that hangs costs up to 60 s.
const VIDMOLY_MIRRORS = ["vidmoly.org"];

function vidmolyCandidates(url) {
  const m = String(url).match(/^https?:\/\/[^/]*vidmoly[^/]*(\/.*)$/i);
  if (!m) return [url];
  const out = VIDMOLY_MIRRORS.map((h) => `https://${h}${m[1]}`);
  if (out.indexOf(url) === -1) out.push(url);
  return out;
}

/** vidmoly.* embeds expose a plain jwplayer `sources: [{ file: '...m3u8' }]`. */
async function extractVidmoly(url, serverName) {
  for (const candidate of vidmolyCandidates(url)) {
    const r = await extractVidmolyFrom(candidate, serverName);
    if (r) return r;
  }
  return null;
}

async function extractVidmolyFrom(url, serverName) {
  try {
    const res = await fetch(url, { headers: { ...HEADERS, Referer: `${MAIN_URL}/` }, redirect: "follow" });
    if (!res || !res.ok) return null;
    const html = await res.text();
    const m = html.match(/file\s*:\s*['"](https?:[^'"]+\.m3u8[^'"]*)['"]/);
    if (!m) return null;
    const origin = originOf(res.url || url) || "https://vidmoly.org";
    return {
      name: `PirateXPlay [${serverName || "Vidmoly"}] (HLS)`,
      url: m[1],
      quality: "Auto",
      headers: { Referer: `${origin}/`, Origin: origin, "User-Agent": UA },
      subtitles: [],
      type: "m3u8",
    };
  } catch {
    return null;
  }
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
      `⚡ Source: PirateXPlay • ${srvLabel}${note ? ` (${note})` : ""}`,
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

// ── Main export ──────────────────────────────────────────────────────────────

async function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  try {
    const details = await fetchTmdbDetails(tmdbId, mediaType);
    if (!details?.title) return [];

    const entry = await findEntry(details, tmdbId, mediaType);
    if (!entry) return [];

    let pageUrl;
    if (mediaType === "movie") {
      pageUrl = `${MAIN_URL}/movies/${entry.slug}/`;
    } else {
      const seasonSlug = await resolveSeasonSlug(entry.slug, seasonNum);
      // Some shows keep absolute numbering inside seasons (Naruto Shippuden S2E1 = "2x33"),
      // so try the per-season number first, then the absolute one from TMDB counts.
      let absolute = episodeNum;
      for (let s = 1; s < seasonNum; s++) absolute += details.seasons[s] || 0;
      const candidates = [...new Set([episodeNum, absolute])]
        .map((n) => `${MAIN_URL}/episode/${seasonSlug}-${seasonNum}x${n}/`);
      pageUrl = candidates[0];
      if (candidates.length > 1) {
        const first = await getHtml(candidates[0]).catch(() => "");
        if (!/id=["']options-\d+["'][\s\S]*?<iframe/.test(first)) pageUrl = candidates[1];
      }
    }

    const raw = await extractStreamsFromPage(pageUrl);
    const seen = new Set();
    const label = mediaType === "movie"
      ? details.title
      : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
    const out = [];
    for (const s of raw) {
      if (!s?.url || seen.has(s.url) || !isRealStreamUrl(s.url)) continue;
      seen.add(s.url);
      const q = s.quality || "Auto";
      const fmtType = (s.type || "m3u8") === "mp4" ? "MP4" : "HLS";
      const srvM = String(s.name || "").match(/\[([^\]]+)\]/);
      const srvLabel = srvM ? srvM[1] : "";
      const subs = (s.subtitles || []).map((x) => x.lang).filter(Boolean).join(", ");
      out.push({
        name: s.name || "PirateXPlay",
        title: label,
        description: [
          `🎬 ${label}`,
          `🎞️ ${q} • ${fmtType}`,
          `⚡ Source: PirateXPlay${srvLabel ? ` • ${srvLabel}` : ""}`,
          subs ? `📄 Subtitles: ${subs}` : "",
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: q,
        headers: s.headers || {},
        subtitles: s.subtitles || [],
        provider: "piratexplay",
        type: s.type || "m3u8",
      });
    }
    const Q = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, "Auto": 0 };
    out.sort((a, b) => (Q[b.quality] ?? 0) - (Q[a.quality] ?? 0));
    // Route Ravok segments around ISP-blocked CDN hosts (see expandRavokStream).
    const expanded = await Promise.all(out.map((s) => expandRavokStream(s)));
    return [].concat(...expanded);
  } catch {
    return [];
  }
}

module.exports = { name: "piratexplay", getStreams };
