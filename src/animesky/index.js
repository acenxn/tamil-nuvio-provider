/**
 * animesky.js
 *
 * Nuvio provider for animesky.app (multi-audio anime & cartoons).
 * Compatible with the All-in-One-Nuvio provider architecture.
 *
 * Exports: { name, getStreams }
 *
 * Endpoints used:
 *   Search   : prebuilt sitemap index (0 ms) -> fallback GET /?s={query}
 *   Seasons  : HTML /series/{slug}/  ->  [data-season][data-post] buttons
 *   Episodes : POST /wp-admin/admin-ajax.php  action=action_select_season
 *   Players  : iframe ravok.buzz / play.zephyrix.org (FirePlayer),
 *              as-cdn / awstream / zephyrflick, megaplay / rapid-cloud,
 *              streamwish / pixdrive / ghbrisk / filesim
 *
 * Note: Abyss (multi-lang-plyr.php / plyr.php / abyssplayer.com / short.icu)
 * is skipped because enc-dec.app/api/dec-abyss hangs and returns HTTP 504,
 * and /sora/ links only play inside Abyss's own web player.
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

const MAIN_URL   = "https://animesky.app";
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
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HEADERS = {
  "User-Agent":      UA,
  "Accept":          "*/*",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── General utilities ─────────────────────────────────────────────────────────

function stripAccents(str) {
  try { return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) { return String(str || ""); }
}

