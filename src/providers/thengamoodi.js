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
  {
    keys:    ["jackie chan adventures"],
    type:    "season-subpages",
    homeUrl: "https://thengamoodiajch.blogspot.com/",
    lang:    "Tamil",
  },

  // ── Avatar: The Last Airbender ───────────────────────────────────────────
  // Episode sub-blog: thengamoodialabe.blogspot.com
  // Uses "Book" (season) and "Chapter" (episode): b{S}c{E}-*.html
  {
    keys:    ["avatar: the last airbender", "avatar the last airbender", "avatar"],
    type:    "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/avatar-last-airbender.html",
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

function cleanTitle(str) {
  return (str || "")
    .toLowerCase()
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

async function fetchHtml(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: { ...HEADERS, ...extraHeaders },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

// ── TMDB ──────────────────────────────────────────────────────────────────────

async function fetchTmdbDetails(tmdbId, mediaType) {
  try {
    const ep  = mediaType === "movie" ? "movie" : "tv";
    const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}`;
    const res = await tmdbFetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      title: mediaType === "movie"
        ? (d.title || d.original_title || "")
        : (d.name  || d.original_name  || ""),
      year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null,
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
function matchCatalog(title) {
  if (!title) return null;
  const clean = cleanTitle(title);

  let best = null;
  let bestSim = 0;

  for (const entry of CATALOG) {
    for (const key of entry.keys) {
      const sim = titleSimilarity(clean, key);
      if (sim > bestSim) {
        bestSim = sim;
        best = entry;
      }
    }
  }

  // Accept match only above a reasonable threshold
  return bestSim >= 0.5 ? best : null;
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
    // s1e1 or s01e01 (case-insensitive)
    new RegExp(`/s0*${S}e0*${E}(?:[^0-9]|$)`, "i"),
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
async function resolveEpisodeUrl(entry, seasonNum, episodeNum) {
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
    const entry = matchCatalog(details.title);
    if (!entry) return [];   // show not in catalog

    // ── 3. Navigate to the episode page ─────────────────────────────────────
    const episodeUrl = await resolveEpisodeUrl(entry, seasonNum, episodeNum);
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

    return [
      {
        name:      `ThengaMoodi [${entry.lang}] (MP4 360p)`,
        title,
        url:       videoUrl,
        quality:   "360p",
        headers:   {
          "Referer":    "https://www.blogger.com/",
          "Origin":     "https://www.blogger.com",
          "User-Agent": UA,
        },
        subtitles: [],
        provider:  "thengamoodi",
        type:      "mp4",
      },
    ];
  } catch {
    return [];
  }
}

module.exports = { name: "thengamoodi", getStreams };
