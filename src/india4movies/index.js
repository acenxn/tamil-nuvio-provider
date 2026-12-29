/**
 * india4movies.js
 *
 * Nuvio provider for go.india4movies.cloud (Tamil, Hindi, Telugu, Malayalam & Multi-Audio movies).
 * Exports: { getStreams }
 *
 * Flow: TMDB title -> site search (?s=) -> movie post -> download buttons:
 *   - multicloudlinks.com/view/<id> -> dr.multi2download.store/d/... (302) -> Cloudflare R2 direct MKV
 *   - full4drive.online/file/<id>   -> hubcloud/drive/<id> -> hubcloud.php -> direct MKV/MP4
 */

const { extractUrlFilename, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://go.india4movies.cloud";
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

const NOISE = /\b(hd|hq|cam|camrip|hdtc|hdrip|dvdscr|dvdrip|predvd|webrip|web|dl|tc|ts|4k|2160p|1080p|720p|480p|360p|tamil|telugu|malayalam|hindi|kannada|english|multi|audio|dual|dubbed|full|movie|movies|download|watch|online|org|original|esub|esubs|hc|rip|brrip|bluray|uncut|hevc|x264|x265|dd5|dd2|dd|1|0)\b/gi;
function siteTitle(s) {
  return String(s || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\(?\b(19|20)\d{2}\b\)?/g, " ")
    .replace(/\|/g, " ")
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

function extractAudioLabel(title) {
  const m = String(title || "").match(/\[([^\]]+)\]/);
  if (m) return m[1].replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  const langs = [];
  if (/\btamil\b/i.test(title)) langs.push("Tamil");
  if (/\bhindi\b/i.test(title)) langs.push("Hindi");
  if (/\btelugu\b/i.test(title)) langs.push("Telugu");
  if (/\bmalayalam\b/i.test(title)) langs.push("Malayalam");
  if (/\bmulti\s*audio\b/i.test(title)) langs.push("Multi Audio");
  return langs.length ? langs.join(" + ") : "Multi Audio";
}

// ── Site scraping ────────────────────────────────────────────────────────────

async function searchSite(query) {
  let html;
  try {
    html = (await getText(`${BASE_URL}/?s=${encodeURIComponent(query)}`, { Referer: BASE_URL + "/" })).text;
  } catch (e) {
    return [];
  }
  const out = [];
  const seen = {};
  const re = /<h2[^>]*class="[^"]*title[^"]*"[^>]*>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = m[1];
    if (seen[url] || /\/(category|tag|page)\//i.test(url)) continue;
    seen[url] = true;
    const title = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!title) continue;
    out.push({ url, title, year: yearOf(title) });
  }
  return out;
}

const QUALITY_RANK = { "2160p": 7, "4K": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, HD: 3 };

