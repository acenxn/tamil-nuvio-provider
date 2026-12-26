/**
 * thengamoodi.js
 *
 * Nuvio provider for thengamoodi.blogspot.com — Tamil-dubbed classic cartoons.
 *
 * Exports: { getStreams }
 *
 * Usage:
 *   const { getStreams } = require('./thengamoodi.js');
 *   const streams = await getStreams(tmdbId, 'tv', 1, 1);
 *
 * Site structure:
 *   Main blog (thengamoodi.blogspot.com)
 *     └── Show post → sub-blog with seasons/episodes
 *                        └── Episode page (thengamoodi*.blogspot.com)
 *                               └── <iframe src="blogger.com/video.g?token=...">
 *                                      └── googlevideo.com/videoplayback MP4 URL
 *
 * Video extraction:
 *   1. Fetch episode page → extract blogger.com/video.g token from iframe src
 *   2. Fetch video.g?token=… (server-rendered HTML, no JS required)
 *   3. Parse the googlevideo.com URL (encoded with \\u003d/\\u0026 escapes)
 *   4. Decode → direct MP4 stream URL (itag=18, 360p, expires ~8 h)
 *
 * No credentials required. No DRM, Cloudflare, or authentication bypass.
 * All content is publicly accessible on Blogger.
 */

"use strict";

const cheerio = require("cheerio-without-node-native");

// ── Constants ─────────────────────────────────────────────────────────────────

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
  "Accept":          "text/html,application/xhtml+xml,*/*;q=0.9",
  "Accept-Language": "en-US,en;q=0.5",
};

// ── Show Catalog ──────────────────────────────────────────────────────────────
//
// Each entry describes a show and how to navigate to its episodes.
//
// type "inline":
//   All episodes (across all seasons) are listed on a single page (pageUrl).
//   Episode links are found by URL pattern:
//     s{S}e{E}-*.html   (most shows)
//     S{S}E{E}.html     (Pokémon)
//     b{S}c{E}-*.html   (Avatar – "Book" / "Chapter")
//
// type "season-subpages":
//   A home blog lists one post per season. The correct season post is found
//   by matching "Season {N}" in the link text, then its episode list is
//   scraped using the same URL patterns.

