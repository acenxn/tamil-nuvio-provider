var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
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

// src/_shared/media-specs.js
var require_media_specs = __commonJS({
  "src/_shared/media-specs.js"(exports2, module2) {
    "use strict";
    var GENERIC_FILENAMES = /^(?:video|index|stream|master|playlist|movie|file|download|media)\.[a-z0-9]{2,4}$/i;
    var HEX_HASH_FILENAME = /^[a-f0-9]{16,}\.[a-z0-9]{2,4}$/i;
    function safeDecode(val) {
      try {
        return decodeURIComponent(val);
      } catch (e) {
        return val;
      }
    }
    function extractUrlFilename(url) {
      var raw = String(url || "");
      if (!raw) return "";
      var dispM = raw.match(/filename\*?=(?:UTF-8'')?([^&]+)/i);
      if (dispM && dispM[1]) {
        var dName = safeDecode(dispM[1].replace(/\+/g, " ")).replace(/^[\s"']+|[\s"']+$/g, "").trim();
        if (dName && !GENERIC_FILENAMES.test(dName) && !HEX_HASH_FILENAME.test(dName)) {
          return dName;
        }
      }
      var pathPart = raw.split("?")[0].split("#")[0];
      var baseM = pathPart.match(/\/([^/]+\.(?:mkv|mp4|m4v|avi|webm|mov|ts))$/i);
      if (baseM && baseM[1]) {
        var bName = safeDecode(baseM[1]).trim();
        if (bName && !GENERIC_FILENAMES.test(bName) && !HEX_HASH_FILENAME.test(bName)) {
          return bName;
        }
      }
      return "";
    }
    function extractHlsMasterSpecs2(m3u8Text) {
      var text = String(m3u8Text || "");
      if (!/#EXTM3U/i.test(text)) return "";
      var tokens = [];
      var seen = {};
      var add = function(tok) {
        if (!tok) return;
        var k = tok.toLowerCase();
        if (seen[k]) return;
        seen[k] = true;
        tokens.push(tok);
      };
      var lines = text.split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (!/^#EXT-X-(?:STREAM-INF|MEDIA)/i.test(line)) continue;
        var codecM = line.match(/CODECS="([^"]+)"/i);
        if (codecM && codecM[1]) {
          var c = codecM[1];
          if (/\bav01\b/i.test(c)) add("AV1");
          if (/\b(?:hev1|hvc1)\b/i.test(c)) add("HEVC");
          if (/\bavc1\b/i.test(c)) add("H.264");
          if (/\bec-3\b/i.test(c)) add("DDP");
          if (/\bac-3\b/i.test(c)) add("AC3");
          if (/\bmp4a\.40\.(?:5|29)\b/i.test(c)) add("HE-AAC");
          else if (/\bmp4a\.40\.34\b/i.test(c)) add("MP3");
          else if (/\bmp4a\b/i.test(c)) add("AAC");
          if (/\bopus\b/i.test(c)) add("Opus");
          if (/\bflac\b/i.test(c)) add("FLAC");
        }
        var vrM = line.match(/VIDEO-RANGE=([A-Z0-9]+)/i);
        if (vrM && vrM[1]) {
          var vr = vrM[1].toUpperCase();
          if (vr === "PQ") add("HDR");
          else if (vr === "HLG") add("HLG");
        }
        if (/^#EXT-X-MEDIA:/i.test(line) && /TYPE=AUDIO/i.test(line)) {
          var chM = line.match(/CHANNELS="([^"]+)"/i);
          if (chM && chM[1]) {
            var chVal = chM[1];
            if (/JOC/i.test(chVal)) add("Dolby Atmos");
            else if (/^8\b/.test(chVal)) add("7.1");
            else if (/^6\b/.test(chVal)) add("5.1");
          }
        }
      }
      return tokens.join(" ");
    }
    function normalizeTechText(rawStr) {
      var s = String(rawStr || "");
      if (!s) return "";
      s = s.replace(/https?:\/\/\S+/gi, " ");
      s = s.replace(/\bwww\.[a-z0-9-]+\.[a-z]{2,6}[._\s-]*/gi, " ");
      s = s.replace(/\([a-z0-9-]+\.[a-z]{2,6}\)/gi, " ");
      s = s.replace(/([A-Za-z])\.([A-Za-z])/g, "$1 $2");
      s = s.replace(/([A-Za-z])\.([A-Za-z])/g, "$1 $2");
      s = s.replace(/([A-Za-z])\.(\d)/g, function(m, a, d) {
        return /^h$/i.test(a) ? m : a + " " + d;
      });
      s = s.replace(/(\d)\.([A-Za-z])/g, "$1 $2");
      s = s.replace(/[_[\]()|,;]+/g, " ");
      return s.replace(/\s+/g, " ").trim();
    }
    function dedupeList(list) {
      var seen = {};
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var val = list[i];
        if (!val) continue;
        var k = String(val).toLowerCase();
        if (seen[k]) continue;
        seen[k] = true;
        out.push(val);
      }
      return out;
    }
    function parseMediaSpecs2(rawText, opts) {
      var options = opts || {};
      var t = normalizeTechText(rawText);
      var video = [];
      if (options.container) video.push(options.container);
      if (options.quality) video.push(options.quality);
      if (/\bREMUX\b/i.test(t)) video.push("REMUX");
      else if (/\b(?:Blu[ -]*Ray|BDRip|BRRip|BDMux)\b/i.test(t)) video.push("BluRay");
      else if (/\bWEB[ -]*DL\b/i.test(t)) video.push("WEB-DL");
      else if (/\bWEB[ -]*Rip\b/i.test(t)) video.push("WEBRip");
      else if (/\bHD[ -]*Rip\b/i.test(t)) video.push("HDRip");
      else if (/\bDVD[ -]*Rip\b/i.test(t)) video.push("DVDRip");
      else if (/\bHDTV\b/i.test(t)) video.push("HDTV");
      else if (/\b(?:HQ[ -]*)?HDTC\b|\bTeleCine\b/i.test(t)) video.push("HDTC");
      else if (/\b(?:HQ[ -]*)?(?:HDTS|HQTS|TeleSync|Pre[ -]*DVD)\b/i.test(t)) video.push("HDTS");
      else if (/\b(?:HDCAM|HQCAM|CAMRip)\b/i.test(t)) video.push("CAM");
      var hasRange = false;
      if (/\b(?:Dolby[ -]*Vision|DoVi|DV)\b/i.test(t)) {
        video.push("DV");
        hasRange = true;
      }
      if (/\bHDR10(?:\+|Plus)(?=\s|$|[^A-Za-z0-9])/i.test(t)) {
        video.push("HDR10+");
        hasRange = true;
      } else if (/\bHDR10\b/i.test(t)) {
        video.push("HDR10");
        hasRange = true;
      } else if (/\bHDR\b/i.test(t)) {
        video.push("HDR");
        hasRange = true;
      }
      if (/\bHLG\b/i.test(t)) {
        video.push("HLG");
        hasRange = true;
      }
      if (!hasRange && /\bSDR\b/i.test(t)) {
        video.push("SDR");
      }
      if (/\b(?:AV1|av01)\b/i.test(t)) video.push("AV1");
      else if (/\b(?:HEVC|x265|H\.?265|hev1|hvc1)\b/i.test(t)) video.push("HEVC");
      else if (/\bx264\b/i.test(t)) video.push("x264");
      else if (/\b(?:H\.?264|AVC|avc1)\b/i.test(t)) video.push("H.264");
      else if (/\bVP9\b/i.test(t)) video.push("VP9");
      if (/\b(?:10[ -]*bit|Hi10P?)\b/i.test(t)) video.push("10-bit");
      else if (/\b8[ -]*bit\b/i.test(t)) video.push("8-bit");
      if (/\bIMAX\b/i.test(t)) video.push("IMAX");
      if (/\b60[ -]*fps\b/i.test(t)) video.push("60fps");
      var audio = [];
      var hasAtmos = /\b(?:Dolby[ -]*)?Atmos\b|\bDDPA\b|\bJOC\b/i.test(t);
      var hasDtsX = /\bDTS[ :-]*X\b/i.test(t);
      if (hasAtmos) audio.push("Dolby Atmos");
      if (hasDtsX) audio.push("DTS:X");
      var chM = t.match(/(?:^|\s)(7\.1|5\.1|2\.1|2\.0)(?!\s*\/\s*10)(?=\s|$|ch\b)/i);
      var globalCh = chM ? chM[1] : "";
      var coreCodecs = [];
      var m;
      m = t.match(/\bTrue[ -]*HD(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) coreCodecs.push({ name: "TrueHD", ch: m[1] || "" });
      m = t.match(/\bDTS[ -]*HD[ -]*MA(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) {
        coreCodecs.push({ name: "DTS-HD MA", ch: m[1] || "" });
      } else {
        m = t.match(/\bDTS[ -]*HD(?:[ -]*HR)?(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
        if (m) {
          coreCodecs.push({ name: "DTS-HD", ch: m[1] || "" });
        } else if (!hasDtsX) {
          m = t.match(/\bDTS(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
          if (m) coreCodecs.push({ name: "DTS", ch: m[1] || "" });
        }
      }
      m = t.match(/\b(?:DDP|EAC-?3|E-AC-3|ec-3)(?:[ -]*(7\.1|5\.1|2\.0))?\b/i) || t.match(/\bDD\+[ -]*(7\.1|5\.1|2\.0)?(?=\s|$|[^A-Za-z0-9])/i);
      if (m) coreCodecs.push({ name: "DDP", ch: m[1] || "" });
      var ddM = t.match(/\bDD[ -]*(7\.1|5\.1|2\.0)\b/i);
      if (ddM) {
        coreCodecs.push({ name: "DD", ch: ddM[1] || "" });
      } else {
        var ac3M = t.match(/\b(?:AC-?3|Dolby[ -]*Digital)(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
        if (ac3M) {
          coreCodecs.push({ name: ac3M[1] ? "DD" : "AC3", ch: ac3M[1] || "" });
        }
      }
      m = t.match(/\bHE[ -]*AAC(?:[ -]*(7\.1|5\.1|2\.1|2\.0))?\b/i);
      if (m) {
        coreCodecs.push({ name: "HE-AAC", ch: m[1] || "" });
      } else {
        m = t.match(/\bAAC(?:[ -]*(7\.1|5\.1|2\.1|2\.0))?\b/i);
        if (m) coreCodecs.push({ name: "AAC", ch: m[1] || "" });
      }
      m = t.match(/\bFLAC(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) coreCodecs.push({ name: "FLAC", ch: m[1] || "" });
      m = t.match(/\bOpus(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) coreCodecs.push({ name: "Opus", ch: m[1] || "" });
      m = t.match(/\bL?PCM(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) coreCodecs.push({ name: "PCM", ch: m[1] || "" });
      if (/\bMP3\b/i.test(t)) coreCodecs.push({ name: "MP3", ch: "" });
      if (coreCodecs.length === 1 && !coreCodecs[0].ch && globalCh) {
        coreCodecs[0].ch = globalCh;
      }
      var maxCore = coreCodecs.length < 2 ? coreCodecs.length : 2;
      for (var i = 0; i < maxCore; i++) {
        var cc = coreCodecs[i];
        audio.push(cc.ch ? cc.name + " " + cc.ch : cc.name);
      }
      if (coreCodecs.length === 0 && globalCh) {
        if (hasAtmos) {
          audio[0] = "Dolby Atmos " + globalCh;
        } else if (/(?:7\.1|5\.1)\s*(?:ch|channels?|audio)\b/i.test(t)) {
          audio.push(globalCh);
        }
      }
      var brM = t.match(/\b(\d{2,4})\s*kbps\b/i);
      if (brM) {
        var brNum = Number(brM[1]);
        if (brNum >= 64 && brNum <= 1536) {
          audio.push(brNum + " kbps");
        }
      }
      var subsHint = "";
      if (/\b(?:MSubs?|Multi[ -]*Subs?)\b/i.test(t)) subsHint = "Multi";
      else if (/\b(?:ESubs?|Eng(?:lish)?[ -]*Subs?)\b/i.test(t)) subsHint = "English";
      return {
        video: dedupeList(video),
        audio: dedupeList(audio),
        subsHint
      };
    }
    module2.exports = {
      extractUrlFilename,
      extractHlsMasterSpecs: extractHlsMasterSpecs2,
      normalizeTechText,
      parseMediaSpecs: parseMediaSpecs2
    };
  }
});

// src/fourmovie/index.js
var { extractHlsMasterSpecs, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var API_BASE = "https://4movie-api.pages.dev";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "*/*",
  "Accept-Language": "en-US,en;q=0.9"
};
var API_HEADERS = {
  "User-Agent": UA,
  "Accept": "application/json",
  "Referer": "https://4movie.in/",
  "Origin": "https://4movie.in"
};
var OVERALL_DEADLINE_MS = 15e3;
var QUALITY_RANK = { "2160p": 7, "4k": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, hd: 3 };
var LANG_NAMES = {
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
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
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
      if (!r.ok) return null;
      const text = yield r.text();
      if (text.slice(0, 200).indexOf("#EXTM3U") === -1) return null;
      return { ok: true, hlsSpecs: extractHlsMasterSpecs(text) };
    } catch (e) {
      return null;
    }
  });
}
function formatStream(cand, displayTitle) {
  const qLabel = cand.quality;
  const specs = parseMediaSpecs(cand.hlsSpecs || "", { container: "HLS", quality: qLabel });
  return {
    name: `4Movie [Castle] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
      specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
      "Source: 4Movie \u2022 Castle",
      `\u{1F3A7} Audio: ${cand.audioInfo}`
    ].filter(Boolean).join("\n"),
    url: cand.rawUrl,
    quality: qLabel,
    releaseMeta: cand.hlsSpecs || void 0,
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
          const resV = yield verifyM3u8(c.rawUrl);
          if (!resV || !resV.ok) return null;
          const stream = formatStream(Object.assign({}, c, { hlsSpecs: resV.hlsSpecs }), displayTitle);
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
