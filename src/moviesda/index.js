/**
 * moviesda.js
 *
 * Nuvio provider for moviesda38.com (Tamil movies, direct Cloudflare R2 MP4).
 * Exports: { getStreams }
 *
 * Flow: TMDB title+year -> direct URL fast path (/<slug>-<year>-tamil-movie/) or cached
 *       year / A-Z listing -> edition page (Original / HD / PreDVD) -> quality pages
 *       (1080p / 720p / 360p) -> /download/<slug>/ -> downloadpage.xyz -> fastbytes.xyz
 *       (302) -> Cloudflare R2 direct MP4.
 */

const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://moviesda38.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── RN/Hermes-safe helpers (no URL class there) ──────────────────────────────

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 5500);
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

// ── Title matching & slugging ────────────────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase()
    .replace(/[-_:]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}
function slugify(s) {
  return String(s || "").toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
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

function extractLinks(html, baseUrl) {
  const out = [];
  const seen = {};
  const re = /<a[^>]+href="([^"#]+)"[^>]*>([\s\S]{0,160}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = resolveUrl(baseUrl, decodeEntities(m[1]).trim());
    if (seen[url]) continue;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!label) continue;
    seen[url] = true;
    out.push({ url, label });
  }
  return out;
}

// ── Movie discovery (direct URL fast path + cached year/A-Z fallback) ────────

const LISTING_CACHE_TTL_MS = 15 * 60 * 1000;
const listingCache = {};

async function fetchListingCached(url) {
  const now = Date.now();
  const hit = listingCache[url];
  if (hit && now < hit.exp) return hit.items;
  try {
    const { text, url: finalUrl } = await getText(url, { Referer: BASE_URL + "/" });
    const items = extractLinks(text, finalUrl)
      .filter((x) => /-movie\/$/i.test(x.url))
      .map((x) => ({ url: x.url, title: x.label, year: yearOf(x.label) || yearOf(x.url) }));
    if (items.length) listingCache[url] = { items, exp: now + LISTING_CACHE_TTL_MS };
    return items;
  } catch (e) {
    return [];
  }
}

async function findMoviePage(info) {
  // 1. Direct URL fast path: /<slug>-<year>-tamil-movie/ (single request for most Tamil movies)
  const candidates = [];
  for (const t of info.titles) {
    const slug = slugify(t);
    if (!slug) continue;
    if (info.year) candidates.push(`${BASE_URL}/${slug}-${info.year}-tamil-movie/`);
    const head = slugify(t.split(/[:\-–(]/)[0]);
    if (head && head !== slug && info.year) candidates.push(`${BASE_URL}/${head}-${info.year}-tamil-movie/`);
  }

  for (const u of candidates) {
    try {
      const page = await getText(u, { Referer: BASE_URL + "/" });
      if (/-movie\/"/i.test(page.text)) {
        const titleM = page.text.match(/<title>([^<]+)<\/title>/i);
        const title = titleM ? decodeEntities(titleM[1]).replace(/\s*Tamil Movie Download.*$/i, "").trim() : info.titles[0];
        return { url: page.url, title, html: page.text };
      }
    } catch (e) {}
  }

  // 2. Fallback: cached year listing pages (1-2) + A-Z letter page in parallel
  const urls = [];
  if (info.year && info.year >= 2012) {
    urls.push(`${BASE_URL}/tamil-${info.year}-movies/`);
    urls.push(`${BASE_URL}/tamil-${info.year}-movies/?page=2`);
  }
  const firstChar = (cleanTitle(info.titles[0]) || "").charAt(0);
  if (/^[a-z]$/.test(firstChar)) {
    urls.push(`${BASE_URL}/tamil-movies/${firstChar}/`);
  }

  const pages = await Promise.all(urls.map(fetchListingCached));
  let best = null, bestScore = 0;
  for (const items of pages) {
    for (const r of items) {
      const cleaned = r.title.replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").trim();
      for (const t of info.titles) {
        let score = titleSimilarity(t, cleaned);
        if (info.year && r.year) {
          const diff = Math.abs(r.year - info.year);
          if (diff === 0) score += 0.1;
          else if (diff > 1) score -= 0.3;
        }
        if (score > bestScore) { bestScore = score; best = r; }
      }
    }
  }
  if (!best || bestScore < 0.7) return null;
  const page = await getText(best.url, { Referer: BASE_URL + "/" });
  return { url: page.url, title: best.title, html: page.text };
}

// ── Quality & Cloudflare R2 MP4 resolution ───────────────────────────────────

const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, HD: 3 };

function extractQuality(s) {
  const m = String(s || "").match(/\b(2160p|1440p|1080p|720p|480p|360p)\b/i);
  return m ? m[1].toLowerCase() : "HD";
}

