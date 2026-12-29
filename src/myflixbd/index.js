/**
 * myflixbd.js
 *
 * Nuvio provider for myflixbd.to (WatchCDN1 & UltraShow multi-audio HLS, Tamil-filtered).
 * Exports: { name, getStreams }
 *
 * Flow (parallel):
 *   1) WatchCDN1 (movies & TV): play.watchcdn1.space/v/<imdbId> or /tv/<imdbId>/s<S>/ep<E>
 *      (falls back to myflixbd.to WP REST API for -v2 IDs on 404).
 *      Decodes window.__P using pure-JS Base64 + LCG XOR + UTF-8 decoder (Hermes-safe).
 *   2) UltraShow (movies only): p.ultrashow.club/?tmdb_id=<tmdbId>&pub=rmqb91r8djj4
 *      -> media.ultrashow.club/.../master.m3u8?e=...&st=...
 *
 * STRICT TAMIL FILTER: Every stream MUST explicitly carry Tamil audio in master.m3u8
 * (#EXT-X-MEDIA:TYPE=AUDIO) unless WatchCDN1 has no audio tags at all and TMDB original
 * language is "ta" (and matched post title is not Hindi/Bangla-only dub).
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://myflixbd.to";
const WATCHCDN_ORIGIN = "https://play.watchcdn1.space";
const ULTRASHOW_ORIGIN = "https://p.ultrashow.club";
const ULTRASHOW_PUB = "rmqb91r8djj4";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const OVERALL_DEADLINE_MS = 20000;
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 1 };

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7500);
    fetch(url, options).then(
      (r) => { clearTimeout(timer); resolve(r); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#8217;|&#8216;|&#0?39;/g, "'")
    .replace(/&quot;|&#8220;|&#8221;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

async function tmdbFetch(pathAndQuery) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetchT(base + pathAndQuery, { headers: HEADERS }, 5000);
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

async function getTextRaw(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms || 8000);
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, url: res.url || url };
}

async function getJson(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 7500);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}

// ── Pure-JS Base64 & UTF-8 decoder (Hermes-safe, no Buffer / atob required) ─

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64ToBytes(b64) {
  const clean = String(b64 || "").replace(/[^A-Za-z0-9+/]/g, "");
  const out = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const val = B64_CHARS.indexOf(clean.charAt(i));
    if (val < 0) continue;
    buf = (buf << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >>> bits) & 0xff);
    }
  }
  return out;
}

function utf8Decode(bytes) {
  let out = "";
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const c = bytes[i++];
    if (c < 0x80) {
      out += String.fromCharCode(c);
    } else if (c >= 0xc0 && c < 0xe0) {
      const c2 = bytes[i++];
      out += String.fromCharCode(((c & 0x1f) << 6) | (c2 & 0x3f));
    } else if (c >= 0xe0 && c < 0xf0) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode(((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f));
    } else {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp = ((c & 0x07) << 18) | ((c2 & 0x3f) << 12) | ((c3 & 0x3f) << 6) | (c4 & 0x3f);
      const u = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff));
    }
  }
  return out;
}

function decodeWatchCdnPayload(encoded) {
  const bytes = b64ToBytes(encoded);
  if (bytes.length < 5) return null;
  let a = 0;
  for (let i = 0; i < 4; i++) {
    a = ((a * 256) + bytes[i]) >>> 0;
  }
  const plain = [];
  for (let i = 4; i < bytes.length; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    plain.push(bytes[i] ^ (a >>> 24));
  }
  return JSON.parse(utf8Decode(plain));
}

// ── Title matching for WP REST fallback ──────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[-_:]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}

function stripPostTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?[\s\S]*$/, "");
  t = t.replace(/\b(season\s*\d+|multi\s*audio|dual\s*audio|hindi\s*dubbed|bangla\s*dubbed|tamil|hindi|telugu|malayalam|kannada|english|watch\s*online|download|web-?dl|web-?rip|bluray)\b[\s\S]*/i, "");
  return t.replace(/[\[\]()]/g, " ").replace(/\s+/g, " ").trim();
}