function extractQuality(label) {
  const m = String(label || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return "HD";
  const q = m[1].toUpperCase();
  return q === "4K" ? "2160p" : q.replace("P", "p");
}

function extractSize(label) {
  const m = String(label || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}

function extractDownloadLinks(html) {
  const out = [];
  const seen = {};
  const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = decodeEntities(m[1]).trim();
    if (seen[url]) continue;
    const isMultiCloud = /multicloudlinks\.com\/view\//i.test(url);
    const isFull4Drive = /full4drive\.online\/file\//i.test(url);
    if (!isMultiCloud && !isFull4Drive) continue;
    seen[url] = true;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    out.push({
      url,
      kind: isMultiCloud ? "multicloud" : "full4drive",
      quality: extractQuality(label),
      size: extractSize(label),
      label,
    });
  }
  // Prefer higher qualities first and cap at 4 links to keep requests fast.
  out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
  const picked = [];
  const qCount = {};
  for (const item of out) {
    const k = item.quality;
    qCount[k] = (qCount[k] || 0) + 1;
    if (qCount[k] > 2) continue;
    picked.push(item);
    if (picked.length >= 4) break;
  }
  return picked;
}

// ── Host extractors ──────────────────────────────────────────────────────────

async function resolveMultiCloud(item) {
  const { text, url } = await getText(item.url, { Referer: BASE_URL + "/" });
  const origin = originOf(url);
  const drM = text.match(/https:\/\/dr\d*\.multi2download\.store\/d\/[^"'\s<>]+/i);
  if (!drM) return [];
  const drUrl = decodeEntities(drM[0]);
  const res = await fetchT(drUrl, {
    headers: Object.assign({}, HEADERS, { Referer: origin + "/" }),
    redirect: "manual",
  });
  const loc = res.headers.get("location");
  if (!loc || !/^https?:\/\//i.test(loc)) return [];
  return [{
    url: loc,
    quality: item.quality,
    size: item.size,
    host: "Cloudflare R2",
    kind: "mkv",
    label: item.label,
  }];
}

async function resolveFull4Drive(item) {
  const { text } = await getText(item.url, { Referer: BASE_URL + "/" });
  const hcM = text.match(/https?:\/\/[^"'\s<>]*hubcloud\.[a-z]+\/drive\/[^"'\s<>]+/i);
  if (!hcM) return [];
  const hcRes = await getText(decodeEntities(hcM[0]), { Referer: originOf(item.url) + "/" });
  const titleM = hcRes.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const headerM = hcRes.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const filename = decodeEntities(((headerM && headerM[1]) || (titleM && titleM[1]) || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const nextM = hcRes.text.match(/href="(https?:\/\/[^"]*hubcloud\.php[^"]*)"/i)
    || hcRes.text.match(/var\s+url\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
  if (!nextM) return [];
  const step2 = await getText(decodeEntities(nextM[1]), { Referer: originOf(hcRes.url) + "/" });

  const candidates = [];
  const aRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,80}?)<\/a>/gi;
  let am;
  while ((am = aRe.exec(step2.text))) {
    const u = decodeEntities(am[1]).trim();
    const lbl = decodeEntities(am[2].replace(/<[^>]+>/g, "")).trim();
    if (/r2\.cloudflarestorage|fsl\.|hubcdn|workers\.dev/i.test(u)) {
      candidates.push({ url: u, host: "HubCloud" });
    } else if (/pixeldrain\.[a-z]+\/u\/([A-Za-z0-9]+)/i.test(u)) {
      const id = u.match(/\/u\/([A-Za-z0-9]+)/i)[1];
      candidates.push({ url: `${originOf(u)}/api/file/${id}?download`, host: "PixelDrain" });
    } else if (/download/i.test(lbl) && /\.(mkv|mp4)(?:$|\?)/i.test(u)) {
      candidates.push({ url: u, host: "HubCloud" });
    }
  }

  for (const c of candidates) {
    try {
      const check = await fetchT(c.url, { headers: { "User-Agent": UA, Range: "bytes=0-1" } }, 4000);
      if (check.ok || check.status === 206) {
        return [{ url: c.url, quality: item.quality, size: item.size, host: c.host, kind: "mkv", filename, label: item.label }];
      }
    } catch (e) {}
  }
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
      // Slight boost for Tamil / Multi-Audio posts when multiple language variants exist
      if (/\b(tamil|multi\s*audio)\b/i.test(r.title)) score += 0.05;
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

    const { text: pageHtml } = await getText(post.url, { Referer: BASE_URL + "/" });
    const links = extractDownloadLinks(pageHtml);
    if (!links.length) return [];

    const audio = extractAudioLabel(post.title);
    const fmt = (s) => {
      const resolvedFn = s.filename || extractUrlFilename(s.url) || "";
      const releaseMeta = [resolvedFn, s.label, post.title].filter(Boolean).join(" ");
      const container = (s.kind || "mkv").toUpperCase();
      const specs = parseMediaSpecs(releaseMeta, { container, quality: s.quality });
      return {
        name: `India4Movies [${s.host}] (${s.quality})`,
        title: post.title,
        description: [
          `🎬 ${post.title}`,
          `🎞️ ${specs.video.join(" • ")}${s.size ? ` • ${s.size}` : ""}`,
          specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
          `⚡ Source: India4Movies • ${s.host}`,
          `🎧 Audio: ${audio}`,
        ].filter(Boolean).join("\n"),
        url: s.url,
        quality: `${s.quality} • ${container} • ${s.host}\n${s.size ? `📦 ${s.size} • ` : ""}🎧 ${audio}`,
        size: s.size || undefined,
        filename: resolvedFn || undefined,
        releaseMeta: releaseMeta || undefined,
        headers: {},
        subtitles: [],
        provider: "india4movies",
        type: s.kind || "mkv",
      };
    };

    const groups = await Promise.all(
      links.map((item) =>
        (item.kind === "multicloud" ? resolveMultiCloud(item) : resolveFull4Drive(item))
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
function qRank(q) { return QUALITY_RANK[(String(q || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0; }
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

module.exports = { name: "india4movies", getStreams };
