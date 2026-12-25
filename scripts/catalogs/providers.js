/**
 * Per-provider catalog scrapers for all 9 Tamil Nuvio providers.
 * Each scraper returns standardized Stremio/Nuvio MetaPreview arrays keyed by
 * Stremio media type ("movie" | "series").
 */

"use strict";

const cheerio = require("cheerio-without-node-native");
const {
  decodeEntities,
  normalizeImageUrl,
  parseScrapedTitle,
  fetchText,
  fetchJson,
  getTmdbById,
  searchTmdb,
  tmdbToMeta,
  mapPool,
  dedupeMetas,
} = require("./tmdb");

// Helper: enrich scraped { title, year, poster } entries via TMDB
async function enrichScrapedItems(rawItems, stremioType, concurrency = 6) {
  const metas = await mapPool(rawItems, concurrency, async (item) => {
    const parsed = parseScrapedTitle(item.title);
    const year = item.year || parsed.year || null;
    const d = await searchTmdb(parsed.title, stremioType, year);
    if (!d) return null;
    return tmdbToMeta(d, stremioType, {
      name: parsed.title,
      poster: item.poster,
      releaseInfo: year ? String(year) : "",
    });
  });
  return dedupeMetas(metas);
}

// Helper: enrich items with known TMDB IDs
async function enrichByTmdbIds(entries, stremioType, concurrency = 6) {
  const seen = new Set();
  const unique = [];
  for (const e of entries) {
    if (!e || !e.tmdbId || seen.has(String(e.tmdbId))) continue;
    seen.add(String(e.tmdbId));
    unique.push(e);
  }
  const metas = await mapPool(unique, concurrency, async (e) => {
    const d = await getTmdbById(e.tmdbId, stremioType);
    if (d) {
      return tmdbToMeta(d, stremioType, {
        name: e.title,
        poster: e.poster,
        background: e.background,
        releaseInfo: e.year ? String(e.year) : "",
        genres: e.genres,
        description: e.description,
      });
    }
    // Fallback to tmdb:<id> if TMDB details lookup fails
    if (!e.title) return null;
    const meta = { id: `tmdb:${e.tmdbId}`, type: stremioType, name: e.title };
    if (e.poster) meta.poster = normalizeImageUrl(e.poster);
    if (e.background) meta.background = normalizeImageUrl(e.background);
    if (e.year) meta.releaseInfo = String(e.year);
    if (e.genres && e.genres.length) meta.genres = e.genres;
    if (e.description) meta.description = e.description;
    return meta;
  });
  return dedupeMetas(metas);
}

// ── 1 & 2. Torofilm WP sites: AnimeSalt & AnimeWorld ─────────────────────────

async function scrapeTorofilmListing(baseUrl, section, maxPages = 4) {
  const items = [];
  const seen = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const url = page === 1 ? `${baseUrl}/${section}/` : `${baseUrl}/${section}/page/${page}/`;
    let html;
    try {
      html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const $ = cheerio.load(html);
    let pageCount = 0;
    $("article").each((_, el) => {
      const $el = $(el);
      const href = $el.find("a").first().attr("href") || "";
      const title = decodeEntities($el.find(".entry-title, h2, h3").first().text());
      const img = normalizeImageUrl(
        $el.find("img").first().attr("data-src") || $el.find("img").first().attr("src") || ""
      );
      const yearText = $el.find(".year, .date").first().text().trim();
      const ym = yearText.match(/\b((?:19|20)\d{2})\b/);
      if (!title || !href || seen.has(href)) return;
      seen.add(href);
      items.push({ title, poster: img, year: ym ? Number(ym[1]) : null });
      pageCount++;
    });
    if (pageCount === 0) break;
  }
  return items;
}

async function scrapeAnimeSalt() {
  const [rawMovies, rawSeries] = await Promise.all([
    scrapeTorofilmListing("https://animesalt.cx", "movies", 4),
    scrapeTorofilmListing("https://animesalt.cx", "series", 4),
  ]);
  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies, "movie"),
    enrichScrapedItems(rawSeries, "series"),
  ]);
  return { movie, series };
}

