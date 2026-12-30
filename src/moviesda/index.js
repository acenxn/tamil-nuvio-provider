/**
 * moviesda.js
 *
 * Nuvio provider for moviesda38.com (Tamil movies, direct Cloudflare R2 MP4).
 * Exports: { getStreams }
 *
 * Flow: TMDB title+year -> direct URL fast path (/<slug>-<year>-tamil-movie/) or cached
 *       sitemap.xml + year / A-Z listing -> edition folder (Original / HD / PreDVD) ->
 *       quality folders (1080p / 720p / 480p / 360p) -> /download/<slug>/ ->
 *       view.kollyview.xyz/open/file/<id> -> play.onestream.today fast path
 *       (with download.kollydown.xyz / downloadpage.xyz -> fastbytes.xyz fallback)
 *       -> Cloudflare R2 direct MP4.
 */

const { extractUrlFilename, parseMediaSpecs } = require("../_shared/media-specs");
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
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 6000);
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

async function getText(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms);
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

function parseSlugTitle(url) {
  const slug = String(url || "").replace(/^https?:\/\/[^/]+\//i, "").replace(/\/+$/, "");
  const ym = slug.match(/-(\d{4})(?:-|$)/);
  const year = ym ? +ym[1] : null;
  const title = slug
    .replace(/-tamil-web-series.*$/i, "")
    .replace(/-tamil-movie.*$/i, "")
    .replace(/-web-series.*$/i, "")
    .replace(/-movie.*$/i, "")
    .replace(/-original.*$/i, "")
    .replace(/-\d{4}.*$/, "")
    .replace(/-/g, " ")
    .trim();
  return { title, year };
}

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

// Extract folder links inside <div class="f">...</div> plus any movie/quality/original links
function extractFolderLinks(html, baseUrl, pageUrl) {
  const out = [];
  const seen = {};
  const add = (url, label) => {
    if (!url || !label || seen[url] || url === pageUrl) return;
    if (/\/(tamil-\d{4}-movies|tamil-movies\/[a-z]|tamil-atoz|tamil-hd|tamil-web-series|moviesda-tamil|privacy|dmca|contact)/i.test(url)) return;
    if (/^(home|a-z|category|telegram|back|next|prev|\d+)$/i.test(label)) return;
    seen[url] = true;
    out.push({ url, label });
  };

  // Primary: <div class="f">...<a href="...">...</a></div>
  const fRe = /<div[^>]*class="[^"]*\bf\b[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"#]+)"[^>]*>([\s\S]{0,160}?)<\/a>/gi;
  let fm;
  while ((fm = fRe.exec(html))) {
    const url = resolveUrl(baseUrl, decodeEntities(fm[1]).trim());
    const label = decodeEntities(fm[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    add(url, label);
  }

  // Secondary: any link with -movie, -original, or resolution in path
  for (const x of extractLinks(html, baseUrl)) {
    if (/moviesda/i.test(x.url) && /(-movie\b|-original\b|-hd\b|1080p|720p|480p|360p)/i.test(x.url)) {
      add(x.url, x.label);
    }
  }
  return out;
}

// ── Movie discovery (direct URL fast path + cached sitemap.xml + year/A-Z) ───

const LISTING_CACHE_TTL_MS = 20 * 60 * 1000;
const listingCache = {};
let sitemapCache = null;

async function getSitemapCached() {
  const now = Date.now();
  if (sitemapCache && now < sitemapCache.exp) return sitemapCache.items;
  try {
    const { text } = await getText(`${BASE_URL}/sitemap.xml`, { Referer: BASE_URL + "/" });
    const items = [];
    const seen = {};
    const re = /<loc>([^<]+)<\/loc>/gi;
    let m;
    while ((m = re.exec(text))) {
      const url = decodeEntities(m[1]).trim();
      if (seen[url] || !/-tamil-movie\/?$/i.test(url)) continue;
      seen[url] = true;
      const parsed = parseSlugTitle(url);
      if (parsed.title && parsed.title.length >= 2) {
        items.push({ url, title: parsed.title, year: parsed.year });
      }
    }
    if (items.length) sitemapCache = { items, exp: now + LISTING_CACHE_TTL_MS };
    return items;
  } catch (e) {
    return [];
  }
}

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

function searchPrebuiltIndex(info) {
  const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.moviesda;
  if (!Array.isArray(idx) || !idx.length) return null;
  let best = null, bestScore = 0;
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
      if (score > bestScore) { bestScore = score; best = { url: rUrl, title: rTitle, year: rYear }; }
    }
  }
  return best && bestScore >= 0.85 ? best : null;
}

async function findMoviePage(info) {
  // 0. Pre-built sitemap index fast path (<1 ms, 0 network calls)
  const indexed = searchPrebuiltIndex(info);
  if (indexed) {
    try {
      const page = await getText(indexed.url, { Referer: BASE_URL + "/" });
      if (/-movie\/?$/i.test(page.url)) {
        const titleM = page.text.match(/<title>([^<]+)<\/title>/i);
        const title = titleM ? decodeEntities(titleM[1]).replace(/\s*Tamil Movie Download.*$/i, "").trim() : indexed.title;
        return { url: page.url, title, html: page.text };
      }
    } catch (e) {}
  }

  // 1. Direct URL fast path: /<slug>-<year>-tamil-movie/ (single request for most Tamil movies)
  const candidates = [];
  const seenCand = {};
  const addCand = (s) => {
    if (!s || !info.year) return;
    const u = `${BASE_URL}/${s}-${info.year}-tamil-movie/`;
    if (!seenCand[u]) { seenCand[u] = true; candidates.push(u); }
  };
  for (const t of info.titles) {
    addCand(slugify(t));
    addCand(slugify(cleanTitle(t)));
    const head = t.split(/[:\-–(]/)[0];
    addCand(slugify(head));
    addCand(slugify(cleanTitle(head)));
  }

  for (const u of candidates) {
    try {
      const page = await getText(u, { Referer: BASE_URL + "/" });
      if (!/-movie\/?$/i.test(page.url)) continue;
      const folders = extractFolderLinks(page.text, page.url, page.url);
      if (folders.length || /\/download\//i.test(page.text)) {
        const titleM = page.text.match(/<title>([^<]+)<\/title>/i);
        const title = titleM ? decodeEntities(titleM[1]).replace(/\s*Tamil Movie Download.*$/i, "").trim() : info.titles[0];
        return { url: page.url, title, html: page.text };
      }
    } catch (e) {}
  }

  // 2. Fallback: cached sitemap.xml + year listing pages (1-2) + A-Z letter page in parallel
  const urls = [];
  if (info.year && info.year >= 2012) {
    urls.push(`${BASE_URL}/tamil-${info.year}-movies/`);
    urls.push(`${BASE_URL}/tamil-${info.year}-movies/?page=2`);
  }
  const firstChar = (cleanTitle(info.titles[0]) || "").charAt(0);
  if (/^[a-z]$/.test(firstChar)) {
    urls.push(`${BASE_URL}/tamil-movies/${firstChar}/`);
  }

  const [sitemapItems, ...listPages] = await Promise.all([
    getSitemapCached(),
    ...urls.map(fetchListingCached),
  ]);

  let best = null, bestScore = 0;
  for (const items of [sitemapItems, ...listPages]) {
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

function pickBestEdition(folders) {
  if (!folders.length) return null;
  const rankEdition = (x) => {
    const s = (x.label + " " + x.url).toLowerCase();
    if (/original|web-?dl|hdrip/.test(s)) return 3;
    if (/hd/.test(s) && !/predvd|cam/.test(s)) return 2;
    if (/predvd/.test(s)) return 1;
    return 0;
  };
  return folders.slice().sort((a, b) => rankEdition(b) - rankEdition(a))[0];
}

// Validate final resolved URL & Content-Type (reject dead redirects like fastly.com or HTML error pages)
function isPlayableMediaUrl(url, contentType) {
  const u = String(url || "");
  if (!/^https?:\/\//i.test(u)) return false;
  const hostM = u.match(/^https?:\/\/([^/?#:]+)/i);
  const host = hostM ? hostM[1].toLowerCase() : "";
  const pathQ = u.replace(/^https?:\/\/[^/?#]+/i, "").toLowerCase();
  const ct = String(contentType || "").toLowerCase();

  if (host === "fastly.com" || host === "www.fastly.com") return false;
  if (ct.includes("text/html") || ct.includes("application/json") || ct.includes("text/plain")) return false;
  if (
    ct.includes("video/") ||
    ct.includes("audio/") ||
    ct.includes("application/octet-stream") ||
    ct.includes("binary/octet-stream") ||
    ct.includes("application/vnd.apple.mpegurl")
  ) {
    return true;
  }
  if (/\.(mp4|m3u8|mkv|webm|mov|avi|ts)(\?|$)/i.test(pathQ)) return true;
  if (/\b(southbytes|mvbytes|fastbytes|kollybytes|fileraja|skyvault|kollydown|downloadpage|moviespage|onestream|streamcdn)\b/i.test(host) && /\/files?\//i.test(pathQ)) {
    return true;
  }
  return false;
}

// Follow redirects & verify media headers using Range bytes=0-0 (avoids S3/R2 HEAD 403 and downloads only 1 byte)
async function resolveFinalMediaUrl(url, referer) {
  try {
    const r = await fetchT(url, {
      headers: Object.assign({}, HEADERS, { Referer: referer, Range: "bytes=0-0" }),
      redirect: "follow",
    }, 8000);
    const finalUrl = r.url || url;
    const ct = r.headers.get("content-type") || "";
    if ((r.status === 200 || r.status === 206) && isPlayableMediaUrl(finalUrl, ct)) {
      return finalUrl;
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function resolveOnestream(fileId, referer) {
  try {
    const osUrl = `https://play.onestream.today/stream/page/${fileId}`;
    const p = await getText(osUrl, { Referer: referer }, 8000);
    const candidates = [];
    const seen = {};
    const addSrc = (raw) => {
      const abs = resolveUrl(p.url, decodeEntities(raw).trim());
      if (abs && !seen[abs]) { seen[abs] = true; candidates.push(abs); }
    };
    let m;
    const srcRe = /<source[^>]+src=["']([^"']+)["']/gi;
    while ((m = srcRe.exec(p.text))) addSrc(m[1]);
    const vidRe = /<video[^>]+src=["']([^"']+)["']/gi;
    while ((m = vidRe.exec(p.text))) addSrc(m[1]);

    for (const raw of candidates) {
      const verified = await resolveFinalMediaUrl(raw, p.url);
      if (verified) return verified;
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function resolveDownloadPage(dlUrl, referer, qualityHint, labelHint) {
  const dlPage = await getText(dlUrl, { Referer: referer }, 8000);
  const fileLinks = extractLinks(dlPage.text, dlPage.url).filter((x) => /(?:download|open)\/file\/\d+/i.test(x.url));
  const idM = fileLinks.length
    ? fileLinks[0].url.match(/\/file\/(\d+)/i)
    : dlPage.text.match(/\/uploads\/shots\/(\d+)-/i);
  if (!fileLinks.length && !idM) return null;
  const fileLinkUrl = fileLinks.length ? fileLinks[0].url : dlPage.url;

  const pageSizeM = dlPage.text.match(/File\s*Size\s*:<\/strong>\s*([^<]+)/i);
  let size = extractSize(labelHint) || (pageSizeM ? extractSize(pageSizeM[1]) : "");
  const pageNameM = dlPage.text.match(/File\s*Name\s*:<\/strong>\s*([^<]+)/i);
  const pageFileName = pageNameM ? decodeEntities(pageNameM[1]).replace(/\s+/g, " ").trim() : "";
  const quality = extractQuality(qualityHint + " " + labelHint + " " + pageFileName);

  // Fast path 1: play.onestream.today/stream/page/<id> (probes all <video>/<source> tags)
  if (idM) {
    const osFinal = await resolveOnestream(idM[1], fileLinkUrl);
    if (osFinal) {
      return { url: osFinal, quality, size, label: labelHint, qualityHint, pageFileName };
    }
  }

  // Fast path 2: download.kollydown.xyz / movies.downloadpage.xyz -> fastbytes / kollybytes / southbytes / mvbytes -> verified R2/CDN media
  let serverHtml = "";
  let serverUrl = "";
  if (idM) {
    const pageHosts = [
      `https://download.kollydown.xyz/download/page/${idM[1]}`,
      `https://movies.downloadpage.xyz/download/page/${idM[1]}`,
    ];
    for (const pageUrl of pageHosts) {
      try {
        const p = await getText(pageUrl, { Referer: fileLinkUrl }, 8000);
        if (/(?:download|open)\.php/i.test(p.text)) {
          serverHtml = p.text;
          serverUrl = p.url;
          break;
        }
      } catch (e) {}
    }
  }

  if (!serverHtml && fileLinks.length) {
    const mid = await getText(fileLinks[0].url, { Referer: dlPage.url }, 8000);
    const next = extractLinks(mid.text, mid.url).find((x) => /download\/page\/\d+/i.test(x.url));
    if (!next) return null;
    const p = await getText(next.url, { Referer: mid.url }, 8000);
    serverHtml = p.text;
    serverUrl = p.url;
  }

  if (!size && serverHtml) {
    const srvSizeM = serverHtml.match(/File\s*Size\s*:<\/strong>\s*([^<]+)/i);
    if (srvSizeM) size = extractSize(srvSizeM[1]);
  }

  const mirrorLinks = extractLinks(serverHtml, serverUrl).filter((x) =>
    /(?:download|open)\.php\?(?:[^"']*&)?(?:dl|stream)=/i.test(x.url) ||
    /(?:southbytes|mvbytes|fastbytes|kollybytes|fileraja|skyvault)\.[a-z]+\/(?:open|download)\.php/i.test(x.url)
  );
  if (!mirrorLinks.length) return null;

  for (const link of mirrorLinks.slice(0, 4)) {
    const finalUrl = await resolveFinalMediaUrl(link.url, serverUrl);
    if (finalUrl) {
      return {
        url: finalUrl,
        quality,
        size,
        label: labelHint,
        qualityHint,
        pageFileName,
      };
    }
  }
  return null;
}

async function resolveQualityPage(qItem, referer) {
  const qPage = await getText(qItem.url, { Referer: referer });
  const allDlLinks = extractLinks(qPage.text, qPage.url).filter((x) => /\/download\//i.test(x.url));
  const dlLinks = allDlLinks.filter((x) => !/\bsample\b/i.test(x.label + " " + x.url));
  const chosen = dlLinks[0] || allDlLinks[0];
  if (!chosen) return null;
  return resolveDownloadPage(chosen.url, qPage.url, qItem.label + " " + qItem.url, chosen.label);
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function getStreamsInner(tmdbId, mediaType, season, episode, emit) {
  emit = typeof emit === "function" ? emit : function () {};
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

    const folders = extractFolderLinks(movie.html, movie.url, movie.url);
    let qLinks = folders.filter((x) => /(?:1080p|720p|480p|360p)/i.test(x.label + " " + x.url));
    let qReferer = movie.url;

    // Most movie pages have an edition folder (e.g. /leo-movie-original-hd/ or /king-hq-predvd-movie/) first.
    if (!qLinks.length && folders.length) {
      const edition = pickBestEdition(folders);
      if (edition) {
        const edPage = await getText(edition.url, { Referer: movie.url });
        qReferer = edPage.url;
        qLinks = extractFolderLinks(edPage.text, edPage.url, edPage.url);
        // Handle rare pages where edition directly lists /download/ links
        if (!qLinks.length) {
          const directDls = extractLinks(edPage.text, edPage.url).filter((x) => /\/download\//i.test(x.url));
          if (directDls.length) {
            const s = await resolveDownloadPage(directDls[0].url, edPage.url, edition.label, directDls[0].label).catch(() => null);
            if (s) {
              const stream = formatStream(s, movie.title);
              emit(stream);
              return [stream];
            }
          }
        }
      }
    }

    if (!qLinks.length) return [];
    qLinks.sort((a, b) => (QUALITY_RANK[extractQuality(b.label + " " + b.url)] || 0) - (QUALITY_RANK[extractQuality(a.label + " " + a.url)] || 0));
    const topQ = qLinks.slice(0, 3);

    const results = await Promise.all(
      topQ.map((qItem) =>
        resolveQualityPage(qItem, qReferer)
          .catch(() => null)
          .then((s) => {
            if (s) emit(formatStream(s, movie.title));
            return s;
          })
      )
    );

    const seen = {};
    const streams = [];
    for (const s of results) {
      if (!s || !s.url || seen[s.url]) continue;
      seen[s.url] = true;
      streams.push(formatStream(s, movie.title));
    }
    streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
    return streams;
  } catch (e) {
    return [];
  }
}

function formatStream(s, movieTitle) {
  const urlFn = extractUrlFilename(s.url);
  const cleanPageFn = s.pageFileName ? s.pageFileName.replace(/^Moviesda\.[A-Za-z]+\s*-\s*/i, "").trim() : "";
  const filename = urlFn || (cleanPageFn ? (/\.mp4$/i.test(cleanPageFn) ? cleanPageFn : cleanPageFn + ".mp4") : "");
  const releaseMeta = [urlFn, cleanPageFn, s.label, s.qualityHint].filter(Boolean).join(" ");
  const specs = parseMediaSpecs(releaseMeta, { container: "MP4", quality: s.quality });

  return {
    name: `Moviesda [R2] (${s.quality})`,
    title: movieTitle,
    description: [
      `🎬 ${movieTitle}`,
      `🎞️ ${specs.video.join(" • ")}${s.size ? ` • ${s.size}` : ""}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      "⚡ Source: Moviesda • Cloudflare R2",
      "🎧 Audio: Tamil",
    ].filter(Boolean).join("\n"),
    url: s.url,
    quality: `${s.quality} • MP4 • R2\n${s.size ? `📦 ${s.size} • ` : ""}🎧 Tamil`,
    size: s.size || undefined,
    filename: filename || undefined,
    releaseMeta: releaseMeta || undefined,
    headers: {},
    subtitles: [],
    provider: "moviesda",
    type: "mp4",
  };
}

const OVERALL_DEADLINE_MS = 25000;
function qRank(q) { return QUALITY_RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0; }
function byQuality(list) { return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality)); }
function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  const seenPartial = {};
  const emit = (streamObj) => {
    if (!streamObj || !streamObj.url || seenPartial[streamObj.url]) return;
    seenPartial[streamObj.url] = true;
    partial.push(streamObj);
    if (typeof onStream === "function") {
      try { onStream(streamObj); } catch (e) {}
    }
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, emit).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "moviesda", getStreams };
