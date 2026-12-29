"use strict";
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
    function extractUrlFilename2(url) {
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
      extractUrlFilename: extractUrlFilename2,
      extractHlsMasterSpecs,
      normalizeTechText,
      parseMediaSpecs: parseMediaSpecs2
    };
  }
});

// src/mallumv/index.js
var { extractUrlFilename, parseMediaSpecs } = require_media_specs();
var BASE_URL = "https://mallumv.study";
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
var OVERALL_DEADLINE_MS = 22e3;
var MIN_VIDEO_BYTES = 10 * 1024 * 1024;
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
var SKIP_BTN_RE = /hubcloud\.[^/]+\/(?:drive|box|video)\/admin|hubcloud\.fans|bit\.ly|tinyurl|t\.me|telegram|\/tg\/go|filesgram|whatsapp|wa\.me|winexch|a-ads|fuckingfast|gofile\.io|goflix\.sbs|transfer\.it|1fichier|megaup|vik1ngf1le|vikingfile|\/drive\/zd\/|\btbox\b|zipdisk|\.zip(?:$|[?#])|pixeldrain\.(?:com|dev)\/u\/negn6f|pixel\.hubcloud\.ist|jsdelivr|cdnjs|one\.one\.one\.one|google\.com\/search|play4u|snvhost|gamerxyt\.com|\/login\b|\/register\b/i;
var BAD_CT_RE = /text\/html|text\/css|application\/json|text\/plain|javascript|application\/(?:x-)?zip|application\/x-rar|application\/xml|text\/xml|image\//i;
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
function decodeEntities(s) {
  return String(s || "").replace(/&nbsp;|&#160;/gi, " ").replace(/&#0?38;|&amp;/gi, "&").replace(/&#8211;|&#8212;|&ndash;|&mdash;/gi, "-").replace(/&#8217;|&#8216;|&#0?39;/gi, "'").replace(/&quot;|&#8220;|&#8221;/gi, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function originOf(u) {
  const m = String(u || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}
function resolveAbs(base, rel) {
  if (!rel) return "";
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return "https:" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return String(base).replace(/[?#].*$/, "").replace(/[^/]*$/, "") + rel;
}
function normalizeHubCloud(url) {
  return String(url || "").replace(/hubcloud\.(ink|dad|cx|lol|top|rocks|site|buzz|ist|one|foo|club)/gi, "hubcloud.mov");
}
function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
function getText(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}), redirect: "follow" }, ms || 8e3);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return { text: yield res.text(), url: res.url || url };
  });
}
function tmdbFetch(pathAndQuery) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetchT(base + pathAndQuery, { headers: HEADERS }, 5e3);
        if (res.ok) {
          const d = yield res.json();
          if (d) return d;
        }
      } catch (e) {
      }
    }
    return null;
  });
}
function fetchTmdbMovie(tmdbId) {
  return __async(this, null, function* () {
    const d = yield tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return null;
    const titles = [];
    const seen = {};
    for (const t of [d.title, d.original_title]) {
      const clean = String(t || "").trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      titles.push(clean);
    }
    if (!titles.length) return null;
    return {
      titles,
      year: parseInt(String(d.release_date || "").slice(0, 4), 10) || null
    };
  });
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function stripAccents(str) {
  try {
    return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (e) {
    return String(str || "");
  }
}
function cleanTitle(s) {
  return stripAccents(s).toLowerCase().replace(/\b(?:[a-z]\.){2,}[a-z]?/gi, (m) => m.replace(/\./g, "")).replace(/[-_–—/:]+/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function romanToArabicQuery(s) {
  return String(s || "").replace(/\b(II|III|IV|V|VI)\b/g, (tok) => NUMWORDS[tok.toLowerCase()] || tok);
}
function cleanCandidateTitle(raw) {
  let t = stripTags(raw);
  t = t.replace(/^\s*»\s*/, "");
  t = t.replace(/^(?:4K|2160p|1440p|1080p|720p|480p|360p)\s+/i, "");
  t = t.replace(/\s+Quality\s+[\s\S]*$/i, "");
  t = t.replace(/\[[^\]]*\]/g, " ");
  t = t.replace(/\(\s*tamil\s*\)/gi, " ");
  t = t.replace(/\(\s*(?:19|20)\d{2}\s*\)/g, " ");
  return t.replace(/\s+/g, " ").trim();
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
function buildSearchQueries(info) {
  const queries = [];
  const seen = {};
  const add = (q) => {
    const clean = String(q || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2) return;
    const key = clean.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    queries.push(clean);
  };
  const q1 = String(info.titles[0] || "").replace(/\s+/g, " ").trim();
  add(q1);
  const head = q1.split(/[:\-–(]/)[0].trim();
  if (head && head.toLowerCase() !== q1.toLowerCase() && head.length >= 3) add(head);
  const arab = romanToArabicQuery(q1);
  if (arab !== q1) add(arab);
  const noDots = q1.replace(/\./g, "");
  if (noDots !== q1 && noDots.length >= 2) add(noDots);
  if (q1.length >= 3 && q1.length <= 5 && /^[A-Za-z]+$/.test(q1)) {
    add(q1.split("").join("."));
  }
  return queries;
}
function parseSearchCandidates(html, info, seenLinks) {
  const candidates = [];
  const aRe = /<a\b[^>]+href=["']([^"']*\/movie\/\d+\/[^"'?#]+\.xhtml)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while (m = aRe.exec(html)) {
    const rawHref = decodeEntities(m[1]).trim();
    const href = resolveAbs(BASE_URL + "/", rawHref);
    if (!href || seenLinks[href]) continue;
    const anchorText = stripTags(m[2]);
    if (!/\(\s*tamil\s*\)/i.test(anchorText) && !/[-_]tamil\.xhtml$/i.test(rawHref)) continue;
    seenLinks[href] = true;
    const yearM = anchorText.match(/\((\d{4})\)/) || rawHref.match(/[-_](\d{4})[-_]/);
    const candYear = yearM ? parseInt(yearM[1], 10) : null;
    let yearScore = 0;
    if (info.year && candYear) {
      const diff = Math.abs(candYear - info.year);
      if (diff === 0) yearScore = 0.25;
      else if (diff === 1) yearScore = 0.05;
      else continue;
    }
    const baseTitle = cleanCandidateTitle(anchorText);
    if (!baseTitle) continue;
    let bestSim = 0;
    for (const t of info.titles) {
      const sim = titleSimilarity(t, baseTitle);
      if (sim > bestSim) bestSim = sim;
      const tHead = t.split(/[:\-–(]/)[0].trim();
      if (tHead && tHead !== t && tHead.length >= 3) {
        const sim2 = titleSimilarity(tHead, baseTitle);
        if (sim2 > bestSim) bestSim = sim2;
      }
      const tArab = romanToArabicQuery(t);
      if (tArab !== t) {
        const sim3 = titleSimilarity(tArab, baseTitle);
        if (sim3 > bestSim) bestSim = sim3;
      }
    }
    if (bestSim < 0.78) continue;
    let bonus = 0;
    if (/\bweb-?dl\b/i.test(anchorText)) bonus += 0.1;
    if (/\b(?:cam|camrip|hdcam|hdts|hdtc|predvd|telesync)\b/i.test(anchorText)) bonus -= 0.35;
    candidates.push({
      url: href,
      title: anchorText,
      score: bestSim + yearScore + bonus
    });
  }
  return candidates;
}
function searchMalluMv(info) {
  return __async(this, null, function* () {
    const queries = buildSearchQueries(info);
    const seenLinks = {};
    for (const q of queries.slice(0, 3)) {
      try {
        const page = yield getText(`${BASE_URL}/search/${encodeURIComponent(q)}`, { Referer: BASE_URL + "/" }, 9500);
        const hits = parseSearchCandidates(page.text, info, seenLinks);
        if (hits.length) {
          hits.sort((a, b) => b.score - a.score);
          return hits.slice(0, 2);
        }
      } catch (e) {
      }
    }
    return [];
  });
}
function extractSize(s) {
  const m = String(s || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}
function sizeToMB(sizeStr) {
  const m = String(sizeStr || "").match(/(\d+(?:\.\d+)?)\s*(GB|MB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  if (!isFinite(val) || val <= 0) return 0;
  return m[2].toUpperCase() === "GB" ? val * 1024 : val;
}
function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || !isFinite(n) || n <= 0) return "";
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  return Math.round(n / (1024 * 1024)) + " MB";
}
function extractQuality(label, sizeMB) {
  const m = String(label || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (m) {
    const tok = m[1].toLowerCase();
    return tok === "4k" ? "2160p" : tok;
  }
  if (sizeMB > 0 && sizeMB <= 850) return "480p";
  if (sizeMB > 850) return "720p";
  return "HD";
}
function extractAudioInfo(label) {
  const t = String(label || "");
  const langs = [];
  if (/\btamil\b|\btam\b/i.test(t)) langs.push("Tamil");
  if (/\btelugu\b|\btel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b|\bmal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b|\bkan\b/i.test(t)) langs.push("Kannada");
  if (/\bhindi\b|\bhin\b/i.test(t)) langs.push("Hindi");
  if (/\benglish\b|\beng\b/i.test(t)) langs.push("English");
  if (!langs.length) return "Tamil";
  if (langs.indexOf("Tamil") > 0) {
    const idx = langs.indexOf("Tamil");
    langs.splice(idx, 1);
    langs.unshift("Tamil");
  }
  return langs.join(" + ");
}
function internalSortScore(item) {
  let score = 0;
  if (!item.hevc) score += 20;
  if (item.quality === "1080p" && item.sizeMB >= 1024 && item.sizeMB <= 6144) score += 15;
  else if (item.quality === "720p" && item.sizeMB >= 700 && item.sizeMB <= 2500) score += 10;
  else if (item.quality === "2160p" && item.sizeMB > 0 && item.sizeMB <= 25e3) score += 10;
  if (/\bweb-?dl\b/i.test(item.label)) score += 5;
  return score;
}
function parseMovieInternals(html, pageUrl) {
  const items = [];
  const seen = {};
  const aRe = /<a\b[^>]+href=["']([^"']*\/internal\/\d+\/\d+\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while (m = aRe.exec(html)) {
    const url = resolveAbs(pageUrl, decodeEntities(m[1]).trim());
    if (!url || seen[url]) continue;
    const label = stripTags(m[2]);
    if (!label) continue;
    if (/\bs\d+\s*ep?\s*\(?\d+\s*-\s*\d+/i.test(label)) continue;
    seen[url] = true;
    const size = extractSize(label);
    const sizeMB = sizeToMB(size);
    const quality = extractQuality(label, sizeMB);
    const hevc = /\b(hevc|x265|h\.?265)\b/i.test(label);
    const audio = extractAudioInfo(label);
    items.push({ url, label, quality, size, sizeMB, hevc, audio });
  }
  if (!items.length) return [];
  const tierMap = {};
  const tiers = [];
  for (const it of items) {
    if (!tierMap[it.quality]) {
      tierMap[it.quality] = { quality: it.quality, rank: QUALITY_RANK[it.quality] || 0, items: [] };
      tiers.push(tierMap[it.quality]);
    }
    tierMap[it.quality].items.push(it);
  }
  tiers.sort((a, b) => b.rank - a.rank);
  for (const tier of tiers) {
    tier.items.sort((a, b) => internalSortScore(b) - internalSortScore(a) || b.sizeMB - a.sizeMB);
    tier.items = tier.items.slice(0, 2);
  }
  return tiers.slice(0, 3);
}
function parseInternalMirrors(html) {
  const mirrors = [];
  const seen = {};
  const aRe = /<a\b[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>/gi;
  let m;
  while (m = aRe.exec(html)) {
    const url = decodeEntities(m[1]).trim();
    if (!url || seen[url] || SKIP_BTN_RE.test(url)) continue;
    const pdM = url.match(/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
    if (pdM) {
      if (pdM[1] === "negn6f") continue;
      seen[url] = true;
      mirrors.push({ host: "pixeldrain", rank: 6, url, pdId: pdM[1] });
    } else if (/gdflix\.|gdlink\./i.test(url)) {
      seen[url] = true;
      mirrors.push({ host: "gdflix", rank: 5, url });
    } else if (/hubcloud\./i.test(url)) {
      seen[url] = true;
      mirrors.push({ host: "hubcloud", rank: 5, url });
    } else if (/drivenext\.[^/]+\/dl\/[A-Za-z0-9_-]+/i.test(url)) {
      seen[url] = true;
      mirrors.push({ host: "drivenext", rank: 4, url });
    }
  }
  mirrors.sort((a, b) => b.rank - a.rank);
  return mirrors;
}
function verifyVideoUrl(url, minBytes) {
  return __async(this, null, function* () {
    const min = minBytes || MIN_VIDEO_BYTES;
    try {
      const r = yield fetchT(url, {
        headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
        redirect: "follow"
      }, 4e3);
      if (r.status !== 200 && r.status !== 206) return null;
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      if (BAD_CT_RE.test(ct)) return null;
      const cr = r.headers.get("content-range") || "";
      const totalM = cr.match(/\/(\d+)$/);
      const sizeBytes = totalM ? parseInt(totalM[1], 10) : parseInt(r.headers.get("content-length") || "0", 10);
      if (sizeBytes > 0 && sizeBytes < min) return null;
      const b = new Uint8Array(yield r.arrayBuffer());
      const isMkv = b.length >= 4 && b[0] === 26 && b[1] === 69 && b[2] === 223 && b[3] === 163;
      const mp4Box = b.length >= 8 ? String.fromCharCode(b[4], b[5], b[6], b[7]) : "";
      const isMp4 = mp4Box === "ftyp" || mp4Box === "moov" || mp4Box === "moof" || mp4Box === "styp" || mp4Box === "sidx";
      const isAvi = b.length >= 4 && b[0] === 82 && b[1] === 73 && b[2] === 70 && b[3] === 70;
      const isTs = b.length >= 1 && b[0] === 71;
      if (!isMkv && !isMp4 && !isAvi && !isTs) return null;
      return {
        url: r.url || url,
        detectedSize: sizeBytes > min ? formatBytes(sizeBytes) : ""
      };
    } catch (e) {
      return null;
    }
  });
}
function resolvePixelDrain(pdId) {
  return __async(this, null, function* () {
    const apiUrl = "https://pixeldrain.com/api/file/" + pdId;
    const ok = yield verifyVideoUrl(apiUrl, MIN_VIDEO_BYTES);
    if (!ok) return [];
    return [{
      url: ok.url,
      server: "PixelDrain",
      filename: "",
      detectedSize: ok.detectedSize
    }];
  });
}
function resolveGdFlix(gdUrl, referer) {
  return __async(this, null, function* () {
    try {
      const page = yield getText(gdUrl, { Referer: referer || BASE_URL + "/" }, 7500);
      const h5M = page.text.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
      const titleM = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const filename = stripTags(h5M && h5M[1] || titleM && titleM[1] || "").replace(/^\s*GDFlix\s*\|\s*/i, "").trim();
      const verified = [];
      const seen = {};
      let r2Url = "";
      const r2Re = /https?:\/\/pub-[^"'\s<>]+\.r2\.dev\/[^"'\s<>]+/gi;
      let rm;
      while (rm = r2Re.exec(page.text)) {
        const u = decodeEntities(rm[0]).trim();
        if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
        seen[u] = true;
        r2Url = u;
        break;
      }
      let pdUrl = "";
      const pdM = page.text.match(/https?:\/\/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
      if (pdM && pdM[1] !== "negn6f") {
        const candPd = "https://pixeldrain.com/api/file/" + pdM[1];
        if (!seen[candPd]) {
          seen[candPd] = true;
          pdUrl = candPd;
        }
      }
      const [r2Ok, pdOk] = yield Promise.all([
        r2Url ? verifyVideoUrl(r2Url, MIN_VIDEO_BYTES) : Promise.resolve(null),
        pdUrl ? verifyVideoUrl(pdUrl, MIN_VIDEO_BYTES) : Promise.resolve(null)
      ]);
      const pdVerified = pdOk ? {
        url: pdOk.url,
        server: "PixelDrain",
        filename,
        detectedSize: pdOk.detectedSize
      } : null;
      if (r2Ok) {
        verified.push({
          url: r2Ok.url,
          server: "GDFlix R2",
          filename,
          detectedSize: r2Ok.detectedSize
        });
        if (pdVerified) verified.push(pdVerified);
        return verified;
      }
      const cloudM = page.text.match(/href=["']((?:https?:\/\/[^"']*)?\/cloud\/[^"']+)["']/i);
      if (cloudM) {
        const cloudUrl = resolveAbs(page.url, decodeEntities(cloudM[1]).trim());
        try {
          const cPage = yield getText(cloudUrl, { Referer: page.url }, 5500);
          const cloudCands = [];
          const aRe = /href=["'](https?:\/\/[^"']+)["']/gi;
          let am;
          while (am = aRe.exec(cPage.text)) {
            const u = decodeEntities(am[1]).trim();
            if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
            if (/workers\.dev/i.test(u)) {
              seen[u] = true;
              cloudCands.push({ url: u, server: "GDFlix Cloud", rank: 3 });
            } else if (/cloudpaglu\.|\.r2\.dev/i.test(u)) {
              seen[u] = true;
              cloudCands.push({ url: u, server: "GDFlix Quick", rank: 2 });
            } else if (/googleusercontent\.com/i.test(u)) {
              seen[u] = true;
              cloudCands.push({ url: u, server: "GDFlix GUC", rank: 1 });
            }
          }
          cloudCands.sort((a, b) => b.rank - a.rank);
          const cloudChecked = yield Promise.all(
            cloudCands.slice(0, 2).map((c) => __async(null, null, function* () {
              const ok = yield verifyVideoUrl(c.url, MIN_VIDEO_BYTES);
              if (!ok) return null;
              return {
                url: ok.url,
                server: c.server,
                filename,
                detectedSize: ok.detectedSize
              };
            }))
          );
          for (const item of cloudChecked) {
            if (item) verified.push(item);
          }
        } catch (e) {
        }
      }
      if (pdVerified) verified.push(pdVerified);
      return verified.slice(0, 2);
    } catch (e) {
      return [];
    }
  });
}
function resolveHubCloud(hcUrl, referer) {
  return __async(this, null, function* () {
    try {
      const startUrl = normalizeHubCloud(hcUrl);
      const hcPage = yield getText(startUrl, { Referer: referer || BASE_URL + "/" }, 7e3);
      const titleM = hcPage.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const headerM = hcPage.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const filename = stripTags(headerM && headerM[1] || titleM && titleM[1] || "");
      const genM = hcPage.text.match(/["'](https?:\/\/[^"']*hubcloud\.php[^"']*)["']/i) || hcPage.text.match(/id="download"[^>]*href=["'](https?:\/\/[^"']+)["']/i) || hcPage.text.match(/href=["'](https?:\/\/[^"']*gamerxyt\.[^"']+)["']/i) || hcPage.text.match(/(https?:\/\/hubcloud\.[^"'\s<>]+\/box\/[^"'\s<>]+\?t=[^"'\s<>]+)/i);
      if (!genM) return [];
      const genUrl = decodeEntities(genM[1]).trim();
      const gPage = yield getText(genUrl, { Referer: hcPage.url }, 7e3);
      const candidates = [];
      const seen = {};
      const aRe = /<a\b[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]{0,180}?)<\/a>/gi;
      let am;
      while (am = aRe.exec(gPage.text)) {
        let url = decodeEntities(am[1]).trim();
        const text = stripTags(am[2]);
        if (!url || SKIP_BTN_RE.test(url) || SKIP_BTN_RE.test(text)) continue;
        const pdM = url.match(/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
        if (pdM) {
          if (pdM[1] === "negn6f") continue;
          url = "https://pixeldrain.com/api/file/" + pdM[1];
        }
        if (seen[url]) continue;
        if (pdM || /r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|pub-/i.test(url) || /fsl|10gbps|direct\s*download|download\s*file|pixelserver/i.test(text)) {
          seen[url] = true;
          const srv = pdM ? "PixelDrain" : /fslv2/i.test(text) ? "FSLv2 R2" : /fsl/i.test(text) ? "FSL R2" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
          const rank = /fsl/i.test(srv) ? 4 : pdM ? 3 : /10gbps/i.test(srv) ? 2 : 1;
          candidates.push({ url, server: srv, rank });
        }
      }
      candidates.sort((a, b) => b.rank - a.rank);
      const checked = yield Promise.all(
        candidates.slice(0, 2).map((c) => __async(null, null, function* () {
          const ok = yield verifyVideoUrl(c.url, MIN_VIDEO_BYTES);
          if (!ok) return null;
          return {
            url: ok.url,
            server: c.server,
            filename,
            detectedSize: ok.detectedSize
          };
        }))
      );
      return checked.filter(Boolean);
    } catch (e) {
      return [];
    }
  });
}
function resolveDriveNext(dnUrl) {
  return __async(this, null, function* () {
    try {
      const origin = originOf(dnUrl);
      const tokM = String(dnUrl || "").match(/\/dl\/([A-Za-z0-9_-]+)/);
      if (!origin || !tokM) return [];
      const token = tokM[1];
      const res = yield fetchT(
        `${origin}/dl/generate_link.php?token=${encodeURIComponent(token)}`,
        { method: "POST", headers: Object.assign({}, HEADERS, { Accept: "application/json", Referer: dnUrl }) },
        5500
      );
      if (!res.ok) return [];
      const data = yield res.json();
      if (!data || !data.success || !data.url) return [];
      const tokPage = yield getText(data.url, { Referer: dnUrl }, 5500);
      const html = tokPage.text;
      const candidates = [];
      const seen = {};
      const r2Re = /https?:\/\/pub-[^"'\s<>]+\.r2\.dev\/[^"'\s<>]+/gi;
      let rm;
      while (rm = r2Re.exec(html)) {
        const u = decodeEntities(rm[0]).trim();
        if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
        seen[u] = true;
        candidates.push(u);
      }
      const openARe = /<a\b[^>]*>/gi;
      let am;
      while (am = openARe.exec(html)) {
        const tag = am[0];
        if (!/data-direct=["']1["']/i.test(tag)) continue;
        const hm = tag.match(/href=["'](https?:\/\/[^"']+)["']/i);
        if (!hm) continue;
        const u = decodeEntities(hm[1]).trim();
        if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
        seen[u] = true;
        candidates.push(u);
      }
      const out = [];
      for (const u of candidates.slice(0, 2)) {
        const ok = yield verifyVideoUrl(u, MIN_VIDEO_BYTES);
        if (ok) {
          out.push({
            url: ok.url,
            server: "DriveNext R2",
            filename: "",
            detectedSize: ok.detectedSize
          });
          break;
        }
      }
      return out;
    } catch (e) {
      return [];
    }
  });
}
function resolveMirror(mirror, referer) {
  return __async(this, null, function* () {
    if (mirror.host === "pixeldrain") return yield resolvePixelDrain(mirror.pdId);
    if (mirror.host === "gdflix") return yield resolveGdFlix(mirror.url, referer);
    if (mirror.host === "hubcloud") return yield resolveHubCloud(mirror.url, referer);
    if (mirror.host === "drivenext") return yield resolveDriveNext(mirror.url);
    return [];
  });
}
function qRankOf(q) {
  const tok = String(q || "").toUpperCase();
  if (tok === "4K" || tok === "2160P") return QUALITY_RANK["2160p"];
  return QUALITY_RANK[String(q || "").toLowerCase()] || QUALITY_RANK[q] || 0;
}
function formatStream(entry, internalItem, displayTitle) {
  const resolvedFn = entry.filename || extractUrlFilename(entry.url) || "";
  const releaseMeta = [resolvedFn, internalItem.label].filter(Boolean).join(" ");
  const fmt = /\.mp4(\?|$)/i.test(entry.url) || /\.mp4$/i.test(resolvedFn) ? "mp4" : "mkv";
  const qLabel = internalItem.quality === "2160p" ? "4K" : internalItem.quality;
  const size = internalItem.size || entry.detectedSize || "";
  const specs = parseMediaSpecs(releaseMeta, { container: fmt.toUpperCase(), quality: qLabel });
  return {
    name: `MalluMV [${entry.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
      specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
      `Source: MalluMV \u2022 ${entry.server}`,
      size ? `\u{1F4BE} ${size}` : "",
      `\u{1F3A7} Audio: ${internalItem.audio}`
    ].filter(Boolean).join("\n"),
    url: entry.url,
    quality: qLabel,
    size: size || void 0,
    filename: resolvedFn || void 0,
    releaseMeta: releaseMeta || void 0,
    headers: {},
    subtitles: [],
    provider: "mallumv",
    type: fmt
  };
}
function dedupeAndSort(list) {
  const seen = {};
  const out = [];
  for (const s of list) {
    if (!s || !s.url || seen[s.url]) continue;
    seen[s.url] = true;
    out.push(s);
  }
  out.sort((a, b) => qRankOf(b.quality) - qRankOf(a.quality));
  return out;
}
function getStreamsInner(tmdbId, mediaType, partial, emitStream) {
  return __async(this, null, function* () {
    if (mediaType && mediaType !== "movie") return [];
    const startedAt = Date.now();
    try {
      const info = yield fetchTmdbMovie(tmdbId);
      if (!info) return [];
      const candidates = yield searchMalluMv(info);
      if (!candidates.length) return [];
      const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "");
      for (const cand of candidates) {
        if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 2500) break;
        let moviePage;
        try {
          moviePage = yield getText(cand.url, { Referer: BASE_URL + "/" }, 7500);
        } catch (e) {
          continue;
        }
        const tiers = parseMovieInternals(moviePage.text, moviePage.url);
        if (!tiers.length) continue;
        yield Promise.all(
          tiers.map((tier) => __async(null, null, function* () {
            if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 1500) return;
            let tierResolved = false;
            for (const internalItem of tier.items) {
              if (tierResolved || Date.now() - startedAt > OVERALL_DEADLINE_MS - 1500) break;
              let intPage;
              try {
                intPage = yield getText(internalItem.url, { Referer: moviePage.url }, 7500);
              } catch (e) {
                continue;
              }
              const mirrors = parseInternalMirrors(intPage.text);
              for (const mirror of mirrors) {
                if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 1500) break;
                const entries = yield resolveMirror(mirror, intPage.url);
                if (entries.length) {
                  for (const entry of entries) {
                    emitStream(formatStream(entry, internalItem, displayTitle));
                  }
                  tierResolved = true;
                  break;
                }
              }
            }
          }))
        );
        if (partial.length) {
          return dedupeAndSort(partial);
        }
      }
      return dedupeAndSort(partial);
    } catch (e) {
      return dedupeAndSort(partial);
    }
  });
}
function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  const emitStream = (s) => {
    if (!s) return;
    partial.push(s);
    if (typeof onStream === "function") {
      try {
        onStream(s);
      } catch (e) {
      }
    }
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(dedupeAndSort(partial));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, partial, emitStream).then(
      (r) => {
        clearTimeout(timer);
        resolve(r || []);
      },
      () => {
        clearTimeout(timer);
        resolve(dedupeAndSort(partial));
      }
    );
  });
}
module.exports = { name: "mallumv", getStreams };
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}
