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
const API_BASE = "https://4movie-api.pages.dev";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "*/*",
  "Accept-Language": "en-US,en;q=0.9"
};
const API_HEADERS = {
  "User-Agent": UA,
  "Accept": "application/json",
  "Referer": "https://4movie.in/",
  "Origin": "https://4movie.in"
};
const OVERALL_DEADLINE_MS = 15e3;
const QUALITY_RANK = { "2160p": 7, "4k": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, hd: 3 };
const LANG_NAMES = {
  ta: "Tamil",
  tam: "Tamil",
  hi: "Hindi",
  hin: "Hindi",
  te: "Telugu",
  tel: "Telugu",
  ml: "Malayalam",
  mal: "Malayalam",
  kn: "Kannada",
  kan: "Kannada",
  en: "English",
  eng: "English",
  ja: "Japanese",
  jpn: "Japanese",
  ko: "Korean",
  kor: "Korean",
  mr: "Marathi",
  bn: "Bengali",
  pa: "Punjabi"
};
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7500);
    fetch(url, options).then(
      (r) => {
        clearTimeout(timer);
        resolve(r);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}
function tmdbFetch(pathAndQuery) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetchT(base + pathAndQuery, { headers: HEADERS }, 5e3);
        if (res.ok) return yield res.json();
      } catch (e) {
      }
    }
    return null;
  });
}
const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function titleSimilarity(a, b) {
  const ca = cleanTitle(a), cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const wa = ca.split(" ").filter(Boolean);
  const wb = cb.split(" ").filter(Boolean);
  if (!wa.length || !wb.length) return 0;
  if (wa.length === 1 && wb.length === 1) return ca === cb ? 1 : 0;
  if (wa.length === 1 || wb.length === 1) return 0;
  const setA = new Set(wa);
  const setB = new Set(wb);
  let overlap = 0;
  for (const w of setA) if (setB.has(w)) overlap++;
  return overlap * 2 / (setA.size + setB.size);
}
function isMatchedTitleOk(matchedTitle, titles) {
  if (!matchedTitle) return true;
  let best = 0;
  const mHead = String(matchedTitle).split(/[:\-–(]/)[0].trim();
  for (const t of titles) {
    const s1 = titleSimilarity(t, matchedTitle);
    if (s1 > best) best = s1;
    const tHead = String(t).split(/[:\-–(]/)[0].trim();
    if (tHead && tHead.length >= 3) {
      const s2 = titleSimilarity(tHead, matchedTitle);
      if (s2 > best) best = s2;
      if (mHead && mHead.length >= 3) {
        const s3 = titleSimilarity(tHead, mHead);
        if (s3 > best) best = s3;
      }
    }
    if (mHead && mHead.length >= 3) {
      const s4 = titleSimilarity(t, mHead);
      if (s4 > best) best = s4;
    }
  }
  return best >= 0.72;
}
function unwrapProxyUrl(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) && !/\/hls-proxy\?/i.test(s)) return s;
  const m = s.match(/[?&]url=([^&]+)/i);
  if (m) {
    try {
      const dec = decodeURIComponent(m[1]).trim();
      if (/^https?:\/\//i.test(dec)) return dec;
    } catch (e) {
    }
  }
  return /^https?:\/\//i.test(s) ? s : "";
}
function isTamilStream(s) {
  if (!s) return false;
  const lang = String(s.language || "").trim();
  const langName = String(s.languageName || "").trim();
  const name = String(s.name || "").trim();
  return /^(?:ta|tam)$/i.test(lang) || /\btamil\b/i.test(langName) || /\btamil\b/i.test(name);
}
function langDisplayName(s) {
  const rawCode = String(s.language || "").toLowerCase().trim();
  const rawName = String(s.languageName || "").trim();
  if (rawName) return rawName.charAt(0).toUpperCase() + rawName.slice(1);
  if (LANG_NAMES[rawCode]) return LANG_NAMES[rawCode];
  return "";
}
function extractQuality(s) {
  const txt = `${s.quality || ""} ${s.name || ""}`;
  const m = txt.match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return "HD";
  const tok = m[1].toLowerCase();
  return tok === "4k" ? "4K" : tok;
}
function extractSubtitles(subArr) {
  if (!Array.isArray(subArr) || !subArr.length) return [];
  const out = [];
  const seenLang = {};
  for (const sub of subArr) {
    if (!sub || !sub.url) continue;
    const rawLang = String(sub.lang || sub.label || "").toLowerCase().trim();
    const isTa = /^(?:ta|tam)\b|tamil/.test(rawLang);
    const isEn = /^(?:en|eng)\b|english/.test(rawLang);
    if (!isTa && !isEn) continue;
    const norm = isTa ? "tam" : "eng";
    if (seenLang[norm]) continue;
    const unwrapped = unwrapProxyUrl(sub.url);
    if (!unwrapped || !/\.(?:vtt|srt)(?:$|\?)/i.test(unwrapped)) continue;
    seenLang[norm] = true;
    out.push({ url: unwrapped, lang: norm });
    if (out.length >= 4) break;
  }
  return out;
}
function buildAudioInfo(rawUrl, allStreams) {
  const langs = ["Tamil"];
  const seen = { tamil: true };
  for (const st of allStreams) {
    if (!st) continue;
    const u = unwrapProxyUrl(st.rawUrl || st.url);
    if (!u || u !== rawUrl) continue;
    const nm = langDisplayName(st);
    const key = nm.toLowerCase();
    if (!nm || seen[key]) continue;
    seen[key] = true;
    langs.push(nm);
  }
  return langs.join(" + ");
}
function verifyM3u8(url) {
  return __async(this, null, function* () {
    try {
      const r = yield fetchT(url, { headers: HEADERS, redirect: "follow" }, 5e3);
      if (!r.ok) return false;
      const text = yield r.text();
      return text.slice(0, 200).indexOf("#EXTM3U") !== -1;
    } catch (e) {
      return false;
    }
  });
}
function formatStream(cand, displayTitle) {
  const qLabel = cand.quality;
  return {
    name: `4Movie [Castle] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `${qLabel} \u2022 HLS \u2022 M3U8`,
      "Source: 4Movie \u2022 Castle",
      `\u{1F3A7} Audio: ${cand.audioInfo}`
    ].join("\n"),
    url: cand.rawUrl,
    quality: qLabel,
    headers: {},
    subtitles: cand.subtitles,
    provider: "fourmovie",
    type: "m3u8"
  };
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    try {
      const isSeries = mediaType === "tv" || mediaType === "series";
      const ep = isSeries ? "tv" : "movie";
      const d = yield tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const mainTitle = d.title || d.name || "";
      const origTitle = d.original_title || d.original_name || "";
      const titles = [mainTitle, origTitle].filter(Boolean);
      if (!titles.length) return [];
      const year = parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null;
      const sNum = Number(season) || 1;
      const eNum = Number(episode) || 1;
      let apiUrl = `${API_BASE}/api/castle?id=${encodeURIComponent(tmdbId)}&type=${ep}&title=${encodeURIComponent(mainTitle)}`;
      if (year) apiUrl += `&year=${year}`;
      if (isSeries) apiUrl += `&season=${sNum}&episode=${eNum}`;
      const res = yield fetchT(apiUrl, { headers: API_HEADERS }, 9e3);
      if (!res.ok) return [];
      const data = yield res.json();
      if (!data || !data.ok || !Array.isArray(data.streams) || !data.streams.length) return [];
      const allStreams = data.streams;
      const topMatched = data.matchedTitle || "";
      const candidates = [];
      const seenUrl = {};
      for (const s of allStreams) {
        if (!isTamilStream(s)) continue;
        const mt = s.matchedTitle || topMatched;
        if (!isMatchedTitleOk(mt, titles)) continue;
        const rawUrl = unwrapProxyUrl(s.rawUrl || s.url);
        if (!rawUrl || /preview|_preview_/i.test(rawUrl) || seenUrl[rawUrl]) continue;
        seenUrl[rawUrl] = true;
        candidates.push({
          rawUrl,
          quality: extractQuality(s),
          audioInfo: buildAudioInfo(rawUrl, allStreams),
          subtitles: extractSubtitles(s.subtitles)
        });
      }
      if (!candidates.length) return [];
      candidates.sort(
        (a, b) => (QUALITY_RANK[String(b.quality).toLowerCase()] || 0) - (QUALITY_RANK[String(a.quality).toLowerCase()] || 0)
      );
      const displayTitle = isSeries ? `${mainTitle} S${String(sNum).padStart(2, "0")}E${String(eNum).padStart(2, "0")}` : `${mainTitle}${year ? ` (${year})` : ""}`;
      const verified = yield Promise.all(
        candidates.slice(0, 3).map((c) => __async(null, null, function* () {
          const ok = yield verifyM3u8(c.rawUrl);
          if (!ok) return null;
          const stream = formatStream(c, displayTitle);
          partial.push(stream);
          return stream;
        }))
      );
      return verified.filter(Boolean);
    } catch (e) {
      return [];
    }
  });
}
function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  if (typeof onStream === "function") {
    const origPush = partial.push.bind(partial);
    partial.push = function() {
      for (let i = 0; i < arguments.length; i++) {
        try {
          onStream(arguments[i]);
        } catch (e) {
        }
      }
      return origPush.apply(partial, arguments);
    };
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(partial.slice());
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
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
module.exports = { name: "fourmovie", getStreams };
