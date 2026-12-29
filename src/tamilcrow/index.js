/**
 * tamilcrow.js
 *
 * Nuvio provider for tamilcrow1.com (Tamil movies).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> site search (?s=) -> post page ("Watch <Title> Tamil Movie Online : HD <year>")
 *       -> player iframes -> one Nuvio stream per quality.
 *
 * Every movie page carries up to three players:
 *   ok.ru/videoembed/<id>      data-options JSON -> flashvars.metadata.videos[] = separate MP4s
 *                              (sd = 480p, hd = 720p, full = 1080p).
 *   morencius.com/v/<id>       VidHide: packed jwplayer config -> links.hls3 / hls4 / hls2 master
 *   voe.sx/e/<id>              redirects to a mirror; decode its JSON config blob -> HLS master
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://www.tamilcrow1.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── RN/Hermes-safe helpers (no URL class there) ──────────────────────────────

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 5000);
    fetch(url, options).then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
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
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;/g, "-").replace(/&#8217;|&#039;/g, "'")
    .replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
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

// The site spells sequels out ("Jailer Two"); TMDB uses digits or Roman numerals.
const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return (s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
// "Watch Jailer Two : HD 2026" / "Watch Scene Tamil Movie Online : HD 2026" -> "Jailer Two" / "Scene"
const NOISE = /\b(watch|hd|hq|cam|camrip|hdrip|predvd|dvdrip|webrip|web|dl|4k|1080p|720p|480p|tamil|dubbed|full|movie|online|uncut)\b/gi;
function siteTitle(s) {
  return (s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(NOISE, " ");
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

// ── Site scraping ────────────────────────────────────────────────────────────

async function searchSite(query) {
  let html;
  try { html = (await getText(`${BASE_URL}/?s=${encodeURIComponent(query)}`, { Referer: BASE_URL + "/" })).text; } catch (e) { return []; }
  const out = [];
  const seen = {};
  const re = /class="post-listing-title"\s+href="(https?:\/\/(?:www\.)?[0-9]*tamilcrow[0-9]*\.[a-z]+\/[^"]+)"\s+title="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    const title = decodeEntities(m[2]);
    // Skip TV-show episodes (Bigg Boss, web series) and live pages: this provider is movies only.
    if (/episode|season|day \d+|live stream|vijay tv|serial|web series/i.test(title)) continue;
    out.push({ url: m[1], title, year: yearOf(title) });
  }
  return out;
}

async function getEmbeds(pageUrl) {
  const { text } = await getText(pageUrl, { Referer: BASE_URL + "/" });
  const out = [];
  const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
  let m;
  while ((m = re.exec(text))) {
    const src = resolveUrl(BASE_URL + "/", decodeEntities(m[1]));
    if (/youtube\.com|facebook\.com|googletagmanager|disqus/i.test(src)) continue;
    if (out.indexOf(src) < 0) out.push(src);
  }
  return out;
}

// ── ok.ru: separate MP4 per quality ──────────────────────────────────────────

const OK_QUALITY = { full: "1080p", hd: "720p", sd: "480p", low: "360p", lowest: "240p", mobile: "144p", quad: "1440p", ultra: "2160p" };
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, "144p": 0, Auto: -1 };

async function extractOkRu(embedUrl) {
  const { text } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const m = text.match(/data-options="([^"]+)"/);
  if (!m) return [];
  const opts = JSON.parse(decodeEntities(m[1]));
  let md = opts && opts.flashvars && opts.flashvars.metadata;
  if (typeof md === "string") md = JSON.parse(md);
  if (!md || !md.videos) return [];
  const headers = { "User-Agent": UA, Referer: "https://ok.ru/" };
  // Keep 480p and up when available; fall back to whatever exists for low-res uploads.
  const all = md.videos
    .filter((v) => v && v.url && OK_QUALITY[v.name] && !v.disallowed)
    .map((v) => ({ url: v.url, quality: OK_QUALITY[v.name], headers, host: "OK.ru", kind: "mp4" }));
  const good = all.filter((v) => QUALITY_RANK[v.quality] >= QUALITY_RANK["480p"]);
  const list = good.length ? good : all.slice(-1);
  list.sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]);
  return list;
}

// ── VidHide: packed jwplayer config -> HLS master -> one stream per rendition ─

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

function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  if (w > 0 || h > 0) return "360p";
  return "Auto";
}

async function verifyHlsSegment(variantUrl, headers) {
  try {
    const res = await fetchT(variantUrl, { headers }, 6000);
    if (!res.ok) return false;
    const text = await res.text();
    if (!/#EXTM3U/i.test(text)) return false;

    const lines = text.split(/\r?\n/);
    let segRef = "";
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (l && !l.startsWith("#")) { segRef = l; break; }
    }
    if (!segRef) return false;
    const segUrl = resolveUrl(res.url || variantUrl, segRef);
    // tiktokcdn.com VidHide hls4 segments serve dead 72-byte WebP decoys with no TS packets
    if (/tiktokcdn\.com/i.test(segUrl)) return false;

    const segRes = await fetchT(segUrl, {
      headers: Object.assign({}, headers, { Range: "bytes=0-8191" }),
    }, 6000);
    if (segRes.status !== 200 && segRes.status !== 206) return false;
    const ct = String(segRes.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) return false;

    const ab = await segRes.arrayBuffer();
    const bytes = new Uint8Array(ab);
    if (bytes.length < 377) return false;
    const limit = Math.min(bytes.length - 189, 4096);
    for (let p = 0; p <= limit; p++) {
      if (bytes[p] === 0x47 && bytes[p + 188] === 0x47) return true;
    }
    return false;
  } catch (e) {
    return false;
  }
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
  uniq.sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]);
  const probeUrl = uniq.length ? uniq[0].url : master;
  if (!(await verifyHlsSegment(probeUrl, headers))) return [];
  if (uniq.length <= 1) return [{ url: master, quality: uniq.length ? uniq[0].quality : "Auto", headers, host, kind: "hls", hlsSpecs }];
  return uniq.map((v) => ({ url: v.url, quality: v.quality, headers, host, kind: "hls", hlsSpecs }));
}

async function extractVidHide(embedUrl) {
  const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const origin = originOf(url);
  const packed = text.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
  const src = packed ? unpack(packed[0]) || "" : text;
  const links = {};
  const lre = /"(hls\d)"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = lre.exec(src))) links[m[1]] = m[2];
  // Prefer hls2 (real MPEG-TS on acek/dramiyos CDN); hls4 now often serves 72-byte tiktokcdn WebP decoys.
  const masters = [];
  for (const k of ["hls2", "hls3", "hls4"]) if (links[k] && /\.m3u8/.test(links[k])) masters.push(resolveUrl(url, links[k]));
  const f = src.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  if (f) masters.push(resolveUrl(url, f[1]));
  for (const master of masters) {
    try {
      const out = await expandMaster(master, origin + "/", "VidHide");
      if (out.length) return out;
    } catch (e) {}
  }
  return [];
}

// ── VOE: voe.sx redirects to a rotating mirror whose page holds an encoded config ─

function decodeVoe(blob) {
  let s = blob.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= "Z" ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
  ["@$", "^^", "~@", "%?", "*~", "!!", "#&"].forEach((p) => { s = s.split(p).join(""); });
  s = atob(s);
  let shifted = "";
  for (let i = 0; i < s.length; i++) shifted += String.fromCharCode(s.charCodeAt(i) - 3);
  s = atob(shifted.split("").reverse().join(""));
  try { s = decodeURIComponent(escape(s)); } catch (e) {}
  return JSON.parse(s);
}

async function extractVoe(embedUrl) {
  let { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const red = text.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/);
  if (red && !/<script type="application\/json">/.test(text)) {
    ({ text, url } = await getText(red[1], { Referer: BASE_URL + "/" }));
  }
  const m = text.match(/<script type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return [];
  const arr = JSON.parse(m[1]);
  const cfg = decodeVoe(Array.isArray(arr) ? arr[0] : arr);
  if (!cfg || !cfg.source) return [];
  return expandMaster(cfg.source, originOf(url) + "/", "VOE");
}

async function resolveEmbed(src) {
  if (/ok\.ru\/video(embed)?\//i.test(src)) return extractOkRu(src);
  if (/voe\.sx/i.test(src)) return extractVoe(src);
  if (/youtube/i.test(src)) return [];
  if (/\/(embed|e|v)\/[A-Za-z0-9]+/.test(src)) return extractVidHide(src);
  return [];
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function findPost(info) {
  // Fast path: check pre-built sitemap index (<1 ms, 0 network calls)
  const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.tamilcrow;
  if (Array.isArray(idx) && idx.length) {
    let bestIdx = null, bestIdxScore = 0;
    for (let i = 0; i < idx.length; i++) {
      const row = idx[i];
      const rTitle = row[0], rUrl = row[1], rYear = row[2];
      for (const t of info.titles) {
        let score = titleSimilarity(t, rTitle);
        if (info.year && rYear) {
          const diff = Math.abs(rYear - info.year);
          if (diff === 0) score += 0.1;
          else if (diff > 1) score -= 0.3;
        }
        if (score > bestIdxScore) { bestIdxScore = score; bestIdx = { url: rUrl, title: rTitle, year: rYear }; }
      }
    }
    if (bestIdx && bestIdxScore >= 0.85) return bestIdx;
  }

  const titles = info.titles.filter((t) => /[a-z]{3}/.test(cleanTitle(t)));
  const queries = [];
  for (const t of titles) {
    const head = t.split(/[:\-–(]/)[0].trim();
    const first = cleanTitle(t).split(" ")[0];
    for (const q of [t, head, first]) {
      if (q && q.length >= 3 && !queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) queries.push({ q, t });
    }
  }
  const done = await Promise.all(
    queries.map(({ q, t }) => searchSite(q).then((results) => ({ t, results })).catch(() => ({ t, results: [] })))
  );
  let best = null, bestScore = 0;
  for (const { t, results } of done) {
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
  return best && bestScore >= 0.7 ? best : null;
}

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  partial = partial || [];
  try {
    if (mediaType !== "movie") return [];
    const d = await tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];
    const info = {
      titles: [d.title, d.original_title].filter(Boolean),
      year: parseInt((d.release_date || "").slice(0, 4)) || null,
    };
    if (!info.titles.length) return [];

    const post = await findPost(info);
    if (!post) return [];

    const embeds = await getEmbeds(post.url);
    const fmt = (s) => {
      const fmtLabel = s.kind === "mp4" ? "MP4" : "HLS";
      const releaseMeta = [s.hlsSpecs, post.title].filter(Boolean).join(" ");
      const specs = parseMediaSpecs(releaseMeta, { container: fmtLabel, quality: s.quality });
      return {
        name: `TamilCrow ${s.host} ${s.quality}`,
        title: post.title,
        description: [
          `🎬 ${post.title}`,
          `🎞️ ${specs.video.join(" • ")}`,
          specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
          `⚡ Source: TamilCrow • ${s.host}`,
          "🎧 Audio: Tamil",
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: `${s.quality} • ${fmtLabel} • ${s.host}\n🎧 Tamil`,
        releaseMeta: releaseMeta || undefined,
        headers: s.headers,
        subtitles: [],
        provider: "tamilcrow",
        type: s.kind,
      };
    };
    const groups = await Promise.all(embeds.map((src) => resolveEmbed(src).catch(() => [])
      .then((g) => { (g || []).forEach((s) => partial.push(fmt(s))); return g || []; })));

    const streams = [].concat.apply([], groups).map(fmt);
    streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
    return streams;
  } catch (e) {
    return [];
  }
}

const OVERALL_DEADLINE_MS = 25000;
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

module.exports = { name: "tamilcrow", getStreams };