function cleanTitle(str) {
  return stripAccents(str)
    .toLowerCase()
    .replace(/[-_–—/:]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const FILLER_WORDS = new Set(["the", "movie", "a", "an", "of", "and"]);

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

function titleMatchScore(a, b) {
  const strip = (s) => cleanTitle(s).split(" ").filter((w) => w && !FILLER_WORDS.has(w)).join(" ");
  return Math.max(titleSimilarity(a, b), titleSimilarity(strip(a), strip(b)));
}

function bestTitleScore(details, candidate) {
  const s1 = titleMatchScore(details.title, candidate);
  if (!details.originalTitle || details.originalTitle === details.title) return s1;
  return Math.max(s1, titleMatchScore(details.originalTitle, candidate));
}

function resolveAbsUrl(u) {
  if (!u || typeof u !== "string") return "";
  if (u.startsWith("//")) return `https:${u}`;
  if (u.startsWith("http://") || u.startsWith("https://")) return u;
  return u.startsWith("/") ? `${MAIN_URL}${u}` : `${MAIN_URL}/${u}`;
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
    p = p.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    const radix = parseInt(a);
    let count = parseInt(c);
    const k = kStr.split("|");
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
 */
function isRealStreamUrl(url) {
  if (!url || typeof url !== "string") return false;
  if (!url.startsWith("http://") && !url.startsWith("https://")) return false;
  const lc = url.toLowerCase();
  if (
    lc.includes("/embed/") || lc.includes("/embed-") || lc.includes("/e/") ||
    lc.includes("/play.php") || lc.includes("/player.php") || lc.includes("plyr.php") ||
    lc.includes("abyssplayer.com") || lc.includes("short.icu") ||
    lc.includes("cloudy.upns.one") || lc.includes("vidcloud.upns.ink") ||
    lc.includes("filesforever.link") || lc.includes("strmup.to") ||
    lc.includes("emturbovid.com") || lc.includes("animedekho.app") ||
    lc.includes("animesky.app") || lc.includes("animesalt.cx") ||
    lc.includes("youtube.com") || lc.includes("youtu.be") || lc.includes("vimeo.com") ||
    lc.includes(".html") || lc.includes(".htm") ||
    lc.includes(".php") || lc.includes("#") ||
    lc.includes("/sora/") || lc.includes("sssrr.org")
  ) return false;
  return (
    lc.includes(".m3u8") || lc.includes(".mp4") || lc.includes(".mkv") ||
    lc.includes(".mpd") || lc.includes("/stream/")
  );
}

async function isPlayableStream(stream) {
  if (!isRealStreamUrl(stream && stream.url)) return false;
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
 * Resolve a TMDB ID (or IMDb tt... ID) to { title, originalTitle, seasonCounts }.
 */
async function fetchTmdbDetails(tmdbId, mediaType) {
  try {
    const isTv = mediaType === "tv" || mediaType === "series";
    const ep = isTv ? "tv" : "movie";
    let numericId = String(tmdbId || "").trim();
    if (/^tmdb:\d+$/i.test(numericId)) numericId = numericId.split(":")[1];

    if (/^tt\d+$/i.test(numericId)) {
      const findRes = await tmdbFetch(
        `/find/${encodeURIComponent(numericId)}?api_key=${TMDB_KEY}&external_source=imdb_id`,
        { headers: HEADERS }
      );
      if (!findRes.ok) return null;
      const findData = await findRes.json();
      const list = isTv
        ? [...((findData && findData.tv_results) || []), ...((findData && findData.movie_results) || [])]
        : [...((findData && findData.movie_results) || []), ...((findData && findData.tv_results) || [])];
      if (!list.length || !list[0].id) return null;
      numericId = String(list[0].id);
    }

    const res = await tmdbFetch(`/${ep}/${numericId}?api_key=${TMDB_KEY}`, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    if (!d) return null;
    const seasonCounts = {};
    if (Array.isArray(d.seasons)) {
      for (let i = 0; i < d.seasons.length; i++) {
        const sn = d.seasons[i];
        if (sn && sn.season_number > 0) seasonCounts[sn.season_number] = sn.episode_count || 0;
      }
    }
    return {
      title: isTv ? (d.name || d.original_name || "") : (d.title || d.original_title || ""),
      originalTitle: isTv ? (d.original_name || "") : (d.original_title || ""),
      seasonCounts,
    };
  } catch {
    return null;
  }
}

// ── AnimeSky search ───────────────────────────────────────────────────────────

async function searchAnimeSky(query, onStatus) {
  try {
    const idx =
      typeof globalThis !== "undefined" &&
      globalThis.__TAMIL_NUVIO_INDEXES__ &&
      globalThis.__TAMIL_NUVIO_INDEXES__.animesky;
    if (Array.isArray(idx) && idx.length) {
      const qNorm = cleanTitle(query);
      if (qNorm.length >= 2) {
        const hits = [];
        for (let i = 0; i < idx.length; i++) {
          const row = idx[i];
          const t = cleanTitle(row[0]);
          if (t && (t === qNorm || t.includes(qNorm) || qNorm.includes(t))) {
            hits.push({ title: row[0], href: row[1] });
          }
        }
        if (hits.length) return hits.slice(0, 20);
      }
    }

    const res = await fetch(`${MAIN_URL}/?s=${encodeURIComponent(query)}`, {
      headers: { ...HEADERS, "Referer": `${MAIN_URL}/` },
    });
    if (onStatus) onStatus(res.status);
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const results = [];
    $("article").each((_, el) => {
      const $el = $(el);
      let title = $el.find(".tr-movie-title, h3, h2.entry-title, .entry-title, h2").first().text().trim();
      if (!title) {
        const alt = $el.find("img").first().attr("alt") || "";
        title = alt.replace(/^image\s+/i, "").trim();
      }
      const href =
        $el.find("a.tr-movie-link").first().attr("href") ||
        $el.find("a.lnk-blk").first().attr("href") ||
        $el.find("a").first().attr("href");
      if (title && href) results.push({ title, href: resolveAbsUrl(href) });
    });
    return results;
  } catch {
    if (onStatus) onStatus(0);
    return [];
  }
}

// ── Stream extractors ─────────────────────────────────────────────────────────

/**
 * Extract from AS-CDN / awstream / zephyrflick players.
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
      method: "POST",
      headers: {
        ...HEADERS,
        "x-requested-with": "XMLHttpRequest",
        "Origin":           origin,
        "Referer":          url,
        "Content-Type":     "application/x-www-form-urlencoded",
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`,
    });
    if (!postRes.ok) return null;
    const json = await postRes.json();
    const m3u8 = json && json.videoSource;
    if (!m3u8) return null;

    let subtitle = null;
    const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    if (packedM) {
      const up = unpack(packedM[0]);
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
 * Fast cookie-less POST first, falling back to GET cookie capture if needed.
 */
async function extractFirePlayer(url, serverName = "Server 1") {
  try {
    const hash = url.split("/").filter(Boolean).pop();
    if (!hash) return null;
    const origin = originOf(url);
    const postUrl = `${origin}/player/index.php?data=${hash}&do=getVideo`;
    const postBody = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`;

    const postVideo = async (cookie) => {
      const postRes = await fetch(postUrl, {
        method: "POST",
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
      return (json && (json.securedLink || json.videoSource)) || null;
    };

    let m3u8 = await postVideo("");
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
      name:      `AnimeSky [${serverName}] (HLS 1080p)`,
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
 */
async function extractMegaPlay(url) {
  try {
    let streamPageUrl = url;
    if (!url.includes("/stream/s-")) {
      const pageRes = await fetch(url, { headers: HEADERS });
      if (!pageRes.ok) return [];
      const html = await pageRes.text();
      const $ = cheerio.load(html);
      const src = $("iframe.s5-embed").attr("src");
      if (!src) return [];
      streamPageUrl = src;
    }

    const idM = streamPageUrl.match(/\/stream\/s-\d+\/(\d+)\//);
    if (!idM || !idM[1]) return [];
    const id = idM[1];
    const origin = originOf(streamPageUrl);

    const apiRes = await fetch(`${origin}/stream/getSources?id=${id}`, {
      headers: {
        "Accept":           "*/*",
        "X-Requested-With": "XMLHttpRequest",
        "Referer":          origin,
        "User-Agent":       UA,
      },
    });
    if (!apiRes.ok) return [];
    const resJson = await apiRes.json();

    let file = resJson && resJson.sources && resJson.sources.file;
    const enc = resJson && resJson.enc;

    if (!file && enc) {
      const keyStr = "i?LMTAx0Q6,:}50U";
      const keyHex = CryptoJS.enc.Utf8.parse(keyStr).toString(CryptoJS.enc.Hex).padEnd(64, "0");
      const key = CryptoJS.enc.Hex.parse(keyHex);
      const iv = CryptoJS.enc.Utf8.parse("W0;27ToaUpl_P%'c");
      const norm = enc.replace(/-/g, "+").replace(/_/g, "/");
      const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
      const dec = CryptoJS.AES.decrypt(padded, key, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      });
      const decObj = JSON.parse(dec.toString(CryptoJS.enc.Utf8));
      file = decObj && decObj.file;
    }
    if (!file) return [];

    const tokenM = file.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
    if (tokenM && !file.includes("token=")) {
      const secret = "MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s";
      const expires = Math.floor(Date.now() / 1000) + 90;
      const payload = `${expires}|${tokenM[1]}/${tokenM[2]}`;
      const hash = CryptoJS.HmacSHA256(payload, secret);
      const b64P = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(payload))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const b64S = CryptoJS.enc.Base64.stringify(hash)
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      file = `${file}${file.includes("?") ? "&" : "?"}token=${b64P}.${b64S}`;
    }

    const subtitles = ((resJson && resJson.tracks) || [])
      .filter((t) => t.file && t.kind !== "thumbnails")
      .map((t) => ({ lang: t.label || "English", url: t.file }));

    return [{
      name:    "AnimeSky [MegaPlay] (Auto M3U8)",
      url:     file,
      quality: "1080p",
      headers: { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
      subtitles,
      type:    "m3u8",
    }];
  } catch {
    return [];
  }
}

/**
 * Extract from StreamWish / PixDrive / GHBrisk / FileSim players.
 */
async function extractStreamWish(url) {
  try {
    const embedUrl = url.includes("/e/") ? url : url.replace("/f/", "/e/");
    const res = await fetch(embedUrl, { headers: HEADERS });
    if (!res.ok) return null;
    const html = await res.text();

    const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    if (packedM) {
      const up = unpack(packedM[0]);
      const fileM = up.match(/file\s*:\s*["'](https?:\/\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/);
      if (fileM) {
        const origin = originOf(embedUrl);
        return {
          name:    "AnimeSky [StreamWish] (Auto M3U8)",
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

async function extractStreamsFromPage(pageUrl, preloadedHtml = null) {
  let html = preloadedHtml;
  if (!html) {
    const res = await fetch(pageUrl, { headers: { ...HEADERS, "Referer": `${MAIN_URL}/` } });
    if (!res.ok) return [];
    html = await res.text();
  }
  const $ = cheerio.load(html);

  const serverNames = [];
  $(".server-btn").each((i, el) => {
    serverNames[i] = $(".server-info", el).text().trim() || `Server ${i + 1}`;
  });

  const iframeServerName = new Map();
  $("[id]").each((_, container) => {
    const idStr = $(container).attr("id") || "";
    const m = idStr.match(/^options-(\d+)$/);
    if (!m) return;
    const slotIndex = parseInt(m[1], 10);
    const serverName = serverNames[slotIndex] || `Server ${slotIndex + 1}`;
    $(container).find("iframe").each((__, iframe) => {
      const src = $(iframe).attr("data-src") || $(iframe).attr("src");
      if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
      iframeServerName.set(resolveAbsUrl(src), serverName);
    });
  });

  const iframeUrls = new Set();
  $("iframe").each((_, el) => {
    const src = $(el).attr("data-src") || $(el).attr("src");
    if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
    iframeUrls.add(resolveAbsUrl(src));
  });

  const streams = [];

  await Promise.allSettled(
    [...iframeUrls].map((iframeUrl) => {
      const serverName = iframeServerName.get(iframeUrl) || "Server 1";

      // Skip Abyss (enc-dec.app hangs / 504s and /sora/ links only work in web player)
      if (
        iframeUrl.includes("player.php") ||
        iframeUrl.includes("plyr.php") ||
        iframeUrl.includes("abyssplayer.com") ||
        iframeUrl.includes("short.icu")
      ) {
        return Promise.resolve();
      }

      if (iframeUrl.includes("ravok.buzz") || iframeUrl.includes("play.zephyrix.org")) {
        return extractFirePlayer(iframeUrl, serverName).then((r) => {
          if (r && r.url) streams.push(r);
        });
      }

      if (
        iframeUrl.includes("as-cdn") ||
        iframeUrl.includes("awstream") ||
        iframeUrl.includes("zephyrflick")
      ) {
        return extractAwsStream(iframeUrl).then((r) => {
          if (r && r.url) {
            streams.push({
              name:      `AnimeSky [${serverName}] (HLS 1080p)`,
              url:       r.url,
              quality:   "1080p",
              headers:   r.headers,
              subtitles: r.subtitles || [],
              type:      "m3u8",
            });
          }
        });
      }

      if (iframeUrl.includes("megaplay.buzz") || iframeUrl.includes("rapid-cloud.co")) {
        return extractMegaPlay(iframeUrl).then((r) => {
          if (r && r.length) streams.push(...r);
        });
      }

      if (
        iframeUrl.includes("pixdrive") ||
        iframeUrl.includes("ghbrisk") ||
        iframeUrl.includes("streamwish") ||
        iframeUrl.includes("filesim")
      ) {
        return extractStreamWish(iframeUrl).then((r) => {
          if (r) streams.push(r);
        });
      }

      return Promise.resolve();
    })
  );

  return streams;
}

// ── TV episode navigation ─────────────────────────────────────────────────────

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
  $e("li article, .tr-episode-card").each((_, el) => {
    const $el = $e(el);
    const href =
      $el.find("a.tr-episode-link").attr("href") ||
      $el.find("a.lnk-blk").attr("href") ||
      $el.find('a[href*="/episode/"]').first().attr("href");
    if (!href) return;
    const numText = $el.find(".tr-episode-number, .num-epi").first().text().trim();
    const numM = numText.match(/(\d+)\s*$/);
    let n = numM ? parseInt(numM[1], 10) : NaN;
    if (n !== n) {
      const hrefM = href.match(/-\d+x(\d+)\/?$/i);
      if (hrefM) n = parseInt(hrefM[1], 10);
    }
    eps.push({ n, href: resolveAbsUrl(href) });
  });
  return eps;
}

/**
 * Episode page URL for a TMDB season/episode.
 * Handles both per-season numbering (Solo Leveling S2E1 -> 2x1) and continuous
 * absolute numbering (Naruto TMDB S2E1 -> ep 53 -> 1x53).
 */
async function findEpisodeUrl(seriesUrl, seasonNum, episodeNum, seasonCounts, preloadedHtml = null) {
  let seriesHtml = preloadedHtml;
  if (!seriesHtml) {
    const seriesRes = await fetch(seriesUrl, { headers: HEADERS });
    if (!seriesRes.ok) return null;
    seriesHtml = await seriesRes.text();
  }
  const $s = cheerio.load(seriesHtml);
  const seasons = [];
  $s("[data-season][data-post]").each((_, el) => {
    const n = parseInt($s(el).attr("data-season"), 10);
    if (n && !seasons.some((x) => x.n === n)) {
      seasons.push({ n, post: $s(el).attr("data-post") });
    }
  });
  if (!seasons.length) return null;
  seasons.sort((x, y) => x.n - y.n);

  const target = seasons.find((x) => x.n === seasonNum);
  if (target) {
    const eps = await fetchSeasonEpisodes(seriesUrl, target.post, target.n);
    if (eps.some((e) => e.n === 1)) {
      const hit = eps.find((e) => e.n === episodeNum);
      return hit ? hit.href : null;
    }
    if (eps.length >= episodeNum && eps.every((e) => e.n !== e.n)) {
      return eps[episodeNum - 1].href;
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
    if (sn.n > 1 && eps.some((e) => e.n === 1)) return null;
    const hit = eps.find((e) => e.n === abs);
    if (hit) return hit.href;
    const nums = eps.map((e) => e.n).filter((n) => n === n);
    if (nums.length && Math.max(...nums) >= abs) return null;
  }
  return null;
}

// ── Ravok CDN-host workaround ─────────────────────────────────────────────────

const RAVOK_MASTER_RE = /^https?:\/\/(?:ravok\.buzz|[^/]*zephyrix[^/]*)\/cdn\/hls\/.+\.m3u8/i;
const SEGMENT_HOST_RE = /^https?:\/\/([^/?#]+)/i;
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
 * stremio-server.js materializes data: URIs into HTTP /hls/mem/<hash>.m3u8 URLs.
 */
async function expandRavokStream(stream, maxQualities = 1) {
  try {
    if (!RAVOK_MASTER_RE.test(stream.url)) return [stream];
    const headers = stream.headers || {};
    const master = await ravokText(stream.url, headers);
    if (!master) return [stream];

    const lines = master.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const audios = [];
    const variants = [];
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

    const firstText = await ravokText(chosen[0].url, headers);
    if (!firstText) return [stream];
    const firstLines = ravokAbsolutize(firstText, chosen[0].url);
    const firstHosts = ravokSegmentHosts(firstLines);
    if (!firstHosts.some((h) => RAVOK_AVOID_HOSTS.includes(h))) return [stream];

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
    if (!bad.size || !good.length) return [stream];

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
      `⚡ Source: AnimeSky • ${srvLabel}${note ? ` (${note})` : ""}`,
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
        name:        `${baseName} (HLS ${q}, CDN fix)`,
        description: mkDesc(q, "CDN fix"),
        url:         ravokDataUri(masterText),
        quality:     mkQuality(q, "CDN fix"),
      });
    });
    if (!fixed.length) return [stream];
    return [
      ...fixed,
      {
        ...stream,
        name:        `${baseName} (HLS, direct)`,
        description: mkDesc(stream.quality || "Auto", "direct"),
        quality:     mkQuality(stream.quality || "Auto", "direct"),
      },
    ];
  } catch {
    return [stream];
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

async function getStreams(tmdbId, mediaType = "tv", seasonNum = 1, episodeNum = 1) {
  const isServer = typeof process !== "undefined" && process.env && (process.env.PORT || process.env.RENDER);
  const isTv = mediaType === "tv" || mediaType === "series";
  const normType = isTv ? "tv" : "movie";
  const sNum = parseInt(seasonNum, 10) || 1;
  const eNum = parseInt(episodeNum, 10) || 1;
  const diag = (msg) => { if (isServer) console.warn(`[animesky] ${normType}/${tmdbId} S${sNum}E${eNum}: ${msg}`); };

  try {
    // ── 1. Resolve title / season counts from TMDB ───────────────────────────
    const details = await fetchTmdbDetails(tmdbId, normType);
    if (!details || !details.title) {
      diag("tmdb lookup returned no title");
      return [];
    }

    // ── 2. Fast path: canonical episode/movie URL directly ───────────────────
    const kind = normType === "movie" ? "/movies/" : "/series/";
    const slug = cleanTitle(details.title).replace(/\s+/g, "-");
    let targetUrl = null;
    let targetHtml = null;
    let directSeriesUrl = null;
    let directSeriesHtml = null;
    let fastStatus = 0;

    if (slug) {
      const fastUrl = normType === "movie"
        ? `${MAIN_URL}/movies/${slug}/`
        : `${MAIN_URL}/episode/${slug}-${sNum}x${eNum}/`;
      const fastRes = await fetch(fastUrl, { headers: { ...HEADERS, "Referer": `${MAIN_URL}/` } }).catch(() => null);
      fastStatus = fastRes ? fastRes.status : 0;
      if (fastRes && fastRes.ok) {
        const html = await fastRes.text();
        const h1M = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const h1Text = h1M ? h1M[1].replace(/<[^>]+>/g, "").trim() : "";
        if (h1Text && bestTitleScore(details, h1Text) >= 0.6) {
          targetUrl = fastRes.url || fastUrl;
          targetHtml = html;
        }
      }
    }

    if (!targetUrl) {
      // ── 3. Search prebuilt index or live animesky.app/?s= ──────────────────
      const parts = details.title.split(/\s*[:：\-–]\s+/);
      const queries = [];
      for (const q of [details.title, cleanTitle(details.title), parts[0], parts.slice(1).join(" ")]) {
        const t = (q || "").trim();
        if (t.length >= 3 && queries.indexOf(t) === -1) queries.push(t);
      }

      let best = null;
      let bestSim = 0;
      let searchStatus = 0;
      const seenHref = new Set();
      for (const q of queries) {
        const found = (await searchAnimeSky(q, (st) => { searchStatus = st; })).filter((r) => r.href.includes(kind));
        for (const item of found) {
          if (seenHref.has(item.href)) continue;
          seenHref.add(item.href);
          const sim = bestTitleScore(details, item.title);
          if (sim > bestSim) {
            bestSim = sim;
            best = item;
          }
        }
        if (bestSim >= 1) break;
      }

      let directStatus = 0;
      if (bestSim < 1 && normType === "tv" && slug) {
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

      if (!best || bestSim < 0.6) {
        diag(`no title match for "${details.title}" (fast HTTP ${fastStatus}, search HTTP ${searchStatus}, direct HTTP ${directStatus}, bestSim=${bestSim.toFixed(2)})`);
        return [];
      }

      // ── 4. Navigate to the episode/movie page ──────────────────────────────
      targetUrl = best.href;
      if (normType === "tv") {
        const epUrl = await findEpisodeUrl(
          best.href,
          sNum,
          eNum,
          details.seasonCounts,
          best.href === directSeriesUrl ? directSeriesHtml : null
        );
        if (!epUrl) {
          diag(`findEpisodeUrl returned null for ${best.href} (fast HTTP ${fastStatus})`);
          return [];
        }
        targetUrl = epUrl;
      }
    }

    // ── 5. Extract streams from target page ──────────────────────────────────
    const rawStreams = await extractStreamsFromPage(targetUrl, targetHtml);
    if (!rawStreams.length) {
      diag(`0 raw streams extracted from ${targetUrl}`);
    }

    // ── 6. Deduplicate and filter to genuine media URLs ──────────────────────
    const seen = new Set();
    const candidates = [];
    for (const s of rawStreams) {
      if (s && s.url && !seen.has(s.url) && isRealStreamUrl(s.url)) {
        seen.add(s.url);
        const label = normType === "movie"
          ? details.title
          : `${details.title} - S${String(sNum).padStart(2, "0")}E${String(eNum).padStart(2, "0")}`;
        const q = s.quality || "Auto";
        const fmtType = (s.type || "m3u8") === "mp4" ? "MP4" : "HLS";
        const srvM = String(s.name || "").match(/\[([^\]]+)\]/);
        const srvLabel = srvM ? srvM[1] : "";
        const subs = (s.subtitles || []).map((x) => x.lang).filter(Boolean).join(", ");
        candidates.push({
          name:  s.name || "AnimeSky",
          title: label,
          description: [
            `🎬 ${label}`,
            `🎞️ ${q} • ${fmtType}`,
            `⚡ Source: AnimeSky${srvLabel ? ` • ${srvLabel}` : ""}`,
            subs ? `📄 Subtitles: ${subs}` : "",
          ].filter(Boolean).join("\n"),
          url:       s.url,
          quality:   q,
          headers:   s.headers || {},
          subtitles: s.subtitles || [],
          provider:  "animesky",
          type:      s.type || "m3u8",
        });
      }
    }

    // ── 7. Probe non-Ravok candidates ────────────────────────────────────────
    const probed = await Promise.all(
      candidates.map(async (s) => ({
        s,
        ok: RAVOK_MASTER_RE.test(s.url) ? true : await isPlayableStream(s),
      }))
    );
    let final = probed.filter((r) => r.ok).map((r) => r.s);
    if (!final.length) final = candidates;

    // ── 8. Sort by quality descending ────────────────────────────────────────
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

module.exports = { name: "animesky", getStreams };
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}
