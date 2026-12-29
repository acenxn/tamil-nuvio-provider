/**
 * tamilyogi.js
 *
 * Nuvio provider for 1tamilyogi.ro (Tamil movies, Tamil-dubbed movies, Tamil web series).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> site search (?s=) -> post page -> the one player iframe -> host extractor
 *       -> master M3U8 -> one Nuvio stream per rendition (1080p / 720p / 480p ...).
 *
 * Hosts seen on the site and how each is resolved:
 *   vidara.so/e/<code>        POST /api/stream {filecode,device,codecs} -> JSON.streaming_url
 *                             (token is bound to the caller's IP, so it must be fetched on-device)
 *   vidmoly embed-<id>.html jwplayer `file: '...master.m3u8'` in plain HTML
 *   VidHide family            packed eval(p,a,c,k,e,d) -> links.hls2 / hls4 / hls3
 *     (morencius.com, minochinos.com -> callistanise.com, ...)
 *   uqload embed-<id>.html   packed jwplayer `file:"...master.m3u8"`
 * Not handled: abyssplayer (only plays inside Abyss's own player), player4me, dintezuvio.
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
// api.themoviedb.org is blocked by some ISPs (e.g. Jio in India); api.tmdb.org is the official alternate host.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://1tamilyogi.ro";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── RN/Hermes-safe URL helpers (no URL class there) ──────────────────────────


// Every request gets a deadline: one slow or ISP-blocked host must not stall the whole
// provider until Nuvio kills it at 60 s (the stream list would just keep loading).
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 5000);
    fetch(url, options).then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

function originOf(u) { const m = String(u).match(/^(https?:\/\/[^/?#]+)/i); return m ? m[1] : ""; }
function resolveUrl(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return base.split(":")[0] + ":" + rel;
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

const ROMAN = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6" };
function cleanTitle(s) {
  return (s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi)\b/g, (r) => ROMAN[r]).replace(/\s+/g, " ").trim();
}
// "Jana Nayagan (2026) HD Tamil Movie Online" -> "Jana Nayagan"
const NOISE = /\b(hd|hq|cam|camrip|hdrip|predvd|dvdrip|webrip|web|dl|tc|ts|4k|1080p|720p|480p|tamil|telugu|dubbed|full|movie|movies|online|watch|audio|leak|download|now|uncut|new)\b/gi;
function siteTitle(s) {
  return (s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ")
    .replace(/season\s*\d+.*$/i, " ").replace(NOISE, " ");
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

async function searchSite(query, page) {
  const url = page > 1 ? `${BASE_URL}/page/${page}/?s=${encodeURIComponent(query)}` : `${BASE_URL}/?s=${encodeURIComponent(query)}`;
  let html;
  try { html = (await getText(url, { Referer: BASE_URL + "/" })).text; } catch (e) { return []; }
  const out = [];
  const seen = {};
  const re = /<h2[^>]*>\s*<a\s+href="(https:\/\/1tamilyogi\.ro\/[^"]+)"[^>]*?title="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    if (seen[m[1]] || /\/(category|tag|page)\//.test(m[1])) continue;
    seen[m[1]] = true;
    const title = decodeEntities(m[2]);
    const se = title.match(/season\s*0*(\d+)\s*\(?\s*epi(?:sode)?\s*0*(\d+)/i) || m[1].match(/season-0*(\d+)-epi-0*(\d+)/i);
    out.push({ url: m[1], title, year: yearOf(title), season: se ? +se[1] : null, episode: se ? +se[2] : null });
  }
  return out;
}

async function getEmbeds(pageUrl) {
  const { text } = await getText(pageUrl, { Referer: BASE_URL + "/" });
  const out = [];
  const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["'](https?:[^"']+)["']/gi;
  let m;
  while ((m = re.exec(text))) {
    const src = decodeEntities(m[1]);
    if (/cbox\.ws|youtube\.com|facebook\.com|googletagmanager/i.test(src)) continue;
    if (out.indexOf(src) < 0) out.push(src);
  }
  return out;
}

// ── Host extractors: each returns { master, referer } or null ───────────────

function unpack(code) {
  const m = code.match(/}\((['"])([\s\S]*?)\1,\s*(\d+),\s*(\d+),\s*(['"])([\s\S]*?)\5\.split\((['"])\|\7\)/);
  if (!m) return null;
  let p = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const radix = parseInt(m[3]);
  let count = parseInt(m[4]);
  const k = m[6].split("|");
  const enc = (n) => (n < radix ? "" : enc(Math.floor(n / radix))) + ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
  const d = {};
  while (count--) d[enc(count)] = k[count] || enc(count);
  return p.replace(/\b\w+\b/g, (w) => d[w]);
}

async function extractVidara(embedUrl) {
  const origin = originOf(embedUrl);
  const code = embedUrl.split("#")[0].split("?")[0].replace(/\/+$/, "").split("/").pop();
  const res = await fetchT(`${origin}/api/stream`, {
    method: "POST",
    headers: Object.assign({}, HEADERS, { "Content-Type": "application/json", Accept: "*/*", Origin: origin, Referer: embedUrl }),
    body: JSON.stringify({ filecode: code, device: "web", codecs: [] }),
  });
  if (!res.ok) return null;
  const j = await res.json();
  if (!j || !j.streaming_url) return null;
  return { master: j.streaming_url, referer: origin + "/", host: "Vidara" };
}