const CATALOG = [
  // ── Pokémon ──────────────────────────────────────────────────────────────
  // Episode sub-blog: thengamoodipse.blogspot.com
  // Episode URL: .../S{S}E{E}.html
  {
    keys:    ["pokémon", "pokemon", "pocket monsters"],
    type:    "season-subpages",
    homeUrl: "https://thengamoodipsh.blogspot.com/",
    lang:    "Tamil",
  },

  // ── Ben 10 (Classic 2005) ────────────────────────────────────────────────
  // Episode sub-blog: thengamooditoons.blogspot.com
  {
    keys:    ["ben 10"],
    // Only the 2005 series: the 2016 reboot (also titled "Ben 10") is not on the site.
    years:   [2005, 2006],
    type:    "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-classic.html",
    lang:    "Tamil",
  },

  // ── Ben 10: Alien Force ──────────────────────────────────────────────────
  {
    keys:    ["ben 10: alien force", "ben 10 alien force", "ben ten alien force"],
    type:    "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-alien-force.html",
    lang:    "Tamil",
  },

  // ── Ben 10: Ultimate Alien ───────────────────────────────────────────────
  {
    keys:    ["ben 10: ultimate alien", "ben 10 ultimate alien"],
    type:    "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-ultimate-alien.html",
    lang:    "Tamil",
  },

  // ── Ben 10: Omniverse ────────────────────────────────────────────────────
  {
    keys:    ["ben 10: omniverse", "ben 10 omniverse"],
    type:    "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-omniverse.html",
    lang:    "Tamil",
  },

  // ── Jackie Chan Adventures ───────────────────────────────────────────────
  // Episode sub-blog: thengamoodiajc.blogspot.com
  // The season pages only link part of each season (Season 2: 13 of 39), but
  // every episode is a post on the episode blog, so episodes come from its feed.
  {
    keys:    ["jackie chan adventures"],
    type:    "season-subpages",
    homeUrl: "https://thengamoodiajch.blogspot.com/",
    episodeBlog: "thengamoodiajc.blogspot.com",
    lang:    "Tamil",
  },

  // ── Avatar: The Last Airbender ───────────────────────────────────────────
  // Episode sub-blog: thengamoodialabe.blogspot.com
  // Uses "Book" (season) and "Chapter" (episode): b{S}c{E}-*.html
  // The index page lists Book 1 only; all three Books are on the episode blog.
  {
    keys:    ["avatar: the last airbender", "avatar the last airbender", "avatar"],
    // Not the 2024 live-action series of the same name.
    years:   [2005],
    type:    "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/avatar-last-airbender.html",
    episodeBlog: "thengamoodialabe.blogspot.com",
    scheme:  "book-chapter",
    lang:    "Tamil",
  },

  // ── Dragon Booster ───────────────────────────────────────────────────────
  // Episode sub-blog: thengamoodidbe.blogspot.com
  {
    keys:    ["dragon booster"],
    type:    "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/dragon-booster.html",
    lang:    "Tamil",
  },

  // ── Timon & Pumbaa ───────────────────────────────────────────────────────
  // Episode sub-blog: thengamooditap.blogspot.com
  {
    keys:    [
      "timon and pumbaa", "timon and pumba",
      "timon & pumbaa",   "timon & pumba",
      "the lion king's timon & pumbaa",
    ],
    type:    "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/timon-and-pumba.html",
    lang:    "Tamil",
  },

  // ── Power Rangers (TMDB 2328: one show, each sub-series is a season) ─────
  // Each page numbers its episodes 1..N, which is TMDB's numbering within that
  // season. S.P.D. (TMDB season 13) has no episodes uploaded on the site.
  {
    keys:       ["power rangers"],
    years:      [1993],
    tmdbSeason: 11,
    type:       "inline",
    pageUrl:    "https://thengamoodipr.blogspot.com/2021/06/power-rangers-ninja-storm.html",
    lang:       "Tamil",
  },
  {
    keys:       ["power rangers"],
    years:      [1993],
    tmdbSeason: 12,
    type:       "inline",
    pageUrl:    "https://thengamoodipr.blogspot.com/2021/06/power-rangers-dino-thunder_13.html",
    lang:       "Tamil",
  },
  {
    keys:       ["power rangers"],
    years:      [1993],
    tmdbSeason: 14,
    type:       "inline",
    pageUrl:    "https://thengamoodipr.blogspot.com/2021/06/power-rangers-mystic-force.html",
    lang:       "Tamil",
  },

  // ── Power Rangers: Dino Thunder ──────────────────────────────────────────
  {
    keys:    ["power rangers: dino thunder", "power rangers dino thunder"],
    type:    "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-dino-thunder_13.html",
    lang:    "Tamil",
  },

  // ── Power Rangers: Ninja Storm ───────────────────────────────────────────
  {
    keys:    ["power rangers: ninja storm", "power rangers ninja storm"],
    type:    "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-ninja-storm.html",
    lang:    "Tamil",
  },

  // ── Power Rangers: Mystic Force ──────────────────────────────────────────
  {
    keys:    ["power rangers: mystic force", "power rangers mystic force"],
    type:    "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-mystic-force.html",
    lang:    "Tamil",
  },

  // ── Power Rangers: S.P.D. ────────────────────────────────────────────────
  {
    keys:    ["power rangers: s.p.d.", "power rangers spd", "power rangers s.p.d."],
    type:    "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-spd.html",
    lang:    "Tamil",
  },
];

// ── Utilities ─────────────────────────────────────────────────────────────────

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

function titleSimilarity(a, b) {
  const ca = cleanTitle(a);
  const cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.85;
  const wa = new Set(ca.split(" "));
  const wb = new Set(cb.split(" "));
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return (n * 2) / (wa.size + wb.size);
}