function extractSize(s) {
  const m = String(s || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}

function pickBestEdition(links, movieUrl) {
  const editions = links.filter((x) => /-movie\/$/i.test(x.url) && x.url !== movieUrl && !/\/tamil-\d{4}-movies/i.test(x.url));
  if (!editions.length) return null;
  const rankEdition = (x) => {
    const s = (x.label + " " + x.url).toLowerCase();
    if (/original|web-?dl|hdrip/.test(s)) return 3;
    if (/hd/.test(s) && !/predvd|cam/.test(s)) return 2;
    if (/predvd/.test(s)) return 1;
    return 0;
  };
  editions.sort((a, b) => rankEdition(b) - rankEdition(a));
  return editions[0];
}

async function resolveQualityPage(qItem, referer) {
  const qPage = await getText(qItem.url, { Referer: referer });
  const dlLinks = extractLinks(qPage.text, qPage.url).filter((x) => /\/download\//i.test(x.url));
  if (!dlLinks.length) return null;

  // Prefer the full-size (first) MP4 over compressed mobile versions
  const chosen = dlLinks[0];
  const size = extractSize(chosen.label);
  const dlPage = await getText(chosen.url, { Referer: qPage.url });
  const fileLinks = extractLinks(dlPage.text, dlPage.url).filter((x) => /download\/file\/\d+/i.test(x.url));
  if (!fileLinks.length) return null;

  const idM = fileLinks[0].url.match(/\/file\/(\d+)/i);
  let serverHtml = "";
  let serverUrl = "";

  // Fast path: jump straight to movies.downloadpage.xyz/download/page/<id> (saves 1 hop)
  if (idM) {
    try {
      const p = await getText(`https://movies.downloadpage.xyz/download/page/${idM[1]}`, { Referer: fileLinks[0].url });
      serverHtml = p.text;
      serverUrl = p.url;
    } catch (e) {}
  }

  // Fallback: follow intermediate moviespage.xyz page
  if (!serverHtml) {
    const mid = await getText(fileLinks[0].url, { Referer: dlPage.url });
    const next = extractLinks(mid.text, mid.url).find((x) => /download\/page\/\d+/i.test(x.url));
    if (!next) return null;
    const p = await getText(next.url, { Referer: mid.url });
    serverHtml = p.text;
    serverUrl = p.url;
  }

  const fastLink = extractLinks(serverHtml, serverUrl).find((x) => /download\.php\?dl=/i.test(x.url));
  if (!fastLink) return null;

  const r = await fetchT(fastLink.url, {
    headers: Object.assign({}, HEADERS, { Referer: serverUrl }),
    redirect: "manual",
  });
  const finalUrl = r.headers.get("location");
  if (!finalUrl || !/^https?:\/\//i.test(finalUrl)) return null;

  return {
    url: finalUrl,
    quality: extractQuality(qItem.label + " " + chosen.label),
    size,
    label: chosen.label,
  };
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
    };
    if (!info.titles.length) return [];

    const movie = await findMoviePage(info);
    if (!movie) return [];

    const links = extractLinks(movie.html, movie.url);
    // Some pages list qualities directly; most have an edition page (Original / HQ PreDVD) first.
    let qLinks = links.filter((x) => /(?:1080p|720p|480p|360p)-.*-movie\/$/i.test(x.url));
    let qReferer = movie.url;

    if (!qLinks.length) {
      const edition = pickBestEdition(links, movie.url);
      if (!edition) return [];
      const edPage = await getText(edition.url, { Referer: movie.url });
      qReferer = edPage.url;
      qLinks = extractLinks(edPage.text, edPage.url).filter((x) => /-movie\/$/i.test(x.url) && x.url !== edPage.url && !/\/tamil-\d{4}-movies/i.test(x.url));
    }

    if (!qLinks.length) return [];
    qLinks.sort((a, b) => (QUALITY_RANK[extractQuality(b.label + b.url)] || 0) - (QUALITY_RANK[extractQuality(a.label + a.url)] || 0));
    const topQ = qLinks.slice(0, 3);

    const fmt = (s) => ({
      name: `Moviesda [R2] (${s.quality})`,
      title: movie.title,
      description: [
        `🎬 ${movie.title}`,
        `🎞️ ${s.quality} • MP4${s.size ? ` • ${s.size}` : ""}`,
        "⚡ Source: Moviesda • Cloudflare R2",
        "🎧 Audio: Tamil",
      ].join("\n"),
      url: s.url,
      quality: `${s.quality} • MP4 • R2\n${s.size ? `📦 ${s.size} • ` : ""}🎧 Tamil`,
      size: s.size || undefined,
      headers: {},
      subtitles: [],
      provider: "moviesda",
      type: "mp4",
    });

    const results = await Promise.all(
      topQ.map((qItem) =>
        resolveQualityPage(qItem, qReferer)
          .catch(() => null)
          .then((s) => {
            if (s) partial.push(fmt(s));
            return s;
          })
      )
    );

    const seen = {};
    const streams = [];
    for (const s of results) {
      if (!s || !s.url || seen[s.url]) continue;
      seen[s.url] = true;
      streams.push(fmt(s));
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
function getStreams(tmdbId, mediaType, season, episode) {
  const partial = [];
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "moviesda", getStreams };