function titleSimilarity(a, b) {
  const ca = cleanTitle(a), cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const wa = ca.split(" ").filter(Boolean);
  const wb = cb.split(" ").filter(Boolean);
  if (!wa.length || !wb.length) return 0;
  if (wa.length === 1 && wb.length === 1) return ca === cb ? 1 : 0;
  if (wa.length === 1 || wb.length === 1) return 0;
  const setA = new Set(wa);
  const setB = new Set(wb);
  let overlap = 0;
  for (const w of setA) if (setB.has(w)) overlap++;
  return (overlap * 2) / (setA.size + setB.size);
}

// ── HLS audio & quality helpers ──────────────────────────────────────────────

function langFromToken(tok) {
  const s = String(tok || "").toLowerCase().trim();
  if (!s) return "";
  if (s === "ta" || s === "tam" || s.indexOf("tamil") >= 0 || s.indexOf("தமிழ்") >= 0) return "Tamil";
  if (s === "hi" || s === "hin" || s.indexOf("hindi") >= 0) return "Hindi";
  if (s === "te" || s === "tel" || s.indexOf("telugu") >= 0) return "Telugu";
  if (s === "ml" || s === "mal" || s.indexOf("malayalam") >= 0) return "Malayalam";
  if (s === "kn" || s === "kan" || s.indexOf("kannada") >= 0) return "Kannada";
  if (s === "en" || s === "eng" || s.indexOf("english") >= 0) return "English";
  if (s === "ko" || s === "kor" || s.indexOf("korean") >= 0) return "Korean";
  if (s === "ja" || s === "jpn" || s.indexOf("japanese") >= 0) return "Japanese";
  if (s === "bn" || s === "ben" || s.indexOf("bangla") >= 0 || s.indexOf("bengali") >= 0) return "Bengali";
  if (s === "zh" || s === "chi" || s.indexOf("chinese") >= 0) return "Chinese";
  return "";
}

function parseAudioTracks(masterText) {
  const langs = [];
  let trackCount = 0;
  const re = /#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO[^\r\n]*/gi;
  let m;
  while ((m = re.exec(masterText))) {
    trackCount++;
    const line = m[0];
    const lm = line.match(/LANGUAGE="([^"]+)"/i);
    const nm = line.match(/NAME="([^"]+)"/i);
    const lang = langFromToken(lm && lm[1]) || langFromToken(nm && nm[1]);
    if (lang && langs.indexOf(lang) < 0) langs.push(lang);
  }
  const hasTamil = langs.indexOf("Tamil") >= 0;
  langs.sort((a, b) => (a === "Tamil" ? -1 : b === "Tamil" ? 1 : 0));
  return { trackCount, langs, hasTamil };
}

function maxResolutionFromMaster(text) {
  let maxH = 0;
  const re = /RESOLUTION=\d+x(\d+)/gi;
  let m;
  while ((m = re.exec(text))) {
    const h = parseInt(m[1], 10) || 0;
    if (h > maxH) maxH = h;
  }
  if (maxH >= 2000) return "2160p";
  if (maxH >= 1300) return "1440p";
  if (maxH >= 1000) return "1080p";
  if (maxH >= 680) return "720p";
  if (maxH >= 440) return "480p";
  if (maxH > 0) return "360p";
  return "HD";
}

// ── WatchCDN1 (Movies & TV) ──────────────────────────────────────────────────

