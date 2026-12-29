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

// src/animedubhindi/index.js
var { extractUrlFilename, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://www.animedubhindi.one";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
var OVERALL_DEADLINE_MS = 22e3;
var MIN_VIDEO_BYTES = 5 * 1024 * 1024;
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
var SKIP_BTN_RE = /hubcloud\.[^/]+\/drive\/admin|hubcloud\.fans|t\.me|telegram|\/tg\/go|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|\/drive\/zd\/|\btbox\b|zipdisk|\.zip(?:$|[?#])|pixeldrain\.dev\/u\/negn6f|pixel\.hubcloud\.ist|jsdelivr|cdnjs|one\.one\.one\.one|tinyurl|google\.com\/search|play4u|snvhost|gamerxyt\.com/i;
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
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-").replace(/&#8217;|&#8216;|&#0?39;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function normalizeHubCloud(url) {
  return String(url || "").replace(/hubcloud\.(ink|dad|cx|lol|top|rocks|site|buzz|ist|one|foo)/gi, "hubcloud.mov");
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
function getText(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms || 8e3);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return { text: yield res.text(), url: res.url || url };
  });
}
function getJson(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 8500);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return yield res.json();
  });
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function stripAnimeTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/^\s*download\s+/i, "");
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:season\s*\d+|s0?\d+|hindi|tamil|telugu|malayalam|kannada|english|japanese|multi\s*audio|dual\s*audio|dubbed|episodes?|movie|all\s*ep|bluray|web-?dl|1080p|720p|480p|download)\b[\s\S]*/i, "");
  return t.replace(/[\[\]()|]/g, " ").replace(/\s+/g, " ").trim();
}
function extractYears(s) {
  const years = [];
  const re = /\b((?:19|20)\d{2})\b/g;
  let m;
  while (m = re.exec(String(s || ""))) years.push(+m[1]);
  return years;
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
function extractPostSeason(title) {
  const m = String(title || "").match(/\b(?:season|s)\s*0?(\d+)\b/i);
  return m ? parseInt(m[1], 10) : null;
}
function hasTamilMeta(fullTitle, contentHtml) {
  if (/\btamil\b/i.test(fullTitle)) return true;
  const plain = String(contentHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/\b(?:language|audio)s?\s*[:\-]?[\s\S]{0,160}\btamil\b/i.test(plain)) return true;
  return false;
}
function extractQuality(s) {
  const m = String(s || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return "HD";
  const tok = m[1].toLowerCase();
  return tok === "4k" ? "2160p" : tok;
}
function extractSize(s) {
  const m = String(s || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}
function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || !isFinite(n) || n <= 0) return "";
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  return Math.round(n / (1024 * 1024)) + " MB";
}
function extractAudioInfo(title, contentHtml) {
  const t = String(title || "") + " " + String(contentHtml || "").replace(/<[^>]+>/g, " ").slice(0, 700);
  const langs = [];
  if (/\btamil\b|\btam\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b|\bhin\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b|\btel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b|\bmal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b|\bkan\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b|\beng\b/i.test(t)) langs.push("English");
  if (/\bjapanese\b|\bjap\b/i.test(t)) langs.push("Japanese");
  return langs.length ? langs.join(" + ") : "Tamil";
}
function searchPosts(info, isSeries, season) {
  return __async(this, null, function* () {
    const mainTitle = info.titles[0];
    const qClean = String(mainTitle || "").replace(/['’]/g, "").trim();
    const head = qClean.split(/[:\-–(]/)[0].trim();
    const targetSeason = Number(season) || 1;
    const queries = [];
    if (isSeries) {
      const sBase = head && head.length >= 4 && /[:\-–('’]/.test(mainTitle) ? head : qClean;
      queries.push(`${sBase} Season ${targetSeason}`);
      if (sBase.toLowerCase() !== qClean.toLowerCase()) queries.push(sBase);
      else queries.push(qClean);
    } else {
      queries.push(qClean);
      if (head && head.toLowerCase() !== qClean.toLowerCase() && head.length >= 3) {
        queries.push(head);
      }
    }
    const responses = yield Promise.all(
      queries.slice(0, 2).map(
        (q) => getJson(
          `${BASE_URL}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&search_columns=post_title&per_page=30&_fields=id,link,title,content`,
          { Referer: BASE_URL + "/" }
        ).catch(() => [])
      )
    );
    const seen = {};
    const candidates = [];
    for (const list of responses) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        if (!p || !p.id || !p.link || seen[p.link]) continue;
        seen[p.link] = true;
        const fullTitle = decodeEntities(p.title && p.title.rendered || "").replace(/\s+/g, " ").trim();
        if (!fullTitle) continue;
        const hasTamilTitle = /\btamil\b/i.test(fullTitle);
        const isMultiCandidate = /\bmulti[\s-]*audio\b/i.test(fullTitle);
        if (!hasTamilTitle && !isMultiCandidate) continue;
        const postSeason = extractPostSeason(fullTitle);
        if (isSeries) {
          if (/\bmovie\b/i.test(fullTitle) && postSeason === null && !/\bepisode/i.test(fullTitle)) continue;
          if (postSeason !== null && postSeason !== targetSeason) continue;
          if (postSeason === null && targetSeason > 1) continue;
        } else {
          if (postSeason !== null) continue;
        }
        const base = stripAnimeTitle(fullTitle);
        let bestSim = 0;
        for (const t of info.titles) {
          const sim = titleSimilarity(t, base);
          if (sim > bestSim) bestSim = sim;
          const tHead = t.split(/[:\-–(]/)[0].trim();
          if (tHead && tHead !== t && tHead.length >= 3) {
            const sim2 = titleSimilarity(tHead, base);
            if (sim2 > bestSim) bestSim = sim2;
          }
        }
        if (bestSim < 0.75) continue;
        const years = extractYears(fullTitle);
        let yearScore = 0;
        if (!isSeries && info.year && years.length) {
          const minDiff = Math.min(...years.map((y) => Math.abs(y - info.year)));
          if (minDiff === 0) yearScore = 0.25;
          else if (minDiff === 1) yearScore = 0.05;
          else continue;
        }
        let bonus = 0;
        if (hasTamilTitle) bonus += 0.2;
        if (isSeries && postSeason !== null && postSeason === targetSeason) bonus += 0.2;
        candidates.push({
          id: p.id,
          link: p.link,
          title: fullTitle,
          content: p.content && p.content.rendered || "",
          hasTamilTitle,
          score: bestSim + yearScore + bonus
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, 2);
  });
}
function fetchPostContent(cand) {
  return __async(this, null, function* () {
    if (cand && cand.content) return cand.content;
    try {
      const j = yield getJson(`${BASE_URL}/wp-json/wp/v2/posts/${cand.id}?_fields=content`, { Referer: BASE_URL + "/" }, 7500);
      if (j && j.content && j.content.rendered) return j.content.rendered;
    } catch (e) {
    }
    try {
      const p = yield getText(cand.link, { Referer: BASE_URL + "/" }, 8e3);
      return p.text;
    } catch (e) {
      return "";
    }
  });
}
function parseAdhlinksItems(html, isSeries, episode) {
  let slice = html;
  if (isSeries && episode) {
    const epHeadings = [];
    const hRe = /<h[234][^>]*>[\s\S]{0,80}?\bEpisode\s*:?\s*0*(\d+)\b/gi;
    let hm;
    while (hm = hRe.exec(html)) {
      epHeadings.push({ idx: hm.index, ep: parseInt(hm[1], 10) });
    }
    if (epHeadings.length) {
      const target = epHeadings.findIndex((e) => e.ep === Number(episode));
      if (target < 0) return [];
      const start = epHeadings[target].idx;
      const end = target + 1 < epHeadings.length ? epHeadings[target + 1].idx : html.length;
      slice = html.slice(start, end);
    } else {
      return [];
    }
  }
  const gds = [];
  const gdRe = /https?:\/\/[^"'\s<>]*(?:gdflix|gdlink)\.[^"'\s<>]+/gi;
  let gm;
  while (gm = gdRe.exec(slice)) {
    const url = decodeEntities(gm[0]).trim();
    if (!url) continue;
    const before = decodeEntities(slice.slice(Math.max(0, gm.index - 220), gm.index).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    gds.push({
      url,
      idx: gm.index,
      label: before.slice(-100),
      quality: extractQuality(before),
      size: extractSize(before),
      hevc: /\b(hevc|x265|h\.?265)\b/i.test(before)
    });
  }
  const items = [];
  const seen = {};
  const hcRe = /https?:\/\/[^"'\s<>]*hubcloud\.[^"'\s<>]+/gi;
  let m;
  while (m = hcRe.exec(slice)) {
    const url = decodeEntities(m[0]).trim();
    if (!url || seen[url]) continue;
    seen[url] = true;
    const before = decodeEntities(slice.slice(Math.max(0, m.index - 220), m.index).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const quality = extractQuality(before);
    let pairGd = gds.find((g) => g.idx > m.index && g.idx - m.index < 600);
    if (!pairGd && quality !== "HD") {
      pairGd = gds.find((g) => g.quality === quality);
    }
    items.push({
      hcUrl: url,
      gdUrl: pairGd ? pairGd.url : "",
      label: before.slice(-100),
      quality,
      size: extractSize(before),
      hevc: /\b(hevc|x265|h\.?265)\b/i.test(before)
    });
  }
  if (!items.length && gds.length) {
    const seenG = {};
    for (const g of gds) {
      if (seenG[g.url]) continue;
      seenG[g.url] = true;
      items.push({
        hcUrl: "",
        gdUrl: g.url,
        label: g.label,
        quality: g.quality,
        size: g.size,
        hevc: g.hevc
      });
    }
  }
  items.sort((a, b) => {
    const qa = QUALITY_RANK[a.quality] || 0;
    const qb = QUALITY_RANK[b.quality] || 0;
    if (qb !== qa) return qb - qa;
    return (a.hevc ? 1 : 0) - (b.hevc ? 1 : 0);
  });
  const picked = [];
  const seenQ = {};
  for (const it of items) {
    const key = it.quality + (it.hevc ? "-hevc" : "");
    if (seenQ[key]) continue;
    seenQ[key] = true;
    picked.push(it);
    if (picked.length >= 4) break;
  }
  return picked;
}
function verifyVideoUrl(url, minBytes) {
  return __async(this, null, function* () {
    const min = minBytes || MIN_VIDEO_BYTES;
    try {
      const r = yield fetchT(url, {
        headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
        redirect: "follow"
      }, 5e3);
      if (r.status !== 200 && r.status !== 206) return null;
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      if (BAD_CT_RE.test(ct)) return null;
      const cr = r.headers.get("content-range") || "";
      const totalM = cr.match(/\/(\d+)$/);
      const sizeBytes = totalM ? parseInt(totalM[1], 10) : parseInt(r.headers.get("content-length") || "0", 10);
      if (sizeBytes > 0 && sizeBytes < min) return null;
      const b = new Uint8Array(yield r.arrayBuffer());
      const isMkv = b.length >= 4 && b[0] === 26 && b[1] === 69 && b[2] === 223 && b[3] === 163;
      const isMp4 = b.length >= 8 && b[4] === 102 && b[5] === 116 && b[6] === 121 && b[7] === 112;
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
function resolveHubCloud(hcUrl, referer) {
  return __async(this, null, function* () {
    try {
      const hcPage = yield getText(normalizeHubCloud(hcUrl), { Referer: referer || BASE_URL + "/" }, 8e3);
      const titleM = hcPage.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const headerM = hcPage.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const filename = decodeEntities((headerM && headerM[1] || titleM && titleM[1] || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      const genM = hcPage.text.match(/["'](https?:\/\/[^"']*hubcloud\.php[^"']*)["']/i) || hcPage.text.match(/id="download"[^>]*href="(https?:\/\/[^"]+)"/i) || hcPage.text.match(/href="(https?:\/\/[^"]*gamerxyt\.[^"]+)"/i);
      if (!genM) return [];
      const genUrl = decodeEntities(genM[1]).trim();
      const gPage = yield getText(genUrl, { Referer: hcPage.url }, 8e3);
      const candidates = [];
      const seen = {};
      const aRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,180}?)<\/a>/gi;
      let am;
      while (am = aRe.exec(gPage.text)) {
        let url = decodeEntities(am[1]).trim();
        const text = decodeEntities(am[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        if (!url || SKIP_BTN_RE.test(url) || SKIP_BTN_RE.test(text)) continue;
        const pdM = url.match(/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
        if (pdM) {
          if (pdM[1] === "negn6f") continue;
          url = "https://pixeldrain.com/api/file/" + pdM[1];
        }
        if (seen[url]) continue;
        if (pdM || /r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|pub-/i.test(url) || /fsl|10gbps|direct\s*download|download\s*file|pixelserver/i.test(text)) {
          seen[url] = true;
          const srv = pdM ? "PixelDrain" : /fslv2/i.test(text) ? "FSLv2 R2" : /fsl/i.test(text) ? "FSL R2" : /workers\.dev/i.test(url) ? "Workers" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
          const rank = /fsl/i.test(srv) ? 4 : pdM ? 3 : /workers|10gbps/i.test(srv) ? 2 : 1;
          candidates.push({ url, server: srv, rank });
        }
      }
      candidates.sort((a, b) => b.rank - a.rank);
      const verified = yield Promise.all(
        candidates.slice(0, 3).map((c) => __async(null, null, function* () {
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
      return verified.filter(Boolean).slice(0, 2);
    } catch (e) {
      return [];
    }
  });
}
function resolveGdflixPixelDrain(gdUrl, referer) {
  return __async(this, null, function* () {
    try {
      const page = yield getText(gdUrl, { Referer: referer || BASE_URL + "/" }, 7e3);
      const h5M = page.text.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
      const titleM = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const filename = decodeEntities((h5M && h5M[1] || titleM && titleM[1] || "").replace(/<[^>]+>/g, " ")).replace(/^\s*GDFlix\s*\|\s*/i, "").replace(/\s+/g, " ").trim();
      let r2Url = "";
      const r2M = page.text.match(/https?:\/\/pub-[^"'\s<>]+\.r2\.dev\/[^"'\s<>]+/i);
      if (r2M) r2Url = decodeEntities(r2M[0]).trim();
      const pdM = page.text.match(/https?:\/\/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
      const pdUrl = pdM && pdM[1] !== "negn6f" ? "https://pixeldrain.com/api/file/" + pdM[1] : "";
      if (!r2Url && !pdUrl) return [];
      const [r2Ok, pdOk] = yield Promise.all([
        r2Url ? verifyVideoUrl(r2Url, MIN_VIDEO_BYTES) : Promise.resolve(null),
        pdUrl ? verifyVideoUrl(pdUrl, MIN_VIDEO_BYTES) : Promise.resolve(null)
      ]);
      const out = [];
      if (r2Ok) {
        out.push({
          url: r2Ok.url,
          server: "GDFlix R2",
          filename,
          detectedSize: r2Ok.detectedSize
        });
      }
      if (pdOk) {
        out.push({
          url: pdOk.url,
          server: "PixelDrain",
          filename,
          detectedSize: pdOk.detectedSize
        });
      }
      return out;
    } catch (e) {
      return [];
    }
  });
}
function resolveAdhItem(item, adhPageUrl) {
  return __async(this, null, function* () {
    if (item.hcUrl) {
      const links = yield resolveHubCloud(item.hcUrl, adhPageUrl);
      if (links.length) return links;
    }
    if (item.gdUrl) {
      return yield resolveGdflixPixelDrain(item.gdUrl, adhPageUrl);
    }
    return [];
  });
}
function formatStream(entry, item, displayTitle, audioInfo) {
  const resolvedFn = entry.filename || extractUrlFilename(entry.url) || "";
  const releaseMeta = [resolvedFn, item.label].filter(Boolean).join(" ");
  const fnQuality = extractQuality(resolvedFn);
  const quality = item.quality !== "HD" ? item.quality : fnQuality;
  const size = item.size || extractSize(resolvedFn) || entry.detectedSize || "";
  const fmt = /\.mp4(\?|$)/i.test(entry.url) || /\.mp4$/i.test(resolvedFn) ? "mp4" : "mkv";
  const qLabel = quality === "2160p" ? "4K" : quality;
  const specs = parseMediaSpecs(releaseMeta, { container: fmt.toUpperCase(), quality: qLabel });
  return {
    name: `AnimeDubHindi [${entry.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
      specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
      `Source: AnimeDubHindi \u2022 ${entry.server}`,
      size ? `\u{1F4BE} ${size}` : "",
      `\u{1F3A7} Audio: ${audioInfo}`
    ].filter(Boolean).join("\n"),
    url: entry.url,
    quality: qLabel,
    size: size || void 0,
    filename: resolvedFn || void 0,
    releaseMeta: releaseMeta || void 0,
    headers: {},
    subtitles: [],
    provider: "animedubhindi",
    type: fmt
  };
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    try {
      const isSeries = mediaType === "tv" || mediaType === "series";
      const ep = isSeries ? "tv" : "movie";
      const d = yield tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const info = {
        titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
        year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null
      };
      if (!info.titles.length) return [];
      const candidates = yield searchPosts(info, isSeries, season);
      if (!candidates.length) return [];
      const displayTitle = info.titles[0] + (info.year && !isSeries ? ` (${info.year})` : "") + (isSeries && season && episode ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "");
      for (const cand of candidates) {
        let contentHtml = yield fetchPostContent(cand);
        if (!contentHtml) continue;
        if (!cand.hasTamilTitle && !hasTamilMeta(cand.title, contentHtml)) continue;
        let adhM = contentHtml.match(/https?:\/\/[^"'\s<>]*adhlinks\.[^"'\s<>]+/i);
        if (!adhM) {
          try {
            const postPage = yield getText(cand.link, { Referer: BASE_URL + "/" }, 8e3);
            contentHtml = postPage.text;
            adhM = contentHtml.match(/https?:\/\/[^"'\s<>]*adhlinks\.[^"'\s<>]+/i);
          } catch (e) {
          }
        }
        if (!adhM) continue;
        let adhPage;
        try {
          adhPage = yield getText(decodeEntities(adhM[0]).trim(), { Referer: cand.link }, 8e3);
        } catch (e) {
          continue;
        }
        const items = parseAdhlinksItems(adhPage.text, isSeries, episode);
        if (!items.length) continue;
        const audioInfo = extractAudioInfo(cand.title, contentHtml);
        const resolvedLists = yield Promise.all(
          items.map(
            (item) => resolveAdhItem(item, adhPage.url).then(
              (links) => links.map((entry) => {
                const s = formatStream(entry, item, displayTitle, audioInfo);
                partial.push(s);
                return s;
              })
            ).catch(() => [])
          )
        );
        const seenUrl = {};
        const out = [];
        for (const list of resolvedLists) {
          for (const s of list) {
            if (!s || !s.url || seenUrl[s.url]) continue;
            seenUrl[s.url] = true;
            out.push(s);
          }
        }
        if (out.length) {
          out.sort((a, b) => (QUALITY_RANK[b.quality === "4K" ? "2160p" : b.quality] || 0) - (QUALITY_RANK[a.quality === "4K" ? "2160p" : a.quality] || 0));
          return out;
        }
      }
      return [];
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
      resolve(partial.slice().sort((a, b) => (QUALITY_RANK[b.quality === "4K" ? "2160p" : b.quality] || 0) - (QUALITY_RANK[a.quality === "4K" ? "2160p" : a.quality] || 0)));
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
module.exports = { name: "animedubhindi", getStreams };
