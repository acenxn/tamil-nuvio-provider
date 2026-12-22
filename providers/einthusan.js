"use strict";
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
const ADDON = "https://einthusan.asaddon.com";
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LANGS = {
  ta: { path: "tamil", label: "Tamil" },
  hi: { path: "hindi", label: "Hindi" },
  te: { path: "telugu", label: "Telugu" },
  ml: { path: "malayalam", label: "Malayalam" },
  kn: { path: "kannada", label: "Kannada" },
  bn: { path: "bengali", label: "Bengali" },
  mr: { path: "marathi", label: "Marathi" },
  pa: { path: "punjabi", label: "Punjabi" }
};
const DEFAULT_ORDER = ["ta", "hi", "te", "ml", "kn", "bn", "mr", "pa"];
function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise.then((v) => {
      clearTimeout(t);
      resolve(v);
    }, () => {
      clearTimeout(t);
      resolve(null);
    });
  });
}
function getJson(url) {
  return __async(this, null, function* () {
    const res = yield withTimeout(fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } }), 15e3);
    if (!res || !res.ok) return null;
    try {
      return yield res.json();
    } catch (e) {
      return null;
    }
  });
}
function fetchTmdb(tmdbId) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      const d = yield getJson(`${base}/movie/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`);
      if (d && d.id) return d;
    }
    return null;
  });
}
function pick(re, text) {
  const m = String(text || "").match(re);
  return m ? m[1].trim() : "";
}
function getStreams(tmdbId, mediaType) {
  return __async(this, null, function* () {
    try {
      if (mediaType && mediaType !== "movie") return [];
      const d = yield fetchTmdb(tmdbId);
      const imdbId = d && (d.external_ids && d.external_ids.imdb_id || d.imdb_id);
      if (!imdbId) return [];
      const title = d.title || d.original_title || "";
      const year = (d.release_date || "").slice(0, 4);
      const order = DEFAULT_ORDER.slice();
      const orig = d.original_language;
      if (LANGS[orig]) order.splice(order.indexOf(orig), 1), order.unshift(orig);
      const results = yield Promise.all(order.map((code) => __async(null, null, function* () {
        const json = yield getJson(`${ADDON}/${LANGS[code].path}/stream/movie/${imdbId}.json`);
        return { code, streams: json && Array.isArray(json.streams) ? json.streams : [] };
      })));
      const seen = /* @__PURE__ */ new Set();
      const out = [];
      for (const { code, streams } of results) {
        for (const s of streams) {
          if (!s || !s.url || !/^https?:\/\//.test(s.url) || seen.has(s.url)) continue;
          seen.add(s.url);
          const quality = pick(/(\d{3,4}p)/i, s.title) || "1080p";
          const size = pick(/💾\s*([^\n]+)/, s.title);
          const lang = LANGS[code].label;
          const desc = [
            `\u{1F3AC} ${title}${year ? ` (${year})` : ""}`,
            `\u{1F39E}\uFE0F ${quality} \u2022 MP4`,
            size ? `\u{1F4E6} ${size}` : "",
            "\u26A1 Source: Einthusan",
            `\u{1F3A7} Audio: ${lang}`
          ].filter(Boolean).join("\n");
          out.push({
            name: `Einthusan [${lang}] (MP4 ${quality})`,
            title: `${title}${year ? ` (${year})` : ""}
${lang}${size ? ` \xB7 ${size}` : ""}`,
            description: desc,
            url: s.url,
            quality: `${quality} \u2022 MP4
\u{1F3A7} ${lang}`,
            size: size || void 0,
            headers: { "User-Agent": UA },
            provider: "einthusan",
            type: "mp4"
          });
        }
      }
      return out;
    } catch (e) {
      return [];
    }
  });
}
module.exports = { name: "einthusan", getStreams };