async function scrapeAnimeWorld() {
  const [rawMovies, rawSeries] = await Promise.all([
    scrapeTorofilmListing("https://watchanimeworld.one", "movies", 4),
    scrapeTorofilmListing("https://watchanimeworld.one", "series", 4),
  ]);
  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies, "movie"),
    enrichScrapedItems(rawSeries, "series"),
  ]);
  return { movie, series };
}

// ── 3. PirateXPlay (slugs carry exact TMDB IDs) ──────────────────────────────

async function scrapePirateXPlayCategory(category, pathPrefix, maxPages = 4) {
  const baseUrl = "https://piratexplay.cc";
  const entries = [];
  const seenIds = new Set();

  for (let page = 1; page <= maxPages; page++) {
    const url = page === 1
      ? `${baseUrl}/category/${category}`
      : `${baseUrl}/category/${category}?page=${page}`;
    let html;
    try {
      html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const $ = cheerio.load(html);
    let pageFound = 0;
    $(`a[href*="/${pathPrefix}/"]`).each((_, el) => {
      const href = $(el).attr("href") || "";
      const m = href.match(new RegExp(`/${pathPrefix}/([^/?#]+)-(\\d+)/?$`));
      if (!m) return;
      const tmdbId = m[2];
      if (seenIds.has(tmdbId)) return;
      seenIds.add(tmdbId);
      const slugTitle = m[1]
        .replace(/-season-\d+$/i, "")
        .replace(/-(?:19|20)\d{2}$/, "")
        .replace(/-/g, " ")
        .trim();
      entries.push({ tmdbId, title: slugTitle });
      pageFound++;
    });
    if (pageFound === 0) break;
  }
  return entries;
}

async function scrapePirateXPlay() {
  const [movieEntries, seriesEntries] = await Promise.all([
    scrapePirateXPlayCategory("movie", "movies", 4),
    scrapePirateXPlayCategory("series", "series", 4),
  ]);
  const [movie, series] = await Promise.all([
    enrichByTmdbIds(movieEntries, "movie"),
    enrichByTmdbIds(seriesEntries, "series"),
  ]);
  return { movie, series };
}

// ── 4. Ls2allAnimes (Hugging Face JSON API with exact TMDB IDs) ──────────────

async function scrapeLs2allAnimes() {
  const API = "https://ls2allanimesource-ls2allanimes-api.hf.space";
  const headers = {
    Origin: "https://www.ls2allanimes.fun",
    Referer: "https://www.ls2allanimes.fun/",
  };

  async function fetchPages(endpoint, listKey, pages = 2, pageSize = 50) {
    const out = [];
    for (let page = 1; page <= pages; page++) {
      try {
        const data = await fetchJson(`${API}/api/${endpoint}?page=${page}&page_size=${pageSize}`, {
          headers,
          timeoutMs: 20000,
        });
        const list = (data && Array.isArray(data[listKey])) ? data[listKey] : [];
        if (!list.length) break;
        for (const item of list) {
          if (!item || !item.tmdb_id) continue;
          out.push({
            tmdbId: String(item.tmdb_id),
            title: item.title || "",
            year: item.release_year || null,
            poster: item.poster || "",
            background: item.backdrop || "",
            genres: Array.isArray(item.genres) ? item.genres : [],
            description: item.description || "",
          });
        }
      } catch (e) {
        if (page === 1) throw e;
        break;
      }
    }
    return out;
  }

  const [movieEntries, seriesEntries] = await Promise.all([
    fetchPages("movies", "movies", 2, 50),
    fetchPages("tvshows", "tv_shows", 2, 50),
  ]);
  const [movie, series] = await Promise.all([
    enrichByTmdbIds(movieEntries, "movie"),
    enrichByTmdbIds(seriesEntries, "series"),
  ]);
  return { movie, series };
}

// ── 5. ThengaMoodi (curated Tamil-dubbed classic cartoons) ───────────────────

const THENGAMOODI_SHOWS = [
  { title: "Pokémon", year: 1997, tmdbId: 60572 },
  { title: "Ben 10", year: 2005, tmdbId: 4686 },
  { title: "Ben 10: Alien Force", year: 2008, tmdbId: 6594 },
  { title: "Ben 10: Ultimate Alien", year: 2010, tmdbId: 33134 },
  { title: "Ben 10: Omniverse", year: 2012, tmdbId: 44374 },
  { title: "Jackie Chan Adventures", year: 2000, tmdbId: 240 },
  { title: "Avatar: The Last Airbender", year: 2005, tmdbId: 246 },
  { title: "Dragon Booster", year: 2004, tmdbId: 2158 },
  { title: "Timon & Pumbaa", year: 1995, tmdbId: 3918 },
  { title: "Power Rangers", year: 1993, tmdbId: 2328 },
];

async function scrapeThengaMoodi() {
  const series = await enrichByTmdbIds(THENGAMOODI_SHOWS, "series", 5);
  return { series };
}

// ── 6. TamilGun (movies) ─────────────────────────────────────────────────────

async function scrapeTamilGun() {
  const baseUrl = "https://tamilgun.now";
  const paths = [
    "/video-category/hd-movies/",
    "/video-category/dubbed-movies/",
  ];
  const raw = [];
  const seen = new Set();

  for (const catPath of paths) {
    for (let page = 1; page <= 3; page++) {
      const url = page === 1 ? `${baseUrl}${catPath}` : `${baseUrl}${catPath}page/${page}/`;
      let html;
      try {
        html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
      } catch (e) {
        if (page === 1 && catPath === paths[0]) throw e;
        break;
      }
      const $ = cheerio.load(html);
      let count = 0;
      $('a[href*="/video/"]').each((_, el) => {
        const $a = $(el);
        const href = $a.attr("href") || "";
        if (!href || seen.has(href)) return;
        const imgEl = $a.find("img").first();
        const imgAlt = decodeEntities(imgEl.attr("alt") || "").trim();
        const imgSrc = normalizeImageUrl(imgEl.attr("data-src") || imgEl.attr("src") || "");
        const fullText = decodeEntities($a.text()).replace(/\s+/g, " ").trim();
        const ym = fullText.match(/\b((?:19|20)\d{2})\b/);
        const slugMatch = href.match(/\/video\/([^/?#]+)\/?$/);
        const slugTitle = slugMatch ? slugMatch[1].replace(/-/g, " ") : "";
        const title = (imgAlt.length > 1 ? imgAlt : slugTitle).trim();
        if (!title) return;
        seen.add(href);
        raw.push({ title, poster: imgSrc, year: ym ? Number(ym[1]) : null });
        count++;
      });
      if (count === 0) break;
    }
  }

  const movie = await enrichScrapedItems(raw, "movie");
  return { movie };
}

// ── 7. TamilYogi (movies & web series) ───────────────────────────────────────

function extractTamilYogiLinks(html) {
  const out = [];
  const seen = new Set();
  const re = /<h2[^>]*>\s*<a\s+href="(https?:\/\/(?:www\.)?1tamilyogi\.ro\/[^"]+)"[^>]*?title="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    if (seen.has(href) || /\/(category|tag|page)\//.test(href)) continue;
    seen.add(href);
    out.push({ href, title: decodeEntities(m[2]) });
  }
  if (!out.length) {
    const $ = cheerio.load(html);
    $("h2 a, h3 a, .post a").each((_, el) => {
      const href = $(el).attr("href") || "";
      const title = decodeEntities($(el).attr("title") || $(el).text());
      if (!href || !title || seen.has(href) || /\/(category|tag|page)\//.test(href)) return;
      if (!href.includes("1tamilyogi.ro/")) return;
      seen.add(href);
      out.push({ href, title });
    });
  }
  return out;
}

async function scrapeTamilYogi() {
  const baseUrl = "https://1tamilyogi.ro";
  const movieCats = [
    "/category/tamil-new-movies-hd/",
    "/category/tamil-dubbed-movies/",
  ];
  const seriesCats = [
    "/category/tamil-web-series/",
  ];

  async function scrapeCats(cats, maxPages, isSeries, maxUnique = 60) {
    const items = [];
    const seenTitle = new Set();
    let anySuccess = false;
    let firstErr = null;
    for (const cat of cats) {
      for (let page = 1; page <= maxPages && items.length < maxUnique; page++) {
        const url = page === 1 ? `${baseUrl}${cat}` : `${baseUrl}${cat}page/${page}/`;
        let html;
        try {
          html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
          anySuccess = true;
        } catch (e) {
          if (!firstErr) firstErr = e;
          break;
        }
        const links = extractTamilYogiLinks(html);
        if (!links.length) break;
        for (const l of links) {
          if (!isSeries && /season\s*\d+|epi(?:sode)?\s*\d+/i.test(l.title)) continue;
          const parsed = parseScrapedTitle(l.title);
          const key = parsed.title.toLowerCase();
          if (!key || seenTitle.has(key)) continue;
          seenTitle.add(key);
          items.push({ title: l.title, year: parsed.year });
        }
      }
    }
    if (!anySuccess && firstErr) throw firstErr;
    return items;
  }

  const [rawMovies, rawSeries] = await Promise.all([
    scrapeCats(movieCats, 3, false, 80),
    scrapeCats(seriesCats, 15, true, 35),
  ]);
  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies, "movie"),
    enrichScrapedItems(rawSeries, "series"),
  ]);
  return { movie, series };
}