/**
 * Decode \\uXXXX JSON unicode escapes present in Blogger's HTML output.
 * e.g. \\u003d → = and \\u0026 → &
 */
function decodeUnicodeEscapes(str) {
  return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, code) =>
    String.fromCharCode(parseInt(code, 16))
  );
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

// One retry: Blogger occasionally drops a request, and any failure here
// otherwise ends the whole lookup with no stream.
async function fetchHtml(url, extraHeaders = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { ...HEADERS, ...extraHeaders },
        redirect: "follow",
      });
      if (res.ok) return res.text();
      lastErr = new Error(`HTTP ${res.status} for ${url}`);
      if (res.status === 404) break;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ── TMDB ──────────────────────────────────────────────────────────────────────

async function fetchTmdbDetails(tmdbId, mediaType) {
  try {
    const ep  = mediaType === "movie" ? "movie" : "tv";
    const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}`;
    const res = await tmdbFetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    // Episode counts of the regular seasons (season 0 = specials is skipped),
    // used to turn TMDB S/E into an absolute episode number.
    const seasonCounts = {};
    for (const s of (d.seasons || [])) {
      if (s && s.season_number > 0) seasonCounts[s.season_number] = s.episode_count || 0;
    }
    return {
      title: mediaType === "movie"
        ? (d.title || d.original_title || "")
        : (d.name  || d.original_name  || ""),
      year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null,
      seasonCounts,
    };
  } catch {
    return null;
  }
}

// ── Catalog lookup ────────────────────────────────────────────────────────────

/**
 * Find the catalog entry that best matches a TMDB title.
 * Returns the entry or null if no reasonable match exists.
 */
function matchCatalog(title, year, seasonNum) {
  if (!title) return null;
  const clean = cleanTitle(title);

  let best = null;
  let bestSim = 0;

  for (const entry of CATALOG) {
    if (entry.years && year && !entry.years.includes(year)) continue;
    if (entry.tmdbSeason && Number(seasonNum) !== entry.tmdbSeason) continue;
    for (const key of entry.keys) {
      const ck = cleanTitle(key);
      // A key that only extends the title is a different show:
      // "Ben 10" must not match "ben 10 alien force".
      if (ck !== clean && ck.includes(clean)) continue;
      const sim = titleSimilarity(clean, key);
      if (sim > bestSim) {
        bestSim = sim;
        best = entry;
      }
    }
  }

  // Require strong title match (avoids "Dragon Ball" matching "Dragon Booster" at 0.5)
  return bestSim >= 0.85 ? best : null;
}

// ── Episode navigation ────────────────────────────────────────────────────────

/**
 * Find the URL of a specific episode link within a Cheerio-parsed page.
 *
 * Handles multiple URL naming conventions:
 *   s{S}e{E}[-...]     most shows   (e.g. s1e1-dark-hand.html)
 *   S{S}E{E}.html      Pokémon      (e.g. S1E1.html)
 *   b{S}c{E}[-...]     Avatar       (e.g. b1c1-boy-in-iceberg.html)
 */
function findEpisodeUrl($, season, episode, scheme) {
  // Build patterns for this season/episode pair
  const S = season;
  const E = episode;
  const patterns = [
    // s1e1 or s01e01 (case-insensitive), optionally behind a show prefix
    // such as af-s1e1-… (Alien Force), ua-… (Ultimate Alien), ov-… (Omniverse)
    new RegExp(`/(?:[a-z]+-)?s0*${S}e0*${E}(?:[^0-9]|$)`, "i"),
    // S1E1.html (Pokémon exact)
    new RegExp(`/S${S}E${E}\\.html`, "i"),
    // b1c1 (Avatar – Book/Chapter)
    new RegExp(`/b0*${S}c0*${E}(?:[^0-9]|$)`, "i"),
  ];

  let found = null;
  $("a[href]").each((_, el) => {
    if (found) return;
    const href = $(el).attr("href") || "";
    if (patterns.some((p) => p.test(href))) {
      found = href;
    }
  });
  return found;
}

/**
 * For "season-subpages" shows (Pokémon, Jackie Chan):
 *   1. Fetch the home blog (which lists one post per season).
 *   2. Find the post whose link text matches "Season {seasonNum}".
 *   3. Return that URL so its episodes can be scraped next.
 */
async function fetchSeasonPageUrl(homeUrl, seasonNum) {
  const html = await fetchHtml(homeUrl);
  const $    = cheerio.load(html);

  const pattern = new RegExp(`season\\s+0*${seasonNum}\\b`, "i");
  let seasonUrl = null;

  $("a[href]").each((_, el) => {
    if (seasonUrl) return;
    const text = $(el).text().trim();
    const href = $(el).attr("href") || "";
    if (pattern.test(text) && href.includes("blogspot.com")) {
      seasonUrl = href;
    }
  });

  return seasonUrl;
}

/**
 * High-level helper: given a catalog entry, season, and episode,
 * return the URL of the individual episode page.
 */
/**
 * Episode post links of an index page, in page order, deduplicated.
 * Episode posts are dated Blogger URLs (/YYYY/MM/slug.html) on the show's
 * episode sub-blog, i.e. the host most of those links point to.
 */
function listEpisodeLinks($, pageUrl) {
  const links = [];
  const seen = {};
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "")
      .replace(/^http:/, "https:").replace(/^https:\/\/www\./, "https://")
      .split("#")[0].split("?")[0];
    if (!/^https:\/\/[a-z0-9-]+\.blogspot\.com\/\d{4}\/\d{2}\/[^/]+\.html$/i.test(href)) return;
    if (href === pageUrl.replace(/^http:/, "https:") || seen[href]) return;
    seen[href] = true;
    links.push({ url: href, text: $(el).text().trim() });
  });
  const hostCount = {};
  for (const l of links) { const h = l.url.split("/")[2]; hostCount[h] = (hostCount[h] || 0) + 1; }
  let host = null;
  for (const h in hostCount) if (!host || hostCount[h] > hostCount[host]) host = h;
  return links.filter((l) => l.url.split("/")[2] === host);
}

// ── Episode-title matching ───────────────────────────────────────────────────
//
// The index pages label every link with the episode's English title, which is
// far more reliable than the post slugs. Titles are compared on letters/digits
// only, with character-bigram similarity, so "Benwolf" = "Ben Wolf",
// "Fool's Gold" = "Fools Gold" and typos like "Perplexhahedron" still match.
// A "(2)" / "Part 2" number must agree, so multi-part episodes never swap.

function episodePart(name) {
  const m = (name || "").toLowerCase().match(/(?:\(|\bpart\s*)(\d+)\)?/);
  return m ? Number(m[1]) : null;
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

function squashTitle(name) {
  return (name || "").toLowerCase()
    .replace(/\(\d+\)|\bpart\s*\d+/g, "")
    // "Ben Four Good Buddy" = "Ben 4 Good Buddy"
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => String(NUMBER_WORDS[w]))
    .replace(/\b(the|a|an|and|of)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function bigramSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = {};
  for (let i = 0; i < a.length - 1; i++) { const g = a.substr(i, 2); grams[g] = (grams[g] || 0) + 1; }
  let common = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.substr(i, 2);
    if (grams[g] > 0) { grams[g]--; common++; }
  }
  return (2 * common) / (a.length - 1 + b.length - 1);
}

const TITLE_MATCH = 0.8;

function episodeTitleScore(tmdbName, linkText) {
  if (episodePart(tmdbName) !== episodePart(linkText)) return 0;
  return bigramSimilarity(squashTitle(tmdbName), squashTitle(linkText));
}

/** The link whose text is this TMDB episode's title, or null. */
function episodeByTitle(links, tmdbName) {
  if (!tmdbName || /^episode\s*\d+$/i.test(tmdbName.trim())) return null;
  let best = null;
  let bestScore = 0;
  for (const l of links) {
    const s = episodeTitleScore(tmdbName, l.text);
    if (s > bestScore) { bestScore = s; best = l; }
  }
  return bestScore >= TITLE_MATCH ? best : null;
}

async function fetchTmdbSeasonNames(tmdbId, seasonNum) {
  try {
    const res = await tmdbFetch(`/tv/${tmdbId}/season/${seasonNum}?api_key=${TMDB_KEY}`, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    const names = {};
    for (const ep of ((d && d.episodes) || [])) names[ep.episode_number] = ep.name || "";
    return names;
  } catch (e) {
    return null;
  }
}

/**
 * Map TMDB S/E onto the index page's episode list by absolute position.
 * Only trusted when the page has exactly as many episodes as TMDB's regular
 * seasons: the site's own slugs are unreliable (unnumbered "and-then-there-was-10",
 * mislabelled "af-s1e2-alone-together" for S2E2) and its season split can differ
 * from TMDB's (Omniverse: site 5×10 + 30, TMDB 8×10).
 */
function episodeByPosition(links, seasonCounts, seasonNum, episodeNum) {
  if (!seasonCounts || !seasonCounts[seasonNum] || episodeNum > seasonCounts[seasonNum]) return null;
  let total = 0;
  let before = 0;
  for (const s in seasonCounts) {
    total += seasonCounts[s];
    if (Number(s) < seasonNum) before += seasonCounts[s];
  }
  if (total !== links.length) return null;
  return links[before + episodeNum - 1] || null;
}

/**
 * The link the site's own slug numbers as S{S}E{E}, reading the page in order
 * and repairing slugs that are missing ("3-krakken", "and-then-there-was-10")
 * or contradict their neighbours ("af-s1e2-alone-together" between S2E1 and S2E3).
 */
function episodeBySlugSequence(links, seasonNum, episodeNum) {
  let s = 1;
  let e = 0;
  for (const l of links) {
    const slug = l.url.split("/").pop();
    const m = slug.match(/(?:^|-)s(\d+)[es](\d+)(?:\D|$)/i);
    const ps = m ? Number(m[1]) : null;
    const pe = m ? Number(m[2]) : null;
    if (ps === s && pe === e + 1) { e = pe; }
    else if (ps === s + 1 && pe === 1) { s = ps; e = 1; }
    else { e++; }
    if (s === seasonNum && e === episodeNum) return l;
  }
  return null;
}

/**
 * Pick the episode link for TMDB S/E on an "inline" index page:
 *   1. by episode title (TMDB name ↔ link text),
 *   2. else by absolute position when the page and TMDB have the same total,
 *   3. else by the page's own (repaired) S/E numbering.
 * A fallback pick is dropped when its title is clearly another TMDB episode of
 * this season, e.g. TMDB's "Secret of the Omnitrix (3)", which the site lacks,
 * must not turn into the next episode.
 */
function pickInlineEpisode(links, seasonCounts, seasonNames, seasonNum, episodeNum) {
  const wanted = seasonNames && seasonNames[episodeNum];
  const byTitle = episodeByTitle(links, wanted);
  if (byTitle) return byTitle.url;

  const cand = episodeByPosition(links, seasonCounts, seasonNum, episodeNum)
            || episodeBySlugSequence(links, seasonNum, episodeNum);
  if (!cand) return null;
  if (seasonNames) {
    for (const n in seasonNames) {
      if (Number(n) !== episodeNum && episodeTitleScore(seasonNames[n], cand.text) >= TITLE_MATCH) return null;
    }
  }
  return cand.url;
}

/**
 * Episode posts of one season from an episode blog's JSON feed.
 *
 * Post titles start with a code and then the episode title:
 *   "B2C5 Avatar Day", "B214 City of Walls…" (Avatar: B{book}…),
 *   "S2E39 Through the Rabbit Hole" (Jackie Chan: S{season}…).
 * The code's first digit is the season; its episode part is not reliable
 * (Jackie Chan numbers by production order), so episodes are ordered by the
 * post slug (s2e1-…, b2c14 / b214-…), which follows broadcast order.
 */
async function listFeedEpisodes(blog, seasonNum) {
  const posts = [];
  const pageSize = 150;
  for (let start = 1; start <= 1 + pageSize * 4; start += pageSize) {
    const res = await fetch(
      `https://${blog}/feeds/posts/summary?alt=json&max-results=${pageSize}&start-index=${start}`,
      { headers: HEADERS }
    );
    if (!res.ok) break;
    const d = await res.json();
    const entries = (d && d.feed && d.feed.entry) || [];
    for (const e of entries) {
      const alt = (e.link || []).find((l) => l.rel === "alternate");
      const title = (e.title && e.title.$t) || "";
      if (alt && alt.href) posts.push({ url: alt.href.replace(/^http:/, "https:"), title });
    }
    if (entries.length < pageSize) break;
  }

  const out = [];
  for (const p of posts) {
    const code = p.title.match(/^\s*([BS])(\d)[A-Z]?\d*\s+(.*)$/i);
    if (!code || Number(code[2]) !== seasonNum) continue;
    const slug = p.url.split("/").pop();
    // s2e39 / s2s7 / b2c5 / b214 → episode 39 / 7 / 5 / 14
    const sm = slug.match(/^[a-z]+(\d)[a-z]?(\d+)/i);
    out.push({ url: p.url, text: code[3].trim(), order: sm ? Number(sm[2]) : 9999 });
  }
  out.sort((a, b) => a.order - b.order);
  return out;
}

