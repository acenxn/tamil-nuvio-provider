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
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const API = "https://ls2allanimesource-ls2allanimes-api.hf.space";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  Accept: "application/json, text/plain, */*",
  Origin: "https://www.ls2allanimes.fun",
  Referer: "https://www.ls2allanimes.fun/"
};
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
const LANGS = { ta: "Tamil", te: "Telugu", hi: "Hindi", en: "English", ml: "Malayalam", kn: "Kannada", ja: "Japanese", bn: "Bengali", ko: "Korean" };
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 8e3);
    fetch(url, options).then((r) => {
      clearTimeout(timer);
      resolve(r);
    }, (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function getJson(url, tries) {
  return __async(this, null, function* () {
    const n = tries || 3;
    for (let i = 0; i < n; i++) {
      try {
        const res = yield fetchT(url, { headers: HEADERS }, 1e4);
        if (res.ok) {
          const j = yield res.json();
          if (j) return j;
        } else if (res.status < 429 && res.status !== 408) {
          return null;
        }
      } catch (e) {
      }
      if (i < n - 1) yield sleep(1200 * (i + 1));
    }
    return null;
  });
}
function tmdbFetch(pathAndQuery) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      const j = yield getJson(base + pathAndQuery, 1);
      if (j) return j;
    }
    return null;
  });
}
function normQuality(q, name) {
  const m = String(q || "").match(/(\d{3,4})p/i) || String(name || "").match(/\b(2160|1440|1080|720|480|360|240)p\b/i);
  if (m) return m[1] + "p";
  if (/4k|2160/i.test(String(q) + name)) return "2160p";
  return "Unknown";
}
function findEntries(tmdbId, type, titles) {
  return __async(this, null, function* () {
    const docs = /* @__PURE__ */ new Map();
    const queries = Array.from(new Set(titles.filter(Boolean)));
    const pages = yield Promise.all(queries.map((q) => getJson(`${API}/api/search/?query=${encodeURIComponent(q)}&page=1`)));
    for (const page of pages) {
      for (const r of page && page.results || []) {
        if (String(r.tmdb_id) === String(tmdbId) && r.media_type === type && r._id) docs.set(r._id, r);
      }
    }
    return Array.from(docs.keys());
  });
}
function filesOf(detail, type, season, episode, tmdbSeasons) {
  if (!detail) return [];
  if (type === "movie") return detail.telegram || [];
  const seasons = detail.seasons || [];
  const has = (e2) => e2 && e2.telegram && e2.telegram.length;
  const s = seasons.find((x) => Number(x.season_number) === Number(season));
  const eps = s && s.episodes || [];
  let e = eps.find((x) => Number(x.episode_number) === Number(episode));
  if (has(e)) return e.telegram;
  if (eps.length) {
    const first = Math.min.apply(null, eps.map((x) => Number(x.episode_number) || Infinity));
    if (first > 1 && isFinite(first)) {
      e = eps.find((x) => Number(x.episode_number) === first + Number(episode) - 1);
      if (has(e)) return e.telegram;
    }
  }
  if (tmdbSeasons && tmdbSeasons.length) {
    let abs = Number(episode);
    for (const ts of tmdbSeasons) {
      if (ts.season_number > 0 && ts.season_number < Number(season)) abs += ts.episode_count || 0;
    }
    for (const x of seasons) {
      e = (x.episodes || []).find((y) => Number(y.episode_number) === abs);
      if (has(e)) return e.telegram;
    }
  }
  return [];
}
function getStreamsInner(tmdbId, mediaType, season, episode) {
  return __async(this, null, function* () {
    const type = mediaType === "tv" ? "tv" : "movie";
    if (type === "tv" && (season == null || episode == null)) return [];
    const info = yield tmdbFetch(`/${type}/${tmdbId}?api_key=${TMDB_KEY}`);
    const titles = info ? [info.title || info.name, info.original_title || info.original_name] : [];
    const docIds = yield findEntries(tmdbId, type, titles);
    const lookups = docIds.map((id) => `${API}/api/id/${tmdbId}?doc_id=${encodeURIComponent(id)}`);
    if (!lookups.length) lookups.push(`${API}/api/id/${tmdbId}`);
    const details = yield Promise.all(lookups.map(getJson));
    const streams = [];
    const seen = /* @__PURE__ */ new Set();
    for (const d of details) {
      if (!d || d.media_type && d.media_type !== type) continue;
      for (const f of filesOf(d, type, season, episode, info && info.seasons)) {
        if (!f || !f.id || seen.has(f.id)) continue;
        seen.add(f.id);
        const name = f.name || `${d.title || "video"}.mkv`;
        const quality = normQuality(f.quality, name);
        const langs = (f.languages || []).map((l) => LANGS[l] || l).join(", ");
        const extra = /fan ?dub/i.test(d.title || "") ? " [Fan Dub]" : "";
        const cleanName = name.replace(/^\[[^\]]*\]\s*/, "");
        const desc = [
          `\u{1F3AC} ${cleanName}`,
          `\u{1F39E}\uFE0F ${quality} \u2022 MKV`,
          f.size ? `\u{1F4E6} ${f.size}` : "",
          `\u26A1 Source: Ls2allAnimes${extra}`,
          langs ? `\u{1F3A7} Audio: ${langs}` : ""
        ].filter(Boolean).join("\n");
        const displayQuality = langs ? `${quality} \u2022 MKV
\u{1F3A7} ${langs}` : `${quality} \u2022 MKV`;
        streams.push({
          name: `Ls2allAnimes ${quality}${extra}`,
          title: [cleanName, [f.size, langs].filter(Boolean).join(" | ")].filter(Boolean).join("\n"),
          description: desc,
          url: `${API}/stream/${f.id}/${encodeURIComponent(name)}`,
          quality: displayQuality,
          size: f.size || void 0,
          headers: { "User-Agent": UA },
          subtitles: [],
          provider: "ls2allanimes",
          type: "direct"
        });
      }
      if (d.manual_stream_url && /^https?:\/\//.test(d.manual_stream_url) && !seen.has(d.manual_stream_url)) {
        seen.add(d.manual_stream_url);
        const isHls = /m3u8/i.test(d.manual_stream_url);
        const desc = [
          d.title ? `\u{1F3AC} ${d.title}` : "",
          `\u{1F39E}\uFE0F Auto \u2022 ${isHls ? "HLS" : "Direct"}`,
          "\u26A1 Source: Ls2allAnimes"
        ].filter(Boolean).join("\n");
        streams.push({
          name: "Ls2allAnimes Auto",
          title: d.title || "",
          description: desc,
          url: d.manual_stream_url,
          quality: "Auto",
          headers: { "User-Agent": UA },
          subtitles: [],
          provider: "ls2allanimes",
          type: isHls ? "hls" : "direct"
        });
      }
    }
    const qRank = (q) => QUALITY_RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0;
    streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
    return streams;
  });
}
const OVERALL_DEADLINE_MS = 25e3;
function getStreams(tmdbId, mediaType, season, episode) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode).then(
      (r) => {
        clearTimeout(timer);
        resolve(r || []);
      },
      () => {
        clearTimeout(timer);
        resolve([]);
      }
    );
  });
}
module.exports = { getStreams };