// ── 8. MovieRulz (movies) ────────────────────────────────────────────────────

async function scrapeMovieRulz() {
  const baseUrl = "https://www.5movierulz.equipment";
  const urls = [
    `${baseUrl}/category/tamil-featured`,
    `${baseUrl}/category/tamil-featured/page/2`,
  ];
  const raw = [];
  const seen = new Set();

  for (let i = 0; i < urls.length; i++) {
    let html;
    try {
      html = await fetchText(urls[i], { headers: { Referer: `${baseUrl}/` }, timeoutMs: 12000 });
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
    const cardRe = /<div\s+class="cont_display">[\s\S]*?<a\b([^>]+)>/gi;
    let m;
    let count = 0;
    while ((m = cardRe.exec(html))) {
      const attrs = m[1];
      const hrefM = attrs.match(/\bhref="([^"]+)"/i);
      if (!hrefM) continue;
      const href = hrefM[1];
      if (!/^https?:\/\/(?:www\.)?5movierulz\.[a-z0-9.-]+\/[^"]+\.html$/i.test(href) || seen.has(href)) continue;
      seen.add(href);
      const titleM = attrs.match(/\btitle="([^"]*)"/i);
      const title = decodeEntities(titleM ? titleM[1] : "").replace(/\s+/g, " ").trim();
      if (!title) continue;
      raw.push({ title });
      count++;
    }
    if (count === 0) break;
  }

  const movie = await enrichScrapedItems(raw, "movie");
  return { movie };
}

// ── 9. Einthusan (via EinthusanTV Stremio addon catalog) ─────────────────────

async function scrapeEinthusan() {
  const base = "https://einthusan.asaddon.com/tamil/catalog/movie/tamil_board";
  const urls = [`${base}.json`, `${base}/skip=100.json`];
  const metas = [];

  for (let i = 0; i < urls.length; i++) {
    try {
      const data = await fetchJson(urls[i], { timeoutMs: 15000 });
      const list = (data && Array.isArray(data.metas)) ? data.metas : [];
      for (const m of list) {
        if (!m || !m.id || !m.name) continue;
        // Keep standard IMDb/TMDB IDs so Nuvio resolves metadata & stream plugins cleanly
        if (!/^(tt\d+|tmdb:\d+)$/.test(m.id)) continue;
        const item = {
          id: m.id,
          type: "movie",
          name: m.name,
        };
        if (m.poster) item.poster = normalizeImageUrl(m.poster);
        if (m.background) item.background = normalizeImageUrl(m.background);
        if (m.releaseInfo) item.releaseInfo = String(m.releaseInfo);
        if (m.imdbRating) item.imdbRating = String(m.imdbRating);
        if (Array.isArray(m.genres) && m.genres.length) item.genres = m.genres;
        if (m.description) item.description = m.description;
        metas.push(item);
      }
      if (list.length < 20) break;
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
  }

  return { movie: dedupeMetas(metas) };
}

// ── 10. TamilCrow (movies) ───────────────────────────────────────────────────

async function scrapeTamilCrow() {
  const baseUrl = "https://www.tamilcrow1.com";
  const urls = [
    `${baseUrl}/category/tamil-movies/`,
    `${baseUrl}/category/tamil-movies/page/2/`,
  ];
  const raw = [];
  const seen = new Set();

  for (let i = 0; i < urls.length; i++) {
    let html;
    try {
      html = await fetchText(urls[i], { headers: { Referer: `${baseUrl}/` }, timeoutMs: 12000 });
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
    const re = /class="post-listing-title"\s+href="(https?:\/\/(?:www\.)?[0-9]*tamilcrow[0-9]*\.[a-z]+\/[^"]+)"\s+title="([^"]+)"/gi;
    let m;
    let count = 0;
    while ((m = re.exec(html))) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      const title = decodeEntities(m[2]).replace(/\s+/g, " ").trim();
      if (!title || /episode|season|day \d+|live stream|vijay tv|serial|web series/i.test(title)) continue;
      raw.push({ title });
      count++;
    }
    if (count === 0) break;
  }

  const movie = await enrichScrapedItems(raw, "movie");
  return { movie };
}

// ── 11. India4Movies (movies) ────────────────────────────────────────────────

async function scrapeIndia4Movies() {
  const baseUrl = "https://go.india4movies.cloud";
  const urls = [
    `${baseUrl}/category/tamil-movies/`,
    `${baseUrl}/category/tamil-movies/page/2/`,
  ];
  const raw = [];
  const seen = new Set();

  for (let i = 0; i < urls.length; i++) {
    let html;
    try {
      html = await fetchText(urls[i], { headers: { Referer: `${baseUrl}/` }, timeoutMs: 12000 });
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
    const re = /<h2[^>]*class="[^"]*title[^"]*"[^>]*>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    let count = 0;
    while ((m = re.exec(html))) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      const fullTitle = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (!fullTitle) continue;
      // "Haiwaan (2026) 1080p | 720p | 480p WEB-HDRip [Hindi + Multi Audio]" -> "Haiwaan (2026)"
      const ym = fullTitle.match(/^(.*?\(\d{4}\))/);
      const title = ym ? ym[1].trim() : fullTitle.replace(/\[[^\]]*\]/g, "").replace(/\|.*$/, "").trim();
      if (!title) continue;
      raw.push({ title });
      count++;
    }
    if (count === 0) break;
  }

  const movie = await enrichScrapedItems(raw, "movie");
  return { movie };
}

// ── 12. Moviesda (movies) ────────────────────────────────────────────────────

async function scrapeMoviesda() {
  const baseUrl = "https://moviesda38.com";
  const year = new Date().getFullYear();
  const urls = [
    `${baseUrl}/tamil-${year}-movies/`,
    `${baseUrl}/tamil-${year}-movies/?page=2`,
  ];
  const raw = [];
  const seen = new Set();

  for (let i = 0; i < urls.length; i++) {
    let html;
    try {
      html = await fetchText(urls[i], { headers: { Referer: `${baseUrl}/` }, timeoutMs: 12000 });
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
    const re = /<a[^>]+href="([^"#]+-movie\/)"[^>]*>([\s\S]{0,120}?)<\/a>/gi;
    let m;
    let count = 0;
    while ((m = re.exec(html))) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const title = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (!title || title.length < 2) continue;
      raw.push({ title });
      count++;
    }
    if (count === 0) break;
  }

  const movie = await enrichScrapedItems(raw, "movie");
  return { movie };
}

// ── Helper: fetch live rotating domains from phisher98/TVVVV ─────────────────

let _liveDomains = null;
async function getLiveDomains() {
  if (_liveDomains) return _liveDomains;
  try {
    _liveDomains = await fetchJson("https://cdn.jsdelivr.net/gh/phisher98/TVVVV/domains.json", { timeoutMs: 8000 });
  } catch (_) {
    _liveDomains = {};
  }
  return _liveDomains || {};
}

function cleanMultiReleaseTitle(rawTitle) {
  let s = decodeEntities(String(rawTitle || "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  const ym = s.match(/^(.*?\((?:19|20)\d{2}\))/);
  if (ym) return ym[1].trim();
  const sm = s.match(/^(.*?)\s*\(?\bSeason\s*\d+/i);
  if (sm) {
    const y2 = s.match(/\b((?:19|20)\d{2})\b/);
    return y2 ? `${sm[1].trim()} (${y2[1]})` : sm[1].trim();
  }
  return s.replace(/\[[^\]]*\]/g, " ").replace(/\|.*$/, "").replace(/\s+/g, " ").trim();
}

// ── 13. 4KHDHub (Tamil-only 4K movies + series) ──────────────────────────────

async function scrape4KHDHub() {
  const doms = await getLiveDomains();
  const baseUrl = String(doms["4khdhub"] || "https://4khdhub.lol").replace(/\/+$/, "");
  const rawMovies = [];
  const rawSeries = [];
  const seen = new Set();

  for (const url of [`${baseUrl}/?s=Tamil`, `${baseUrl}/page/2/?s=Tamil`, `${baseUrl}/page/3/?s=Tamil`]) {
    let html;
    try {
      html = await fetchText(url, { headers: { Referer: `${baseUrl}/` }, timeoutMs: 12000 });
    } catch (e) {
      if (url.endsWith("/?s=Tamil")) throw e;
      break;
    }
    const cardRe = /<a[^>]+href="([^"]+)"[^>]*class="[^"]*movie-card[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = cardRe.exec(html))) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const body = m[2];
      if (!/\btamil\b/i.test(body)) continue;
      const tM = body.match(/class="movie-card-title"[^>]*>([^<]+)</i);
      if (!tM) continue;
      const title = decodeEntities(tM[1]).trim();
      const metaM = body.match(/class="movie-card-meta"[^>]*>([\s\S]*?)</i);
      const metaTxt = metaM ? metaM[1] : "";
      const yM = metaTxt.match(/\b((?:19|20)\d{2})\b/);
      const year = yM ? Number(yM[1]) : null;
      const isSeries = /-series-/i.test(href) || /\bS0?\d+/i.test(metaTxt);
      (isSeries ? rawSeries : rawMovies).push({ title, year });
    }
  }

  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies, "movie"),
    enrichScrapedItems(rawSeries, "series"),
  ]);
  return { movie, series };
}