async function findFallbackWatchCdnUrl(info, isSeries, season, episode) {
  const typePath = isSeries ? "tv_show" : "movie";
  const query = info.titles[0];
  let list = [];
  try {
    list = await getJson(
      `${BASE_URL}/wp-json/wp/v2/${typePath}?search=${encodeURIComponent(query)}&per_page=8&_fields=id,link,title`,
      { Referer: BASE_URL + "/" }
    );
  } catch (e) {
    return null;
  }
  if (!Array.isArray(list)) return null;

  const candidates = [];
  for (const p of list) {
    if (!p || !p.link) continue;
    const rawTitle = decodeEntities((p.title && p.title.rendered) || "").replace(/\s+/g, " ").trim();
    if (!rawTitle) continue;
    const isPostTv = /\/tv-show\//i.test(p.link);
    if (isSeries && !isPostTv) continue;
    if (!isSeries && isPostTv) continue;

    const base = stripPostTitle(rawTitle);
    let bestSim = 0;
    for (const t of info.titles) {
      const sim = titleSimilarity(t, base);
      if (sim > bestSim) bestSim = sim;
    }
    if (bestSim < 0.78) continue;

    const ym = rawTitle.match(/\b((?:19|20)\d{2})\b/);
    let bonus = 0;
    if (info.year && ym) {
      const diff = Math.abs(parseInt(ym[1], 10) - info.year);
      if (diff > 1) continue;
      if (diff === 0) bonus += 0.2;
    }
    if (/\btamil\b/i.test(rawTitle)) bonus += 0.25;
    if (/\bmulti\s*audio\b/i.test(rawTitle)) bonus += 0.15;
    if (/\b(hindi\s*dubbed|bangla\s*dubbed|no\s*dub)\b/i.test(rawTitle) && !/\btamil\b/i.test(rawTitle)) bonus -= 0.1;

    candidates.push({ link: p.link, title: rawTitle, score: bestSim + bonus });
  }

  candidates.sort((a, b) => b.score - a.score);
  if (!candidates.length) return null;

  const best = candidates[0];
  const postRes = await getTextRaw(best.link, { Referer: BASE_URL + "/" }, 7500);
  if (!postRes.ok) return null;

  const m = postRes.text.match(/https?:\/\/play\.watchcdn1\.space\/(?:v|tv)\/[^"'\s<>\\]+/i);
  if (!m) return null;
  let embedUrl = decodeEntities(m[0]);
  if (isSeries && season && episode) {
    embedUrl = embedUrl.replace(/\/s\d+\/ep\d+/i, `/s${season}/ep${episode}`);
  }
  return { url: embedUrl, postTitle: best.title };
}

async function resolveWatchCdn(info, isSeries, season, episode, displayTitle) {
  if (!info.imdbId) return null;
  let targetUrl = isSeries
    ? `${WATCHCDN_ORIGIN}/tv/${encodeURIComponent(info.imdbId)}/s${season || 1}/ep${episode || 1}`
    : `${WATCHCDN_ORIGIN}/v/${encodeURIComponent(info.imdbId)}`;
  let matchedPostTitle = "";

  let res = await getTextRaw(targetUrl, { Referer: BASE_URL + "/" }, 7500);
  if (!res.ok && res.status === 404) {
    const fb = await findFallbackWatchCdnUrl(info, isSeries, season, episode);
    if (!fb) return null;
    targetUrl = fb.url;
    matchedPostTitle = fb.postTitle;
    res = await getTextRaw(targetUrl, { Referer: BASE_URL + "/" }, 7500);
  }
  if (!res.ok) return null;

  const pm = res.text.match(/window\.__P\s*=\s*"([^"]+)"/);
  if (!pm) return null;

  let payload;
  try {
    payload = decodeWatchCdnPayload(pm[1]);
  } catch (e) {
    return null;
  }
  if (!payload || !payload.src || !/^https?:\/\//i.test(payload.src)) return null;

  const reqHeaders = { Referer: WATCHCDN_ORIGIN + "/", "User-Agent": UA };
  const masterRes = await getTextRaw(payload.src, reqHeaders, 7000);
  if (!masterRes.ok || !/#EXTM3U/i.test(masterRes.text)) return null;

  const audio = parseAudioTracks(masterRes.text);
  // STRICT TAMIL FILTER: reject any multi-audio/non-Tamil stream lacking Tamil audio
  if (!audio.hasTamil) {
    const isDubOnlyPost = /\b(hindi\s*dubbed|bangla\s*dubbed)\b/i.test(matchedPostTitle) && !/\bmulti\s*audio\b/i.test(matchedPostTitle);
    const allowNoTrackTamil = audio.trackCount === 0 && info.origLang === "ta" && !isDubOnlyPost;
    if (!allowNoTrackTamil) return null;
  }

  const resLabel = maxResolutionFromMaster(masterRes.text);
  const audioStr = audio.langs.length ? audio.langs.join(" + ") : "Tamil";
  const releaseMeta = [extractHlsMasterSpecs(masterRes.text), matchedPostTitle].filter(Boolean).join(" ");
  const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: resLabel });

  const subs = [];
  if (Array.isArray(payload.subs)) {
    const seenSub = {};
    for (const s of payload.subs) {
      if (!s || !s.url || seenSub[s.url]) continue;
      seenSub[s.url] = true;
      subs.push({ url: s.url, lang: s.lang || "eng" });
    }
  }

  return {
    name: `MyFlixBD [WatchCDN] (${resLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `🎞️ ${specs.video.join(" • ")}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      "Source: MyFlixBD • WatchCDN",
      `🎧 Audio: ${audioStr}`,
    ].filter(Boolean).join("\n"),
    url: payload.src,
    quality: resLabel,
    releaseMeta: releaseMeta || undefined,
    headers: reqHeaders,
    subtitles: subs,
    provider: "myflixbd",
    type: "m3u8",
  };
}