async function extractVidmoly(embedUrl) {
  const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const m = text.match(/file\s*:\s*['"](https?:[^'"]+\.m3u8[^'"]*)['"]/);
  if (!m) return null;
  return { master: m[1], referer: originOf(url) + "/", host: "Vidmoly" };
}

// VidHide (morencius / minochinos / callistanise ...) and uqload: packed jwplayer config.
async function extractPacked(embedUrl, host) {
  const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" });
  const origin = originOf(url);
  const packed = text.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
  const src = packed ? unpack(packed[0]) || "" : text;
  // VidHide: var links={"hls2":"https://...","hls4":"/stream/..."}; prefer the absolute CDN link.
  const links = {};
  const lre = /"(hls\d)"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = lre.exec(src))) links[m[1]] = m[2];
  // hls2 can serve a valid playlist whose segments 403 (dramiyos-cdn), so try hls3 (plain TS)
  // and hls4 (same-origin /stream/, PNG-wrapped TS) first; the caller keeps the first that loads.
  const masters = [];
  for (const k of ["hls3", "hls4", "hls2"]) {
    if (links[k] && /\.m3u8/.test(links[k])) masters.push(resolveUrl(url, links[k]));
  }
  const f = src.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  if (f) masters.push(resolveUrl(url, f[1]));
  return masters.length ? { masters, referer: origin + "/", host } : null;
}

// Next.js player shared with TamilGun (player3.spirituallifewell.com/embed/<id>).
async function extractNextEmbed(embedUrl, pageUrl) {
  const { text, url } = await getText(embedUrl, { Referer: pageUrl || BASE_URL + "/" });
  const m = text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  const data = JSON.parse(m[1]);
  const servers = (data && data.props && data.props.pageProps && data.props.pageProps.moviesRedis) || {};
  const list = [];
  for (const k of Object.keys(servers)) {
    const s = servers[k];
    if (s && s.type === "direct" && typeof s.urlStream === "string" && /^https?:/.test(s.urlStream)) {
      list.push({ url: s.urlStream, main: !!s.isMainServer });
    }
  }
  list.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));
  const masters = [];
  for (const item of list) if (masters.indexOf(item.url) < 0) masters.push(item.url);
  return masters.length ? { masters, referer: originOf(url) + "/", host: "Main Server" } : null;
}

async function resolveEmbed(src, pageUrl) {
  if (/spirituallifewell\.com\/embed\//i.test(src)) return extractNextEmbed(src, pageUrl);
  if (/vidara\./i.test(src)) return extractVidara(src);
  if (/vidmoly\./i.test(src)) return extractVidmoly(src);
  if (/uqload\./i.test(src)) return extractPacked(src, "Uqload");
  if (/abyssplayer|short\.icu|player4me|dintezuvio/i.test(src)) return null;
  // Unknown /embed/ or /e/ hosts are usually VidHide/StreamWish clones with the same packer.
  if (/\/(embed|e|v)\/[A-Za-z0-9]+/.test(src)) return extractPacked(src, "VidHide");
  return null;
}

// ── Master playlist -> one stream per quality ────────────────────────────────

function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  if (w > 0 || h > 0) return "360p";
  return "Auto";
}

