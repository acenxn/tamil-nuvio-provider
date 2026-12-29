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

// src/thengamoodi/index.js
var cheerio = require("cheerio-without-node-native");
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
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
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,*/*;q=0.9",
  "Accept-Language": "en-US,en;q=0.5"
};
var CATALOG = [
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
    // Only the 2005 series: the 2016 reboot (also titled "Ben 10") is not on the site.
    years: [2005, 2006],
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
  // The season pages only link part of each season (Season 2: 13 of 39), but
  // every episode is a post on the episode blog, so episodes come from its feed.
  {
    keys: ["jackie chan adventures"],
    type: "season-subpages",
    homeUrl: "https://thengamoodiajch.blogspot.com/",
    episodeBlog: "thengamoodiajc.blogspot.com",
    lang: "Tamil"
  },
  // ── Avatar: The Last Airbender ───────────────────────────────────────────
  // Episode sub-blog: thengamoodialabe.blogspot.com
  // Uses "Book" (season) and "Chapter" (episode): b{S}c{E}-*.html
  // The index page lists Book 1 only; all three Books are on the episode blog.
  {
    keys: ["avatar: the last airbender", "avatar the last airbender", "avatar"],
    // Not the 2024 live-action series of the same name.
    years: [2005],
    type: "inline",
    pageUrl: "https://thengamoodi.blogspot.com/2021/06/avatar-last-airbender.html",
    episodeBlog: "thengamoodialabe.blogspot.com",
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
  // ── Power Rangers (TMDB 2328: one show, each sub-series is a season) ─────
  // Each page numbers its episodes 1..N, which is TMDB's numbering within that
  // season. S.P.D. (TMDB season 13) has no episodes uploaded on the site.
  {
    keys: ["power rangers"],
    years: [1993],
    tmdbSeason: 11,
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-ninja-storm.html",
    lang: "Tamil"
  },
  {
    keys: ["power rangers"],
    years: [1993],
    tmdbSeason: 12,
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-dino-thunder_13.html",
    lang: "Tamil"
  },
  {
    keys: ["power rangers"],
    years: [1993],
    tmdbSeason: 14,
    type: "inline",
    pageUrl: "https://thengamoodipr.blogspot.com/2021/06/power-rangers-mystic-force.html",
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
function stripAccents(str) {
  try {
    return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (e) {
    return String(str || "");
  }
}
function cleanTitle(str) {
  return stripAccents(str).toLowerCase().replace(/[-_–—/:]+/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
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
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = yield fetch(url, {
          headers: __spreadValues(__spreadValues({}, HEADERS), extraHeaders),
          redirect: "follow"
        });
        if (res.ok) return res.text();
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        if (res.status === 404) break;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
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
      const seasonCounts = {};
      for (const s of d.seasons || []) {
        if (s && s.season_number > 0) seasonCounts[s.season_number] = s.episode_count || 0;
      }
      return {
        title: mediaType === "movie" ? d.title || d.original_title || "" : d.name || d.original_name || "",
        year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null,
        seasonCounts
      };
    } catch (e) {
      return null;
    }
  });
}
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
      if (ck !== clean && ck.includes(clean)) continue;
      const sim = titleSimilarity(clean, key);
      if (sim > bestSim) {
        bestSim = sim;
        best = entry;
      }
    }
  }
  return bestSim >= 0.85 ? best : null;
}
function findEpisodeUrl($, season, episode, scheme) {
  const S = season;
  const E = episode;
  const patterns = [
    // s1e1 or s01e01 (case-insensitive), optionally behind a show prefix
    // such as af-s1e1-… (Alien Force), ua-… (Ultimate Alien), ov-… (Omniverse)
    new RegExp(`/(?:[a-z]+-)?s0*${S}e0*${E}(?:[^0-9]|$)`, "i"),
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
function listEpisodeLinks($, pageUrl) {
  const links = [];
  const seen = {};
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").replace(/^http:/, "https:").replace(/^https:\/\/www\./, "https://").split("#")[0].split("?")[0];
    if (!/^https:\/\/[a-z0-9-]+\.blogspot\.com\/\d{4}\/\d{2}\/[^/]+\.html$/i.test(href)) return;
    if (href === pageUrl.replace(/^http:/, "https:") || seen[href]) return;
    seen[href] = true;
    links.push({ url: href, text: $(el).text().trim() });
  });
  const hostCount = {};
  for (const l of links) {
    const h = l.url.split("/")[2];
    hostCount[h] = (hostCount[h] || 0) + 1;
  }
  let host = null;
  for (const h in hostCount) if (!host || hostCount[h] > hostCount[host]) host = h;
  return links.filter((l) => l.url.split("/")[2] === host);
}
function episodePart(name) {
  const m = (name || "").toLowerCase().match(/(?:\(|\bpart\s*)(\d+)\)?/);
  return m ? Number(m[1]) : null;
}
var NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function squashTitle(name) {
  return (name || "").toLowerCase().replace(/\(\d+\)|\bpart\s*\d+/g, "").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => String(NUMBER_WORDS[w])).replace(/\b(the|a|an|and|of)\b/g, "").replace(/[^a-z0-9]/g, "");
}
function bigramSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = {};
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.substr(i, 2);
    grams[g] = (grams[g] || 0) + 1;
  }
  let common = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.substr(i, 2);
    if (grams[g] > 0) {
      grams[g]--;
      common++;
    }
  }
  return 2 * common / (a.length - 1 + b.length - 1);
}
var TITLE_MATCH = 0.8;
function episodeTitleScore(tmdbName, linkText) {
  if (episodePart(tmdbName) !== episodePart(linkText)) return 0;
  return bigramSimilarity(squashTitle(tmdbName), squashTitle(linkText));
}
function episodeByTitle(links, tmdbName) {
  if (!tmdbName || /^episode\s*\d+$/i.test(tmdbName.trim())) return null;
  let best = null;
  let bestScore = 0;
  for (const l of links) {
    const s = episodeTitleScore(tmdbName, l.text);
    if (s > bestScore) {
      bestScore = s;
      best = l;
    }
  }
  return bestScore >= TITLE_MATCH ? best : null;
}
function fetchTmdbSeasonNames(tmdbId, seasonNum) {
  return __async(this, null, function* () {
    try {
      const res = yield tmdbFetch(`/tv/${tmdbId}/season/${seasonNum}?api_key=${TMDB_KEY}`, { headers: HEADERS });
      if (!res.ok) return null;
      const d = yield res.json();
      const names = {};
      for (const ep of d && d.episodes || []) names[ep.episode_number] = ep.name || "";
      return names;
    } catch (e) {
      return null;
    }
  });
}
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
function episodeBySlugSequence(links, seasonNum, episodeNum) {
  let s = 1;
  let e = 0;
  for (const l of links) {
    const slug = l.url.split("/").pop();
    const m = slug.match(/(?:^|-)s(\d+)[es](\d+)(?:\D|$)/i);
    const ps = m ? Number(m[1]) : null;
    const pe = m ? Number(m[2]) : null;
    if (ps === s && pe === e + 1) {
      e = pe;
    } else if (ps === s + 1 && pe === 1) {
      s = ps;
      e = 1;
    } else {
      e++;
    }
    if (s === seasonNum && e === episodeNum) return l;
  }
  return null;
}
function pickInlineEpisode(links, seasonCounts, seasonNames, seasonNum, episodeNum) {
  const wanted = seasonNames && seasonNames[episodeNum];
  const byTitle = episodeByTitle(links, wanted);
  if (byTitle) return byTitle.url;
  const cand = episodeByPosition(links, seasonCounts, seasonNum, episodeNum) || episodeBySlugSequence(links, seasonNum, episodeNum);
  if (!cand) return null;
  if (seasonNames) {
    for (const n in seasonNames) {
      if (Number(n) !== episodeNum && episodeTitleScore(seasonNames[n], cand.text) >= TITLE_MATCH) return null;
    }
  }
  return cand.url;
}
function listFeedEpisodes(blog, seasonNum) {
  return __async(this, null, function* () {
    const posts = [];
    const pageSize = 150;
    for (let start = 1; start <= 1 + pageSize * 4; start += pageSize) {
      const res = yield fetch(
        `https://${blog}/feeds/posts/summary?alt=json&max-results=${pageSize}&start-index=${start}`,
        { headers: HEADERS }
      );
      if (!res.ok) break;
      const d = yield res.json();
      const entries = d && d.feed && d.feed.entry || [];
      for (const e of entries) {
        const alt = (e.link || []).find((l) => l.rel === "alternate");
        const title = e.title && e.title.$t || "";
        if (alt && alt.href) posts.push({ url: alt.href.replace(/^http:/, "https:"), title });
      }
      if (entries.length < pageSize) break;
    }
    const out = [];
    for (const p of posts) {
      const code = p.title.match(/^\s*([BS])(\d)[A-Z]?\d*\s+(.*)$/i);
      if (!code || Number(code[2]) !== seasonNum) continue;
      const slug = p.url.split("/").pop();
      const sm = slug.match(/^[a-z]+(\d)[a-z]?(\d+)/i);
      out.push({ url: p.url, text: code[3].trim(), order: sm ? Number(sm[2]) : 9999 });
    }
    out.sort((a, b) => a.order - b.order);
    return out;
  });
}
function resolveEpisodeUrl(entry, seasonNum, episodeNum, seasonCounts, seasonNames) {
  return __async(this, null, function* () {
    if (entry.episodeBlog) {
      try {
        const links = yield listFeedEpisodes(entry.episodeBlog, seasonNum);
        if (links.length) {
          const only = {};
          if (seasonCounts && seasonCounts[seasonNum]) only[seasonNum] = seasonCounts[seasonNum];
          const url = pickInlineEpisode(links, only, seasonNames, seasonNum, episodeNum);
          if (url) return url;
        }
      } catch (e) {
      }
    }
    let pageUrl;
    if (entry.type === "season-subpages") {
      pageUrl = yield fetchSeasonPageUrl(entry.homeUrl, seasonNum);
      if (!pageUrl) return null;
    } else {
      pageUrl = entry.pageUrl;
    }
    const html = yield fetchHtml(pageUrl);
    const $ = cheerio.load(html);
    if (entry.type === "inline" && entry.scheme !== "book-chapter") {
      const links = listEpisodeLinks($, pageUrl);
      let counts = seasonCounts;
      if (entry.tmdbSeason) {
        counts = {};
        if (seasonCounts && seasonCounts[seasonNum]) counts[seasonNum] = seasonCounts[seasonNum];
      }
      if (links.length) return pickInlineEpisode(links, counts, seasonNames, seasonNum, episodeNum);
    }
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
      const entry = matchCatalog(details.title, details.year, seasonNum);
      if (!entry) return [];
      const seasonNames = entry.type === "inline" || entry.episodeBlog ? yield fetchTmdbSeasonNames(tmdbId, seasonNum) : null;
      const episodeUrl = yield resolveEpisodeUrl(entry, Number(seasonNum), Number(episodeNum), details.seasonCounts, seasonNames);
      if (!episodeUrl) return [];
      const episodeHtml = yield fetchHtml(episodeUrl);
      const token = extractBloggerToken(episodeHtml);
      if (!token) return [];
      const videoUrl = yield extractGoogleVideoUrl(token);
      if (!videoUrl) return [];
      const title = mediaType === "movie" ? details.title : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
      const description = [
        `\u{1F3AC} ${title}`,
        "\u{1F39E}\uFE0F 360p \u2022 MP4",
        "\u26A1 Source: ThengaMoodi",
        `\u{1F3A7} Audio: ${entry.lang}`
      ].join("\n");
      return [
        {
          name: `ThengaMoodi [${entry.lang}] (MP4 360p)`,
          title,
          description,
          url: videoUrl,
          quality: `360p \u2022 MP4
\u{1F3A7} ${entry.lang}`,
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