// ── UltraShow (Movies only) ──────────────────────────────────────────────────

async function resolveUltraShow(tmdbId, displayTitle) {
  const playerUrl = `${ULTRASHOW_ORIGIN}/?tmdb_id=${encodeURIComponent(tmdbId)}&pub=${ULTRASHOW_PUB}`;
  const res = await getTextRaw(playerUrl, { Referer: BASE_URL + "/" }, 7500);
  if (!res.ok) return null;

  const m = res.text.match(/https:\/\/media\.ultrashow\.club\/[^"'\s<>]*master\.m3u8[^"'\s<>]*/i);
  if (!m) return null;
  const masterUrl = decodeEntities(m[0].replace(/\\u0026/gi, "&")).replace(/\\+$/, "");

  const reqHeaders = {
    Referer: ULTRASHOW_ORIGIN + "/",
    Origin: ULTRASHOW_ORIGIN,
    "User-Agent": UA,
  };
  const masterRes = await getTextRaw(masterUrl, reqHeaders, 7000);
  if (!masterRes.ok || !/#EXTM3U/i.test(masterRes.text)) return null;

  const audio = parseAudioTracks(masterRes.text);
  // STRICT TAMIL FILTER: UltraShow must explicitly list Tamil in master.m3u8
  if (!audio.hasTamil) return null;

  const resLabel = maxResolutionFromMaster(masterRes.text);
  const audioStr = audio.langs.join(" + ");
  const hlsSpecs = extractHlsMasterSpecs(masterRes.text);
  const specs = parseMediaSpecs(hlsSpecs, { container: "HLS", quality: resLabel });

  return {
    name: `MyFlixBD [UltraShow] (${resLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `🎞️ ${specs.video.join(" • ")}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      "Source: MyFlixBD • UltraShow",
      `🎧 Audio: ${audioStr}`,
    ].filter(Boolean).join("\n"),
    url: masterUrl,
    quality: resLabel,
    releaseMeta: hlsSpecs || undefined,
    headers: reqHeaders,
    subtitles: [],
    provider: "myflixbd",
    type: "m3u8",
  };
}

// ── Main entry point ─────────────────────────────────────────────────────────

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  try {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const ep = isSeries ? "tv" : "movie";
    const d = await tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`);
    if (!d) return [];

    const info = {
      titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
      year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null,
      origLang: d.original_language || "",
      imdbId: d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || "",
    };
    if (!info.titles.length) return [];

    const displayTitle =
      info.titles[0] +
      (info.year ? ` (${info.year})` : "") +
      (isSeries && season && episode
        ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
        : "");

    const jobs = [
      resolveWatchCdn(info, isSeries, season, episode, displayTitle)
        .then((s) => { if (s) partial.push(s); return s; })
        .catch(() => null),
    ];
    if (!isSeries) {
      jobs.push(
        resolveUltraShow(tmdbId, displayTitle)
          .then((s) => { if (s) partial.push(s); return s; })
          .catch(() => null)
      );
    }

    const results = await Promise.all(jobs);
    const seen = {};
    const out = [];
    for (const s of results) {
      if (!s || !s.url || seen[s.url]) continue;
      seen[s.url] = true;
      out.push(s);
    }
    out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
    return out;
  } catch (e) {
    return [];
  }
}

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
    const timer = setTimeout(() => {
      resolve(partial.slice().sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (res) => { clearTimeout(timer); resolve(res || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "myflixbd", getStreams };