// ── 14. HDHub4u (Tamil-only movies + series) ─────────────────────────────────

async function scrapeHDHub4u() {
  const doms = await getLiveDomains();
  const baseUrl = String(doms.hdhub4u || doms.HDHUB4u || "https://new19.hdhub4u.cl").replace(/\/+$/, "");
  const urls = [
    `${baseUrl}/`,
    `${baseUrl}/category/south-hindi-movies/`,
    `${baseUrl}/category/south-hindi-movies/page/2/`,
  ];
  const rawMovies = [];
  const rawSeries = [];
  const seen = new Set();

  for (let i = 0; i < urls.length; i++) {
    let html;
    try {
      html = await fetchText(urls[i], { headers: { Referer: `${baseUrl}/` }, timeoutMs: 15000 });
    } catch (e) {
      if (i === 0) throw e;
      break;
    }
    const re = /<figcaption[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
      const full = decodeEntities(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (!full || seen.has(full) || !/\btamil\b/i.test(full)) continue;
      seen.add(full);
      const isSeries = /\b(season\s*\d+|series|episode|s0?\d+e0?\d+)\b/i.test(full);
      const title = cleanMultiReleaseTitle(full);
      if (!title) continue;
      if (isSeries) {
        if (rawSeries.length < 40) rawSeries.push({ title });
      } else if (rawMovies.length < 60) {
        rawMovies.push({ title });
      }
    }
  }

  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies, "movie"),
    enrichScrapedItems(rawSeries, "series"),
  ]);
  return { movie, series };
}

