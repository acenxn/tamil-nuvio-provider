/**
 * tamilcrow.js
 *
 * Nuvio provider for 1tamilcrow.net (Tamil movies).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> site search (?s=) -> post page ("Watch <Title> Tamil Movie Online : HD <year>")
 *       -> player iframes -> one Nuvio stream per quality.
 *
 * Every movie page carries the same three players:
 *   ok.ru/videoembed/<id>      data-options JSON -> flashvars.metadata.videos[] = separate MP4s
 *                              (sd = 480p, hd = 720p, full = 1080p). URLs are bound to the
 *                              requesting IP (srcIp), so they must be resolved on-device.
 *   morencius.com/v/<id>       VidHide: packed jwplayer config -> links.hls3 / hls4 / hls2 master
 *   voe.sx/e/<id>              redirects to a mirror; decode its JSON config blob -> HLS master
 */

const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://www.1tamilcrow.net";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── RN/Hermes-safe helpers (no URL class there) ──────────────────────────────


// Every request gets a deadline: one slow or ISP-blocked host must not stall the whole
// provider until Nuvio kills it at 60 s (the stream list would just keep loading).
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 8000);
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
  const re = /class="post-listing-title"\s+href="(https:\/\/www\.1tamilcrow\.net\/[^"]+)"\s+title="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    const title = decodeEntities(m[2]);
    // Skip TV-show episodes (Bigg Boss, web series) and live pages: this provider is movies only.
    if (/episode|season|day \d+|live stream|vijay tv|serial/i.test(title)) continue;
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

async function expandMaster(master, referer, host) {
  const headers = { Referer: referer, Origin: referer.replace(/\/$/, ""), "User-Agent": UA };
  const res = await fetchT(master, { headers });
  if (!res.ok) return [];
  const body = await res.text();
  if (!/#EXTM3U/.test(body)) return [];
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
  if (uniq.length <= 1) return [{ url: master, quality: uniq.length ? uniq[0].quality : "Auto", headers, host, kind: "hls" }];
  uniq.sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]);
  return uniq.map((v) => ({ url: v.url, quality: v.quality, headers, host, kind: "hls" }));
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
  // hls2 can serve a valid playlist whose segments 403, so try hls3 / hls4 first.
  const masters = [];
  for (const k of ["hls3", "hls4", "hls2"]) if (links[k] && /\.m3u8/.test(links[k])) masters.push(resolveUrl(url, links[k]));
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
// <script type="application/json">["<blob>"]</script>: ROT13 -> drop junk markers -> base64
// -> shift chars by -3 -> reverse -> base64 -> JSON { source: master.m3u8, ... }.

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
  const titles = info.titles.filter((t) => /[a-z]{3}/.test(cleanTitle(t)));
  const queries = [];
  for (const t of titles) {
    const head = t.split(/[:\-–(]/)[0].trim();
    const first = cleanTitle(t).split(" ")[0];
    for (const q of [t, head, first]) {
      if (q && q.length >= 3 && !queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) queries.push({ q, t });
    }
  }
  let best = null, bestScore = 0;
  for (const { q, t } of queries) {
    const results = await searchSite(q);
    for (const r of results) {
      let score = titleSimilarity(t, siteTitle(r.title));
      if (info.year && r.year) {
        const diff = Math.abs(r.year - info.year);
        if (diff === 0) score += 0.1;
        else if (diff > 1) score -= 0.3;
      }
      if (score > bestScore) { bestScore = score; best = r; }
    }
    if (bestScore >= 1) break;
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
    const fmt = (s) => ({
      name: `TamilCrow ${s.host} ${s.quality}`,
      title: post.title,
      url: s.url,
      quality: s.quality,
      headers: s.headers,
      subtitles: [],
      provider: "tamilcrow",
      type: s.kind,
    });
    const groups = await Promise.all(embeds.map((src) => resolveEmbed(src).catch(() => [])
      .then((g) => { (g || []).forEach((s) => partial.push(fmt(s))); return g || []; })));

    const streams = [].concat.apply([], groups).map(fmt);
    streams.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
    return streams;
  } catch (e) {
    return [];
  }
}

// Overall deadline: per-request timeouts still add up across the TMDB -> search -> page
// -> embed -> playlist chain, so cap the whole call well under Nuvio's 60 s limit.
const OVERALL_DEADLINE_MS = 25000;
// Streams found so far are kept in `partial`, so hitting the deadline returns
// what was already resolved instead of an empty list.
const RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
function byQuality(list) { return list.slice().sort((a, b) => (RANK[b.quality] || 0) - (RANK[a.quality] || 0)); }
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
