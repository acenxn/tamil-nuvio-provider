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
    function extractHlsMasterSpecs(m3u8Text) {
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
      extractHlsMasterSpecs,
      normalizeTechText,
      parseMediaSpecs: parseMediaSpecs2
    };
  }
});

// src/ls2allanimes/index.js
var { parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var API = "https://ls2allanimesource-ls2allanimes-api.hf.space";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  Accept: "application/json, text/plain, */*",
  Origin: "https://www.ls2allanimes.fun",
  Referer: "https://www.ls2allanimes.fun/"
};
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
var LANGS = { ta: "Tamil", te: "Telugu", hi: "Hindi", en: "English", ml: "Malayalam", kn: "Kannada", ja: "Japanese", bn: "Bengali", ko: "Korean" };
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
        const specs = parseMediaSpecs(name, { container: "MKV", quality });
        const desc = [
          `\u{1F3AC} ${cleanName}`,
          `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
          specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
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
          filename: name,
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
var OVERALL_DEADLINE_MS = 25e3;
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