// ── 15. MoviesDrive (movies + series) ────────────────────────────────────────

async function scrapeMoviesDrive() {
  const doms = await getLiveDomains();
  const baseUrl = String(doms.moviesdrive || "https://new7.moviesdrive.cyou").replace(/\/+$/, "");
  const posts = await fetchJson(`${baseUrl}/wp-json/wp/v2/posts?per_page=60&_fields=title,link`, { timeoutMs: 15000 });
  const rawMovies = [];
  const rawSeries = [];
  const seen = new Set();

  for (const post of Array.isArray(posts) ? posts : []) {
    const full = decodeEntities((post && post.title && post.title.rendered) || "").trim();
    const link = (post && post.link) || "";
    if (!full || seen.has(link || full)) continue;
    seen.add(link || full);
    const isSeries = /\b(season\s*\d+|series|s0?\d+\s*ep|episode)\b/i.test(full + " " + link);
    const title = cleanMultiReleaseTitle(full);
    if (!title) continue;
    (isSeries ? rawSeries : rawMovies).push({ title });
  }

  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawMovies.slice(0, 50), "movie"),
    enrichScrapedItems(rawSeries.slice(0, 40), "series"),
  ]);
  return { movie, series };
}

// ── 17. DesiFlix (Stremio JSON catalog -> TMDB/IMDb enrichment) ──────────────