async function expandMaster(r) {
  const headers = { Referer: r.referer, Origin: r.referer.replace(/\/$/, ""), "User-Agent": UA };
  const res = await fetchT(r.master, { headers });
  if (!res.ok) return [];
  const body = await res.text();
  if (!/#EXTM3U/.test(body)) return [];
  const hlsSpecs = extractHlsMasterSpecs(body);
  const variants = [];
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^#EXT-X-STREAM-INF/i.test(lines[i])) continue;
    const res2 = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i);
    const bw = lines[i].match(/[^-]BANDWIDTH=(\d+)/i);
    let uri = "";
    for (let j = i + 1; j < lines.length; j++) { if (lines[j] && !lines[j].startsWith("#")) { uri = lines[j].trim(); break; } }
    if (!uri) continue;
    variants.push({
      url: resolveUrl(res.url || r.master, uri),
      quality: res2 ? qualityLabel(+res2[1], +res2[2]) : "Auto",
      bw: bw ? +bw[1] : 0,
    });
  }
  // Media playlist (no variants) or a single rendition: hand over the master as-is.
  const byQ = {};
  for (const v of variants) if (!byQ[v.quality] || v.bw > byQ[v.quality].bw) byQ[v.quality] = v;
  const uniq = Object.keys(byQ).map((q) => byQ[q]);
  if (uniq.length <= 1) {
    return [{ url: r.master, quality: uniq.length ? uniq[0].quality : "Auto", headers, host: r.host, hlsSpecs }];
  }
  const rank = { "2160p": 5, "1080p": 4, "720p": 3, "480p": 2, "360p": 1, Auto: 0 };
  uniq.sort((a, b) => (rank[b.quality] || 0) - (rank[a.quality] || 0));
  return uniq.map((v) => ({ url: v.url, quality: v.quality, headers, host: r.host, hlsSpecs }));
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function findPost(info, mediaType, season, episode) {
  // Fast path: check pre-built sitemap index (<1 ms, 0 network calls) for movies
  if (mediaType === "movie") {
    const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.tamilyogi;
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
  // All searches in parallel (they used to run one after another, which on a slow
  // connection could take longer than Nuvio waits).
  const pages = mediaType === "tv" ? [1, 2, 3] : [1];
  const jobs = [];
  for (const { q, t } of queries) for (const pg of pages) jobs.push(searchSite(q, pg).then((rs) => ({ t, rs })));
  const done = await Promise.all(jobs);

  let best = null, bestScore = 0;
  for (const { t, rs } of done) {
    for (const r of rs) {
      const isEp = r.season != null;
      if (mediaType === "tv" ? !(isEp && r.season === season && r.episode === episode) : isEp) continue;
      let score = titleSimilarity(t, siteTitle(r.title));
      if (info.year && r.year) {
        const diff = Math.abs(r.year - info.year);
        if (diff === 0) score += 0.1;
        else if (diff > 1 && mediaType !== "tv") score -= 0.3;
      }
      if (score > bestScore) { bestScore = score; best = r; }
    }
  }
  return best && bestScore >= 0.7 ? best : null;
}

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  partial = partial || [];
  try {
    const type = mediaType === "tv" ? "tv" : "movie";
    const d = await tmdbFetch(`/${type}/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];
    const info = {
      titles: (type === "tv" ? [d.name, d.original_name] : [d.title, d.original_title]).filter(Boolean),
      year: parseInt(((type === "tv" ? d.first_air_date : d.release_date) || "").slice(0, 4)) || null,
    };
    if (!info.titles.length) return [];

    const post = await findPost(info, type, Number(season) || 1, Number(episode) || 1);
    if (!post) return [];

    const embeds = await getEmbeds(post.url);
    const fmt = (s) => {
      const releaseMeta = [s.hlsSpecs, post.title].filter(Boolean).join(" ");
      const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: s.quality });
      return {
        name: `TamilYogi ${s.host} ${s.quality}`,
        title: post.title,
        description: [
          `🎬 ${post.title}`,
          `🎞️ ${specs.video.join(" • ")}`,
          specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
          `⚡ Source: TamilYogi • ${s.host}`,
          "🎧 Audio: Tamil",
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: `${s.quality} • HLS • ${s.host}\n🎧 Tamil`,
        releaseMeta: releaseMeta || undefined,
        headers: s.headers,
        subtitles: [],
        provider: "tamilyogi",
        type: "hls",
      };
    };
    const groups = await Promise.all(embeds.map((src) =>
      resolveEmbed(src, post.url).then(async (r) => {
        if (!r) return [];
        for (const master of r.masters || [r.master]) {
          try {
            const out = await expandMaster({ master, referer: r.referer, host: r.host });
            if (out.length) return out;
          } catch (e) {}
        }
        return [];
      }).catch(() => []).then((g) => { g.forEach((s) => partial.push(fmt(s))); return g; })));

    return [].concat.apply([], groups).map(fmt);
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

module.exports = { name: "tamilyogi", getStreams };