async function resolveEpisodeUrl(entry, seasonNum, episodeNum, seasonCounts, seasonNames) {
  // Shows whose index pages are incomplete: use every post on the episode blog.
  if (entry.episodeBlog) {
    try {
      const links = await listFeedEpisodes(entry.episodeBlog, seasonNum);
      if (links.length) {
        const only = {};
        if (seasonCounts && seasonCounts[seasonNum]) only[seasonNum] = seasonCounts[seasonNum];
        const url = pickInlineEpisode(links, only, seasonNames, seasonNum, episodeNum);
        if (url) return url;
      }
    } catch (e) {}
  }

  let pageUrl;

  if (entry.type === "season-subpages") {
    // 1. Find the season page on the home blog
    pageUrl = await fetchSeasonPageUrl(entry.homeUrl, seasonNum);
    if (!pageUrl) return null;
  } else {
    // All episodes are on one page
    pageUrl = entry.pageUrl;
  }

  // 2. Scrape the page for the episode link
  const html = await fetchHtml(pageUrl);
  const $    = cheerio.load(html);
  if (entry.type === "inline" && entry.scheme !== "book-chapter") {
    const links = listEpisodeLinks($, pageUrl);
    // A page holding a single TMDB season (Power Rangers) counts only that season.
    let counts = seasonCounts;
    if (entry.tmdbSeason) {
      counts = {};
      if (seasonCounts && seasonCounts[seasonNum]) counts[seasonNum] = seasonCounts[seasonNum];
    }
    if (links.length) return pickInlineEpisode(links, counts, seasonNames, seasonNum, episodeNum);
  }
  return findEpisodeUrl($, seasonNum, episodeNum, entry.scheme);
}

