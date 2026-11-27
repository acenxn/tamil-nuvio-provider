"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};
const cheerio = require("cheerio-without-node-native");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
function tmdbFetch(pathAndQuery, options) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetch(base + pathAndQuery, options);
        if (res.ok) return res;
      } catch (e) {
      }
    }
    return { ok: false, status: 0, json: () => Promise.resolve(null), text: () => Promise.resolve("") };
  });
}
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,*/*;q=0.9",
  "Accept-Language": "en-US,en;q=0.5"
};
const CATALOG = [
  // ── Pokémon ──────────────────────────────────────────────────────────────
  // Episode sub-blog: thengamoodipse.blogspot.com
  // Episode URL: .../S{S}E{E}.html
  {
    keys: ["pok\xE9mon", "pokemon", "pocket monsters"],
    type: "season-subpages",
    homeUrl: "https://thengamoodipsh.blogspot.com/",
    lang: "Tamil"
  },
  // ── Ben 10 (Classic 2005) ────────────────────────────────────────────────
  // Episode sub-blog: thengamooditoons.blogspot.com
  {
    keys: ["ben 10"],
    type: "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-classic.html",
    lang: "Tamil"
  },
  // ── Ben 10: Alien Force ──────────────────────────────────────────────────
  {
    keys: ["ben 10: alien force", "ben 10 alien force", "ben ten alien force"],
    type: "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-alien-force.html",
    lang: "Tamil"
  },
  // ── Ben 10: Ultimate Alien ───────────────────────────────────────────────
  {
    keys: ["ben 10: ultimate alien", "ben 10 ultimate alien"],
    type: "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-ultimate-alien.html",
    lang: "Tamil"
  },
  // ── Ben 10: Omniverse ────────────────────────────────────────────────────
  {
    keys: ["ben 10: omniverse", "ben 10 omniverse"],
    type: "inline",
    pageUrl: "https://thengamoodibenh.blogspot.com/2021/06/ben-10-omniverse.html",
    lang: "Tamil"
  },
  // ── Jackie Chan Adventures ───────────────────────────────────────────────
  // Episode sub-blog: thengamoodiajc.blogspot.com
  {
    keys: ["jackie chan adventures"],
    type: "season-subpages",
    homeUrl: "https://thengamoodiajch.blogspot.com/",
    lang: "Tamil"
  },
  // ── Avatar: The Last Airbender ───────────────────────────────────────────
  // Episode sub-blog: thengamoodialabe.blogspot.com
  // Uses "Book" (season) and "Chapter" (episode): b{S}c{E}-*.html
  {
    keys: ["avatar: the last airbender", "avatar the last airbender", "avatar"],
    type: "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/avatar-last-airbender.html",
    scheme: "book-chapter",
    lang: "Tamil"
  },
  // ── Dragon Booster ───────────────────────────────────────────────────────
  // Episode sub-blog: thengamoodidbe.blogspot.com
  {
    keys: ["dragon booster"],
    type: "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/dragon-booster.html",
    lang: "Tamil"
  },
  // ── Timon & Pumbaa ───────────────────────────────────────────────────────
  // Episode sub-blog: thengamooditap.blogspot.com
  {
    keys: [
      "timon and pumbaa",
      "timon and pumba",
      "timon & pumbaa",
      "timon & pumba",
      "the lion king's timon & pumbaa"
    ],
    type: "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/timon-and-pumba.html",
    lang: "Tamil"
  },
  // ── Power Rangers: Dino Thunder ──────────────────────────────────────────
  {
    keys: ["power rangers: dino thunder", "power rangers dino thunder"],
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-dino-thunder_13.html",
    lang: "Tamil"
  },
  // ── Power Rangers: Ninja Storm ───────────────────────────────────────────
  {
    keys: ["power rangers: ninja storm", "power rangers ninja storm"],
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-ninja-storm.html",
    lang: "Tamil"
  },
  // ── Power Rangers: Mystic Force ──────────────────────────────────────────
  {
    keys: ["power rangers: mystic force", "power rangers mystic force"],
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-mystic-force.html",
    lang: "Tamil"
  },
  // ── Power Rangers: S.P.D. ────────────────────────────────────────────────
  {
    keys: ["power rangers: s.p.d.", "power rangers spd", "power rangers s.p.d."],
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-spd.html",
    lang: "Tamil"
  }
];
function cleanTitle(str) {
  return (str || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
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
  return n * 2 / (wa.size + wb.size);
}
function decodeUnicodeEscapes(str) {
  return str.replace(
    /\\u([0-9a-fA-F]{4})/g,
    (_, code) => String.fromCharCode(parseInt(code, 16))
  );
}
function fetchHtml(_0) {
  return __async(this, arguments, function* (url, extraHeaders = {}) {
    const res = yield fetch(url, {
      headers: __spreadValues(__spreadValues({}, HEADERS), extraHeaders),
      redirect: "follow"
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.text();
  });
}
function fetchTmdbDetails(tmdbId, mediaType) {
  return __async(this, null, function* () {
    try {
      const ep = mediaType === "movie" ? "movie" : "tv";
      const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}`;
      const res = yield tmdbFetch(url, { headers: HEADERS });
      if (!res.ok) return null;
      const d = yield res.json();
      return {
        title: mediaType === "movie" ? d.title || d.original_title || "" : d.name || d.original_name || "",
        year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null
      };
    } catch (e) {
      return null;
    }
  });
}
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
  return bestSim >= 0.5 ? best : null;
}
function findEpisodeUrl($, season, episode, scheme) {
  const S = season;
  const E = episode;
  const patterns = [
    // s1e1 or s01e01 (case-insensitive)
    new RegExp(`/s0*${S}e0*${E}(?:[^0-9]|$)`, "i"),
    // S1E1.html (Pokémon exact)
    new RegExp(`/S${S}E${E}\\.html`, "i"),
    // b1c1 (Avatar – Book/Chapter)
    new RegExp(`/b0*${S}c0*${E}(?:[^0-9]|$)`, "i")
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
function fetchSeasonPageUrl(homeUrl, seasonNum) {
  return __async(this, null, function* () {
    const html = yield fetchHtml(homeUrl);
    const $ = cheerio.load(html);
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
  });
}
function resolveEpisodeUrl(entry, seasonNum, episodeNum) {
  return __async(this, null, function* () {
    let pageUrl;
    if (entry.type === "season-subpages") {
      pageUrl = yield fetchSeasonPageUrl(entry.homeUrl, seasonNum);
      if (!pageUrl) return null;
    } else {
      pageUrl = entry.pageUrl;
    }
    const html = yield fetchHtml(pageUrl);
    const $ = cheerio.load(html);
    return findEpisodeUrl($, seasonNum, episodeNum, entry.scheme);
  });
}
function extractBloggerToken(html) {
  const m = html.match(/blogger\.com\/video\.g\?token=([A-Za-z0-9_=-]+)/);
  return m ? m[1] : null;
}
function extractGoogleVideoUrl(token) {
  return __async(this, null, function* () {
    const html = yield fetchHtml(
      `https://www.blogger.com/video.g?token=${token}`,
      { "Referer": "https://www.blogger.com/" }
    );
    const startIdx = html.indexOf("https://rr");
    if (startIdx < 0) return null;
    const endIdx = html.indexOf("&quot;", startIdx);
    if (endIdx < 0) return null;
    const rawUrl = html.substring(startIdx, endIdx);
    return decodeUnicodeEscapes(rawUrl).replace(/&amp;/g, "&");
  });
}
function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  return __async(this, null, function* () {
    try {
      const details = yield fetchTmdbDetails(tmdbId, mediaType);
      if (!(details == null ? void 0 : details.title)) return [];
      const entry = matchCatalog(details.title);
      if (!entry) return [];
      const episodeUrl = yield resolveEpisodeUrl(entry, seasonNum, episodeNum);
      if (!episodeUrl) return [];
      const episodeHtml = yield fetchHtml(episodeUrl);
      const token = extractBloggerToken(episodeHtml);
      if (!token) return [];
      const videoUrl = yield extractGoogleVideoUrl(token);
      if (!videoUrl) return [];
      const title = mediaType === "movie" ? details.title : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
      return [
        {
          name: `ThengaMoodi [${entry.lang}] (MP4 360p)`,
          title,
          url: videoUrl,
          quality: "360p",
          headers: {
            "Referer": "https://www.blogger.com/",
            "Origin": "https://www.blogger.com",
            "User-Agent": UA
          },
          subtitles: [],
          provider: "thengamoodi",
          type: "mp4"
        }
      ];
    } catch (e) {
      return [];
    }
  });
}
module.exports = { name: "thengamoodi", getStreams };
