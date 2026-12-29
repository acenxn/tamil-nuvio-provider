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

// src/myflixbd/index.js
var { extractHlsMasterSpecs, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://myflixbd.to";
var WATCHCDN_ORIGIN = "https://play.watchcdn1.space";
var ULTRASHOW_ORIGIN = "https://p.ultrashow.club";
var ULTRASHOW_PUB = "rmqb91r8djj4";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
var OVERALL_DEADLINE_MS = 2e4;
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 1 };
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
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-").replace(/&#8217;|&#8216;|&#0?39;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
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
function getTextRaw(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms || 8e3);
    const text = yield res.text();
    return { ok: res.ok, status: res.status, text, url: res.url || url };
  });
}
function getJson(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 7500);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return yield res.json();
  });
}
var B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64ToBytes(b64) {
  const clean = String(b64 || "").replace(/[^A-Za-z0-9+/]/g, "");
  const out = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const val = B64_CHARS.indexOf(clean.charAt(i));
    if (val < 0) continue;
    buf = buf << 6 | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push(buf >>> bits & 255);
    }
  }
  return out;
}
function utf8Decode(bytes) {
  let out = "";
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const c = bytes[i++];
    if (c < 128) {
      out += String.fromCharCode(c);
    } else if (c >= 192 && c < 224) {
      const c2 = bytes[i++];
      out += String.fromCharCode((c & 31) << 6 | c2 & 63);
    } else if (c >= 224 && c < 240) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode((c & 15) << 12 | (c2 & 63) << 6 | c3 & 63);
    } else {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp = (c & 7) << 18 | (c2 & 63) << 12 | (c3 & 63) << 6 | c4 & 63;
      const u = cp - 65536;
      out += String.fromCharCode(55296 + (u >> 10), 56320 + (u & 1023));
    }
  }
  return out;
}
function decodeWatchCdnPayload(encoded) {
  const bytes = b64ToBytes(encoded);
  if (bytes.length < 5) return null;
  let a = 0;
  for (let i = 0; i < 4; i++) {
    a = a * 256 + bytes[i] >>> 0;
  }
  const plain = [];
  for (let i = 4; i < bytes.length; i++) {
    a = Math.imul(a, 1664525) + 1013904223 >>> 0;
    plain.push(bytes[i] ^ a >>> 24);
  }
  return JSON.parse(utf8Decode(plain));
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function stripPostTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?[\s\S]*$/, "");
  t = t.replace(/\b(season\s*\d+|multi\s*audio|dual\s*audio|hindi\s*dubbed|bangla\s*dubbed|tamil|hindi|telugu|malayalam|kannada|english|watch\s*online|download|web-?dl|web-?rip|bluray)\b[\s\S]*/i, "");
  return t.replace(/[\[\]()]/g, " ").replace(/\s+/g, " ").trim();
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
function langFromToken(tok) {
  const s = String(tok || "").toLowerCase().trim();
  if (!s) return "";
  if (s === "ta" || s === "tam" || s.indexOf("tamil") >= 0 || s.indexOf("\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD") >= 0) return "Tamil";
  if (s === "hi" || s === "hin" || s.indexOf("hindi") >= 0) return "Hindi";
  if (s === "te" || s === "tel" || s.indexOf("telugu") >= 0) return "Telugu";
  if (s === "ml" || s === "mal" || s.indexOf("malayalam") >= 0) return "Malayalam";
  if (s === "kn" || s === "kan" || s.indexOf("kannada") >= 0) return "Kannada";
  if (s === "en" || s === "eng" || s.indexOf("english") >= 0) return "English";
  if (s === "ko" || s === "kor" || s.indexOf("korean") >= 0) return "Korean";
  if (s === "ja" || s === "jpn" || s.indexOf("japanese") >= 0) return "Japanese";
  if (s === "bn" || s === "ben" || s.indexOf("bangla") >= 0 || s.indexOf("bengali") >= 0) return "Bengali";
  if (s === "zh" || s === "chi" || s.indexOf("chinese") >= 0) return "Chinese";
  return "";
}
function parseAudioTracks(masterText) {
  const langs = [];
  let trackCount = 0;
  const re = /#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO[^\r\n]*/gi;
  let m;
  while (m = re.exec(masterText)) {
    trackCount++;
    const line = m[0];
    const lm = line.match(/LANGUAGE="([^"]+)"/i);
    const nm = line.match(/NAME="([^"]+)"/i);
    const lang = langFromToken(lm && lm[1]) || langFromToken(nm && nm[1]);
    if (lang && langs.indexOf(lang) < 0) langs.push(lang);
  }
  const hasTamil = langs.indexOf("Tamil") >= 0;
  langs.sort((a, b) => a === "Tamil" ? -1 : b === "Tamil" ? 1 : 0);
  return { trackCount, langs, hasTamil };
}
function maxResolutionFromMaster(text) {
  let maxH = 0;
  const re = /RESOLUTION=\d+x(\d+)/gi;
  let m;
  while (m = re.exec(text)) {
    const h = parseInt(m[1], 10) || 0;
    if (h > maxH) maxH = h;
  }
  if (maxH >= 2e3) return "2160p";
  if (maxH >= 1300) return "1440p";
  if (maxH >= 1e3) return "1080p";
  if (maxH >= 680) return "720p";
  if (maxH >= 440) return "480p";
  if (maxH > 0) return "360p";
  return "HD";
}
function findFallbackWatchCdnUrl(info, isSeries, season, episode) {
  return __async(this, null, function* () {
    const typePath = isSeries ? "tv_show" : "movie";
    const query = info.titles[0];
    let list = [];
    try {
      list = yield getJson(
        `${BASE_URL}/wp-json/wp/v2/${typePath}?search=${encodeURIComponent(query)}&per_page=8&_fields=id,link,title`,
        { Referer: BASE_URL + "/" }
      );
    } catch (e) {
      return null;
    }
    if (!Array.isArray(list)) return null;
    const candidates = [];
    for (const p of list) {
      if (!p || !p.link) continue;
      const rawTitle = decodeEntities(p.title && p.title.rendered || "").replace(/\s+/g, " ").trim();
      if (!rawTitle) continue;
      const isPostTv = /\/tv-show\//i.test(p.link);
      if (isSeries && !isPostTv) continue;
      if (!isSeries && isPostTv) continue;
      const base = stripPostTitle(rawTitle);
      let bestSim = 0;
      for (const t of info.titles) {
        const sim = titleSimilarity(t, base);
        if (sim > bestSim) bestSim = sim;
      }
      if (bestSim < 0.78) continue;
      const ym = rawTitle.match(/\b((?:19|20)\d{2})\b/);
      let bonus = 0;
      if (info.year && ym) {
        const diff = Math.abs(parseInt(ym[1], 10) - info.year);
        if (diff > 1) continue;
        if (diff === 0) bonus += 0.2;
      }
      if (/\btamil\b/i.test(rawTitle)) bonus += 0.25;
      if (/\bmulti\s*audio\b/i.test(rawTitle)) bonus += 0.15;
      if (/\b(hindi\s*dubbed|bangla\s*dubbed|no\s*dub)\b/i.test(rawTitle) && !/\btamil\b/i.test(rawTitle)) bonus -= 0.1;
      candidates.push({ link: p.link, title: rawTitle, score: bestSim + bonus });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length) return null;
    const best = candidates[0];
    const postRes = yield getTextRaw(best.link, { Referer: BASE_URL + "/" }, 7500);
    if (!postRes.ok) return null;
    const m = postRes.text.match(/https?:\/\/play\.watchcdn1\.space\/(?:v|tv)\/[^"'\s<>\\]+/i);
    if (!m) return null;
    let embedUrl = decodeEntities(m[0]);
    if (isSeries && season && episode) {
      embedUrl = embedUrl.replace(/\/s\d+\/ep\d+/i, `/s${season}/ep${episode}`);
    }
    return { url: embedUrl, postTitle: best.title };
  });
}
function resolveWatchCdn(info, isSeries, season, episode, displayTitle) {
  return __async(this, null, function* () {
    if (!info.imdbId) return null;
    let targetUrl = isSeries ? `${WATCHCDN_ORIGIN}/tv/${encodeURIComponent(info.imdbId)}/s${season || 1}/ep${episode || 1}` : `${WATCHCDN_ORIGIN}/v/${encodeURIComponent(info.imdbId)}`;
    let matchedPostTitle = "";
    let res = yield getTextRaw(targetUrl, { Referer: BASE_URL + "/" }, 7500);
    if (!res.ok && res.status === 404) {
      const fb = yield findFallbackWatchCdnUrl(info, isSeries, season, episode);
      if (!fb) return null;
      targetUrl = fb.url;
      matchedPostTitle = fb.postTitle;
      res = yield getTextRaw(targetUrl, { Referer: BASE_URL + "/" }, 7500);
    }
    if (!res.ok) return null;
    const pm = res.text.match(/window\.__P\s*=\s*"([^"]+)"/);
    if (!pm) return null;
    let payload;
    try {
      payload = decodeWatchCdnPayload(pm[1]);
    } catch (e) {
      return null;
    }
    if (!payload || !payload.src || !/^https?:\/\//i.test(payload.src)) return null;
    const reqHeaders = { Referer: WATCHCDN_ORIGIN + "/", "User-Agent": UA };
    const masterRes = yield getTextRaw(payload.src, reqHeaders, 7e3);
    if (!masterRes.ok || !/#EXTM3U/i.test(masterRes.text)) return null;
    const audio = parseAudioTracks(masterRes.text);
    if (!audio.hasTamil) {
      const isDubOnlyPost = /\b(hindi\s*dubbed|bangla\s*dubbed)\b/i.test(matchedPostTitle) && !/\bmulti\s*audio\b/i.test(matchedPostTitle);
      const allowNoTrackTamil = audio.trackCount === 0 && info.origLang === "ta" && !isDubOnlyPost;
      if (!allowNoTrackTamil) return null;
    }
    const resLabel = maxResolutionFromMaster(masterRes.text);
    const audioStr = audio.langs.length ? audio.langs.join(" + ") : "Tamil";
    const releaseMeta = [extractHlsMasterSpecs(masterRes.text), matchedPostTitle].filter(Boolean).join(" ");
    const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: resLabel });
    const subs = [];
    if (Array.isArray(payload.subs)) {
      const seenSub = {};
      for (const s of payload.subs) {
        if (!s || !s.url || seenSub[s.url]) continue;
        seenSub[s.url] = true;
        subs.push({ url: s.url, lang: s.lang || "eng" });
      }
    }
    return {
      name: `MyFlixBD [WatchCDN] (${resLabel})`,
      title: displayTitle,
      description: [
        displayTitle,
        `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
        specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
        "Source: MyFlixBD \u2022 WatchCDN",
        `\u{1F3A7} Audio: ${audioStr}`
      ].filter(Boolean).join("\n"),
      url: payload.src,
      quality: resLabel,
      releaseMeta: releaseMeta || void 0,
      headers: reqHeaders,
      subtitles: subs,
      provider: "myflixbd",
      type: "m3u8"
    };
  });
}
function resolveUltraShow(tmdbId, displayTitle) {
  return __async(this, null, function* () {
    const playerUrl = `${ULTRASHOW_ORIGIN}/?tmdb_id=${encodeURIComponent(tmdbId)}&pub=${ULTRASHOW_PUB}`;
    const res = yield getTextRaw(playerUrl, { Referer: BASE_URL + "/" }, 7500);
    if (!res.ok) return null;
    const m = res.text.match(/https:\/\/media\.ultrashow\.club\/[^"'\s<>]*master\.m3u8[^"'\s<>]*/i);
    if (!m) return null;
    const masterUrl = decodeEntities(m[0].replace(/\\u0026/gi, "&")).replace(/\\+$/, "");
    const reqHeaders = {
      Referer: ULTRASHOW_ORIGIN + "/",
      Origin: ULTRASHOW_ORIGIN,
      "User-Agent": UA
    };
    const masterRes = yield getTextRaw(masterUrl, reqHeaders, 7e3);
    if (!masterRes.ok || !/#EXTM3U/i.test(masterRes.text)) return null;
    const audio = parseAudioTracks(masterRes.text);
    if (!audio.hasTamil) return null;
    const resLabel = maxResolutionFromMaster(masterRes.text);
    const audioStr = audio.langs.join(" + ");
    const hlsSpecs = extractHlsMasterSpecs(masterRes.text);
    const specs = parseMediaSpecs(hlsSpecs, { container: "HLS", quality: resLabel });
    return {
      name: `MyFlixBD [UltraShow] (${resLabel})`,
      title: displayTitle,
      description: [
        displayTitle,
        `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
        specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
        "Source: MyFlixBD \u2022 UltraShow",
        `\u{1F3A7} Audio: ${audioStr}`
      ].filter(Boolean).join("\n"),
      url: masterUrl,
      quality: resLabel,
      releaseMeta: hlsSpecs || void 0,
      headers: reqHeaders,
      subtitles: [],
      provider: "myflixbd",
      type: "m3u8"
    };
  });
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    try {
      const isSeries = mediaType === "tv" || mediaType === "series";
      const ep = isSeries ? "tv" : "movie";
      const d = yield tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`);
      if (!d) return [];
      const info = {
        titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
        year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null,
        origLang: d.original_language || "",
        imdbId: d.imdb_id || d.external_ids && d.external_ids.imdb_id || ""
      };
      if (!info.titles.length) return [];
      const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "") + (isSeries && season && episode ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "");
      const jobs = [
        resolveWatchCdn(info, isSeries, season, episode, displayTitle).then((s) => {
          if (s) partial.push(s);
          return s;
        }).catch(() => null)
      ];
      if (!isSeries) {
        jobs.push(
          resolveUltraShow(tmdbId, displayTitle).then((s) => {
            if (s) partial.push(s);
            return s;
          }).catch(() => null)
        );
      }
      const results = yield Promise.all(jobs);
      const seen = {};
      const out = [];
      for (const s of results) {
        if (!s || !s.url || seen[s.url]) continue;
        seen[s.url] = true;
        out.push(s);
      }
      out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
      return out;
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
      resolve(partial.slice().sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (res) => {
        clearTimeout(timer);
        resolve(res || []);
      },
      () => {
        clearTimeout(timer);
        resolve([]);
      }
    );
  });
}
module.exports = { name: "myflixbd", getStreams };