// ── Blogger video extraction ──────────────────────────────────────────────────

/**
 * Extract the Blogger video token from an episode page's HTML.
 *
 * The token appears as an iframe src:
 *   <iframe src="https://www.blogger.com/video.g?token={TOKEN}&origin=...">
 */
function extractBloggerToken(html) {
  const m = html.match(/blogger\.com\/video\.g\?token=([A-Za-z0-9_=-]+)/);
  return m ? m[1] : null;
}

/**
 * Fetch the Blogger video player page (video.g?token=…) and extract the
 * direct googlevideo.com MP4 URL embedded in its server-rendered HTML.
 *
 * The URL in the HTML looks like:
 *   &quot;https://rr1---sn-*.googlevideo.com/videoplayback?expire=XXX&...&quot;
 *
 * Where = → = and & → & after unicode-escape decoding.
 */
async function extractGoogleVideoUrl(token) {
  const html = await fetchHtml(
    `https://www.blogger.com/video.g?token=${token}`,
    { "Referer": "https://www.blogger.com/" }
  );

  // The URL is delimited by &quot; in the HTML.
  // It contains the literal sequences = (=) and & (&).
  // We find the first googlevideo.com URL and take everything up to the
  // next &quot; delimiter.
  const startIdx = html.indexOf("https://rr");
  if (startIdx < 0) return null;

  const endIdx = html.indexOf("&quot;", startIdx);
  if (endIdx < 0) return null;

  const rawUrl = html.substring(startIdx, endIdx);

  // Decode unicode escapes (= → =, & → &) and HTML entities
  return decodeUnicodeEscapes(rawUrl)
    .replace(/&amp;/g, "&");
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Fetch a playable stream for a TMDB title from thengamoodi.blogspot.com.
 *
 * Compatible with the All-in-One-Nuvio provider interface.
 *
 * @param {string|number} tmdbId     TMDB ID of the content.
 * @param {"movie"|"tv"}  mediaType  Content type ("tv" for all shows here).
 * @param {number}        [seasonNum=1]   Season / Book number (1-based).
 * @param {number}        [episodeNum=1]  Episode / Chapter number (1-based).
 *
 * @returns {Promise<Array>} Array of stream objects, or [] on any failure.
 *
 * Stream object shape:
 * {
 *   name:      string,   // e.g. "ThengaMoodi [Tamil] (MP4 360p)"
 *   title:     string,   // e.g. "Ben 10 - S01E01"
 *   url:       string,   // direct googlevideo.com MP4 URL (~8 h expiry)
 *   quality:   "360p",
 *   headers:   { Referer, Origin, User-Agent },
 *   subtitles: [],       // site has no subtitle tracks
 *   provider:  "thengamoodi",
 *   type:      "mp4",
 * }
 */
async function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  try {
    // ── 1. Resolve title from TMDB ───────────────────────────────────────────
    const details = await fetchTmdbDetails(tmdbId, mediaType);
    if (!details?.title) return [];

    // ── 2. Match against the known catalog ───────────────────────────────────
    const entry = matchCatalog(details.title, details.year, seasonNum);
    if (!entry) return [];   // show not in catalog

    // ── 3. Navigate to the episode page ─────────────────────────────────────
    const seasonNames = (entry.type === "inline" || entry.episodeBlog)
      ? await fetchTmdbSeasonNames(tmdbId, seasonNum) : null;
    const episodeUrl = await resolveEpisodeUrl(entry, Number(seasonNum), Number(episodeNum), details.seasonCounts, seasonNames);
    if (!episodeUrl) return [];

    // ── 4. Extract the Blogger video token from the episode page ─────────────
    const episodeHtml = await fetchHtml(episodeUrl);
    const token = extractBloggerToken(episodeHtml);
    if (!token) return [];

    // ── 5. Fetch the video.g player page and get the googlevideo URL ─────────
    const videoUrl = await extractGoogleVideoUrl(token);
    if (!videoUrl) return [];

    // ── 6. Build the stream object ───────────────────────────────────────────
    const title =
      mediaType === "movie"
        ? details.title
        : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;

    const description = [
      `🎬 ${title}`,
      "🎞️ 360p • MP4",
      "⚡ Source: ThengaMoodi",
      `🎧 Audio: ${entry.lang}`,
    ].join("\n");

    return [
      {
        name:        `ThengaMoodi [${entry.lang}] (MP4 360p)`,
        title,
        description,
        url:         videoUrl,
        quality:     `360p • MP4\n🎧 ${entry.lang}`,
        headers:     {
          "Referer":    "https://www.blogger.com/",
          "Origin":     "https://www.blogger.com",
          "User-Agent": UA,
        },
        subtitles:   [],
        provider:    "thengamoodi",
        type:        "mp4",
      },
    ];
  } catch {
    return [];
  }
}

module.exports = { name: "thengamoodi", getStreams };