async function scrapeDesiFlix() {
  const base = "https://manifest.desitvhub.eu.org/catalog";
  const [mData, sData] = await Promise.all([
    fetchJson(`${base}/movie/dsx-movies.json`, { timeoutMs: 12000 }).catch(() => ({ metas: [] })),
    fetchJson(`${base}/series/dsx-web.json`, { timeoutMs: 12000 }).catch(() => ({ metas: [] })),
  ]);

  const toRaw = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((x) => x && x.name)
      .slice(0, 50)
      .map((x) => {
        const yM = String(x.releaseInfo || "").match(/\b((?:19|20)\d{2})\b/);
        return {
          title: String(x.name).trim(),
          year: yM ? Number(yM[1]) : null,
          poster: x.poster || "",
        };
      });

  const [movie, series] = await Promise.all([
    enrichScrapedItems(toRaw(mData && mData.metas), "movie"),
    enrichScrapedItems(toRaw(sData && sData.metas), "series"),
  ]);
  return { movie, series };
}

// ── 18. AnimeSky (movies + series from sitemap) ──────────────────────────────

async function scrapeAnimeSky() {
  const idxXml = await fetchText("https://animesky.app/sitemap_index.xml", { timeoutMs: 12000 });
  const locRe = /<loc>(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?<\/loc>/gi;
  const subMaps = [];
  let lm;
  while ((lm = locRe.exec(idxXml))) subMaps.push(lm[1].trim());

  const parseSub = async (url, kind) => {
    const xml = await fetchText(url, { timeoutMs: 15000 });
    const items = [];
    const re = /<loc>(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?<\/loc>/gi;
    let m;
    while ((m = re.exec(xml))) {
      const u = m[1].trim();
      const sm = u.match(/\/(?:movies|series)\/([^/]+)\/?$/i);
      if (!sm) continue;
      const slug = sm[1];
      const title = slug.replace(/-/g, " ").replace(/\s+/g, " ").trim();
      if (title.length >= 2) items.push({ title, kind });
    }
    return items.reverse(); // newest entries are at the end of Yoast sitemaps
  };

  const movieMap = subMaps.find((u) => /movies-sitemap/i.test(u));
  const seriesMap = subMaps.find((u) => /series-sitemap/i.test(u));
  const [rawM, rawS] = await Promise.all([
    movieMap ? parseSub(movieMap, "movie").catch(() => []) : [],
    seriesMap ? parseSub(seriesMap, "series").catch(() => []) : [],
  ]);

  const [movie, series] = await Promise.all([
    enrichScrapedItems(rawM.slice(0, 45), "movie"),
    enrichScrapedItems(rawS.slice(0, 50), "series"),
  ]);
  return { movie, series };
}

async function scrapeTamilGunDubbed() {
  const baseUrl = "https://tamilgun.now";
  const catPath = "/video-category/dubbed-movies/";
  const raw = [];
  const seen = new Set();

  for (let page = 1; page <= 4; page++) {
    const url = page === 1 ? `${baseUrl}${catPath}` : `${baseUrl}${catPath}page/${page}/`;
    let html;
    try {
      html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const $ = cheerio.load(html);
    let count = 0;
    $('a[href*="/video/"]').each((_, el) => {
      const $a = $(el);
      const href = $a.attr("href") || "";
      if (!href || seen.has(href)) return;
      const imgEl = $a.find("img").first();
      const imgAlt = decodeEntities(imgEl.attr("alt") || "").trim();
      const imgSrc = normalizeImageUrl(imgEl.attr("data-src") || imgEl.attr("src") || "");
      const fullText = decodeEntities($a.text()).replace(/\s+/g, " ").trim();
      const ym = fullText.match(/\b((?:19|20)\d{2})\b/);
      const slugMatch = href.match(/\/video\/([^/?#]+)\/?$/);
      const slugTitle = slugMatch ? slugMatch[1].replace(/-/g, " ") : "";
      const title = (imgAlt.length > 1 ? imgAlt : slugTitle).trim();
      if (!title) return;
      seen.add(href);
      raw.push({ title, poster: imgSrc, year: ym ? Number(ym[1]) : null });
      count++;
    });
    if (count === 0) break;
  }

  return enrichScrapedItems(raw, "movie");
}

async function scrapeTamilYogiDubbed() {
  const baseUrl = "https://1tamilyogi.ro";
  const cat = "/category/tamil-dubbed-movies/";
  const raw = [];
  const seenTitle = new Set();

  for (let page = 1; page <= 4 && raw.length < 70; page++) {
    const url = page === 1 ? `${baseUrl}${cat}` : `${baseUrl}${cat}page/${page}/`;
    let html;
    try {
      html = await fetchText(url, { headers: { Referer: `${baseUrl}/` } });
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const links = extractTamilYogiLinks(html);
    if (!links.length) break;
    for (const l of links) {
      if (/season\s*\d+|epi(?:sode)?\s*\d+/i.test(l.title)) continue;
      const parsed = parseScrapedTitle(l.title);
      const key = parsed.title.toLowerCase();
      if (!key || seenTitle.has(key)) continue;
      seenTitle.add(key);
      raw.push({ title: l.title, year: parsed.year });
    }
  }

  return enrichScrapedItems(raw, "movie");
}

const PROVIDER_CATALOGS = [
  { id: "animesalt",    name: "AnimeSalt",    types: ["movie", "series"], scrape: scrapeAnimeSalt },
  { id: "animeworld",   name: "AnimeWorld",   types: ["movie", "series"], scrape: scrapeAnimeWorld },
  { id: "animesky",     name: "AnimeSky",     types: ["movie", "series"], scrape: scrapeAnimeSky },
  { id: "piratexplay",  name: "PirateXPlay",  types: ["movie", "series"], scrape: scrapePirateXPlay },
  { id: "ls2allanimes", name: "Ls2allAnimes", types: ["movie", "series"], scrape: scrapeLs2allAnimes },
  { id: "thengamoodi",  name: "ThengaMoodi",  types: ["series"],          scrape: scrapeThengaMoodi },
  { id: "tamilgun",     name: "TamilGun",     types: ["movie"],           scrape: scrapeTamilGun },
  { id: "tamilyogi",    name: "TamilYogi",    types: ["movie"],           scrape: scrapeTamilYogi },
  { id: "movierulz",    name: "MovieRulz",    types: ["movie"],           scrape: scrapeMovieRulz },
  { id: "tamilcrow",    name: "TamilCrow",    types: ["movie"],           scrape: scrapeTamilCrow },
  { id: "india4movies", name: "India4Movies", types: ["movie"],           scrape: scrapeIndia4Movies },
  { id: "moviesda",     name: "Moviesda",     types: ["movie"],           scrape: scrapeMoviesda },
  { id: "4khdhub",      name: "4KHDHub",      types: ["movie", "series"], scrape: scrape4KHDHub },
  { id: "hdhub4u",      name: "HDHub4u",      types: ["movie", "series"], scrape: scrapeHDHub4u },
  { id: "moviesdrive",  name: "MoviesDrive",  types: ["movie", "series"], scrape: scrapeMoviesDrive },
  { id: "desiflix",     name: "DesiFlix",     types: ["movie", "series"], scrape: scrapeDesiFlix },
  { id: "einthusan",    name: "Einthusan",    types: ["movie"],           scrape: scrapeEinthusan },
];

module.exports = {
  PROVIDER_CATALOGS,
  enrichScrapedItems,
  enrichByTmdbIds,
  scrapeAnimeSalt,
  scrapeAnimeWorld,
  scrapeAnimeSky,
  scrapePirateXPlay,
  scrapeLs2allAnimes,
  scrapeThengaMoodi,
  scrapeTamilGun,
  scrapeTamilGunDubbed,
  scrapeTamilYogi,
  scrapeTamilYogiDubbed,
  scrapeMovieRulz,
  scrapeTamilCrow,
  scrapeIndia4Movies,
  scrapeMoviesda,
  scrape4KHDHub,
  scrapeHDHub4u,
  scrapeEinthusan,
};
