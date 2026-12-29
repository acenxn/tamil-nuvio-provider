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

// src/movieshunt/index.js
var { extractUrlFilename, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://movieshunt.cam";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7e3);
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
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-").replace(/&#8217;|&#8216;|&#039;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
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
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 7e3);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return yield res.json();
  });
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function stripReleaseTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}(?:\s*[-–]\s*(?:19|20)\d{2})?\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:season\s*\d+|web-?dl|bluray|hq-?hdtc|hdrip|multi\s*audio|dual\s*audio|hindi|tamil|telugu|malayalam|kannada|english|480p|720p|1080p|2160p|4k|reloaded|uncut|director'?s?\s*cut)\b[\s\S]*/i, "");
  return t.replace(/\s+/g, " ").trim();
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
  if (wa.length === 1) {
    if (wb[0] === wa[0] && wb.length <= 2) return 0.7;
    return 0;
  }
  const setA = new Set(wa);
  const setB = new Set(wb);
  let overlap = 0;
  for (const w of setA) if (setB.has(w)) overlap++;
  return overlap * 2 / (setA.size + setB.size);
}
function postMatchesSeason(title, season) {
  if (!season) return true;
  const s = Number(season);
  const rangeM = title.match(/season\s*(\d+)\s*[-–to]+\s*(\d+)/i);
  if (rangeM) return s >= Number(rangeM[1]) && s <= Number(rangeM[2]);
  const singleM = title.match(/\b(?:season|s)\s*0?(\d+)\b/i);
  if (singleM) return Number(singleM[1]) === s;
  return true;
}
function searchMoviesHunt(info, mediaType, season) {
  return __async(this, null, function* () {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const mainTitle = info.titles[0];
    const queries = [];
    if (info.year && !isSeries) queries.push(`${mainTitle} ${info.year}`);
    queries.push(mainTitle);
    const head = mainTitle.split(/[:\-–(]/)[0].trim();
    if (head && head.toLowerCase() !== mainTitle.toLowerCase() && head.length >= 3) {
      queries.push(head);
    }
    const seen = {};
    const candidates = [];
    const responses = yield Promise.all(
      queries.slice(0, 2).map(
        (q) => getJson(`${BASE_URL}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=15&_fields=id,link,title,content`).catch(() => [])
      )
    );
    for (const list of responses) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        if (!p || !p.link || seen[p.link]) continue;
        seen[p.link] = true;
        const fullTitle = decodeEntities(p.title && p.title.rendered || "").replace(/\s+/g, " ").trim();
        if (!fullTitle) continue;
        const postIsSeries = /\b(season\s*\d+|ep-?\d+|web\s*series|complete\s*.*series)\b/i.test(fullTitle);
        if (isSeries && !postIsSeries) continue;
        if (!isSeries && postIsSeries) continue;
        if (isSeries && !postMatchesSeason(fullTitle, season)) continue;
        const base = stripReleaseTitle(fullTitle);
        let bestSim = 0;
        for (const t of info.titles) {
          const sim = titleSimilarity(t, base);
          if (sim > bestSim) bestSim = sim;
          const tHead = t.split(/[:\-–(]/)[0].trim();
          if (tHead && tHead !== t) {
            const sim2 = titleSimilarity(tHead, base);
            if (sim2 > bestSim) bestSim = sim2;
          }
        }
        if (bestSim < 0.78) continue;
        const years = extractYears(fullTitle);
        let yearScore = 0;
        if (info.year && years.length) {
          const minDiff = Math.min(...years.map((y) => Math.abs(y - info.year)));
          if (minDiff === 0) yearScore = 0.25;
          else if (minDiff === 1) yearScore = 0.05;
          else if (!isSeries && minDiff > 1) continue;
        }
        let langBonus = 0;
        if (/\btamil\b/i.test(fullTitle)) langBonus += 0.15;
        else if (/\bmulti\s*audio\b/i.test(fullTitle)) langBonus += 0.08;
        if (/\bhdtc|cam|hdcam|ts\b/i.test(fullTitle)) langBonus -= 0.12;
        candidates.push({
          link: p.link,
          title: fullTitle,
          content: p.content && p.content.rendered || "",
          score: bestSim + yearScore + langBonus
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] || null;
  });
}
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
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
function extractAudioInfo(s) {
  const t = String(s || "");
  const langs = [];
  if (/\btamil\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b/i.test(t)) langs.push("English");
  if (langs.length) return langs.join(" + ");
  if (/\bmulti\s*audio\b/i.test(t)) return "Multi-Audio";
  if (/\bdual\s*audio\b/i.test(t)) return "Dual-Audio";
  return "Multi-Audio";
}
function parsePostAbhilinks(html) {
  const items = [];
  const seen = {};
  const blockRe = /<h[345][^>]*>([\s\S]*?)<\/h[345]>\s*<div[^>]*downloads-btns-div[^>]*>([\s\S]*?)<\/div>/gi;
  let m;
  while (m = blockRe.exec(html)) {
    const heading = decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const linkM = m[2].match(/href="(https?:\/\/[^"]+)"/i);
    if (!linkM) continue;
    const url = decodeEntities(linkM[1]).trim();
    if (seen[url]) continue;
    seen[url] = true;
    items.push({ url, heading, quality: extractQuality(heading), size: extractSize(heading) });
  }
  if (!items.length) {
    const fallbackRe = /href="(https?:\/\/abhilinks\.[^"]+)"/gi;
    let fm;
    while (fm = fallbackRe.exec(html)) {
      const url = decodeEntities(fm[1]).trim();
      if (seen[url]) continue;
      seen[url] = true;
      items.push({ url, heading: "", quality: "HD", size: "" });
    }
  }
  return items;
}
function parseAbhilinksEntries(html, isSeries, episode) {
  const entries = [];
  const blockRe = /<h([45])[^>]*>([\s\S]*?)<\/h\1>\s*<div[^>]*downloads-btns-div[^>]*>([\s\S]*?)<\/div>/gi;
  let m;
  while (m = blockRe.exec(html)) {
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const btnsHtml = m[3];
    if (isSeries && episode) {
      const epM = label.match(/(?:episode|ep)s?\s*[:\-]?\s*0?(\d+)/i);
      if (epM && Number(epM[1]) !== Number(episode)) continue;
    }
    const hcM = btnsHtml.match(/href="(https?:\/\/[^"]*hubcloud\.[^"]+)"/i);
    if (hcM) {
      entries.push({
        hubcloudUrl: decodeEntities(hcM[1]).trim(),
        label,
        quality: extractQuality(label),
        size: extractSize(label)
      });
    }
  }
  return entries;
}
function resolveHubCloud(hcUrl, referer) {
  return __async(this, null, function* () {
    try {
      const hcPage = yield getText(hcUrl, { Referer: referer || "https://abhilinks.site/" }, 8e3);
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
        const url = decodeEntities(am[1]).trim();
        const text = decodeEntities(am[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        if (!url || seen[url]) continue;
        if (/hubcloud\.[^/]+\/drive\/admin|hubcloud\.fans|t\.me|telegram|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|\/drive\/zd\/|pixeldrain/i.test(url)) {
          continue;
        }
        if (/r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|cdn\./i.test(url) || /fsl\s*server|10gbps|direct\s*download|download\s*file/i.test(text)) {
          seen[url] = true;
          const srv = /fsl/i.test(text) ? "FSL R2" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
          candidates.push({ url, server: srv });
        }
      }
      const verified = yield Promise.all(
        candidates.slice(0, 3).map((c) => __async(null, null, function* () {
          try {
            const r = yield fetchT(c.url, {
              headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
              redirect: "follow"
            }, 5e3);
            if (r.status !== 200 && r.status !== 206) return null;
            const ct = (r.headers.get("content-type") || "").toLowerCase();
            if (/text\/html|application\/json|text\/plain/.test(ct)) return null;
            return { url: r.url || c.url, server: c.server, filename };
          } catch (e) {
            return null;
          }
        }))
      );
      return verified.filter(Boolean);
    } catch (e) {
      return [];
    }
  });
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    partial = partial || [];
    try {
      const isSeries = mediaType === "tv" || mediaType === "series";
      const ep = isSeries ? "tv" : "movie";
      const d = yield tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const info = {
        titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
        year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4), 10) || null
      };
      if (!info.titles.length) return [];
      const post = yield searchMoviesHunt(info, mediaType, season);
      if (!post) return [];
      const postHtml = post.content || (yield getText(post.link, { Referer: BASE_URL + "/" }, 8e3)).text;
      const postUrl = post.link;
      const abhiItems = parsePostAbhilinks(postHtml);
      if (!abhiItems.length) return [];
      const audioInfo = extractAudioInfo(post.title);
      const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "") + (isSeries && season && episode ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "");
      const abhiTargets = isSeries ? abhiItems.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)).slice(0, 3) : abhiItems.slice(0, 2);
      const hcJobs = [];
      const seenHc = {};
      const abhiPages = yield Promise.all(
        abhiTargets.map(
          (item) => getText(item.url, { Referer: postUrl }, 8e3).then((p) => ({ item, html: p.text, url: p.url })).catch(() => null)
        )
      );
      for (const ap of abhiPages) {
        if (!ap) continue;
        const entries = parseAbhilinksEntries(ap.html, isSeries, episode);
        for (const e of entries) {
          if (!e.hubcloudUrl || seenHc[e.hubcloudUrl]) continue;
          seenHc[e.hubcloudUrl] = true;
          const quality = e.quality !== "HD" ? e.quality : ap.item.quality;
          const size = e.size || ap.item.size;
          hcJobs.push({
            hubcloudUrl: e.hubcloudUrl,
            referer: ap.url,
            quality,
            size,
            label: e.label || ap.item.heading
          });
        }
      }
      if (!hcJobs.length) return [];
      hcJobs.sort((a, b) => {
        const qa = QUALITY_RANK[a.quality] || 0;
        const qb = QUALITY_RANK[b.quality] || 0;
        if (qb !== qa) return qb - qa;
        return (/hevc/i.test(a.label) ? 1 : 0) - (/hevc/i.test(b.label) ? 1 : 0);
      });
      const picked = [];
      const seenQ = {};
      for (const job of hcJobs) {
        if (picked.length >= 4) break;
        const qKey = job.quality + (/hevc/i.test(job.label) ? "-hevc" : "");
        if (seenQ[qKey]) continue;
        seenQ[qKey] = true;
        picked.push(job);
      }
      const resolvedLists = yield Promise.all(
        picked.map(
          (job) => resolveHubCloud(job.hubcloudUrl, job.referer).then(
            (links) => links.map((l) => {
              const stream = formatStream(l, job, displayTitle, audioInfo, post.title);
              partial.push(stream);
              return stream;
            })
          ).catch(() => [])
        )
      );
      const seenUrl = {};
      const streams = [];
      for (const list of resolvedLists) {
        for (const s of list) {
          if (!s || !s.url || seenUrl[s.url]) continue;
          seenUrl[s.url] = true;
          streams.push(s);
        }
      }
      streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
      return streams;
    } catch (e) {
      return [];
    }
  });
}
function formatStream(link, job, displayTitle, audioInfo, postTitle) {
  const resolvedFn = link.filename || extractUrlFilename(link.url) || "";
  const releaseMeta = [resolvedFn, job.label, postTitle].filter(Boolean).join(" ");
  const fmt = /\.mp4(\?|$)/i.test(link.url) || /\.mp4$/i.test(resolvedFn) ? "mp4" : "mkv";
  const qLabel = job.quality === "2160p" ? "4K" : job.quality;
  const specs = parseMediaSpecs(releaseMeta, { container: fmt.toUpperCase(), quality: qLabel });
  const codecTag = specs.video.find((v) => /^(?:AV1|HEVC|x264|H\.264|VP9)$/i.test(v)) || "";
  const qLine = [qLabel, codecTag, fmt.toUpperCase()].filter(Boolean).join(" \u2022 ");
  return {
    name: `MoviesHunt [${link.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      `\u{1F3AC} ${displayTitle}`,
      `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}${job.size ? ` \u2022 ${job.size}` : ""}`,
      specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
      `\u26A1 Source: MoviesHunt (${link.server})`,
      `\u{1F3A7} Audio: ${audioInfo}`
    ].filter(Boolean).join("\n"),
    url: link.url,
    quality: `${qLine}
${job.size ? `\u{1F4E6} ${job.size} \u2022 ` : ""}\u{1F3A7} ${audioInfo}`,
    size: job.size || void 0,
    filename: resolvedFn || void 0,
    releaseMeta: releaseMeta || void 0,
    headers: {},
    subtitles: [],
    provider: "movieshunt",
    type: fmt
  };
}
var OVERALL_DEADLINE_MS = 22e3;
function qRank(q) {
  const m = String(q || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return 0;
  const k = m[1].toLowerCase() === "4k" ? "2160p" : m[1].toLowerCase();
  return QUALITY_RANK[k] || 0;
}
function byQuality(list) {
  return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality));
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
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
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
module.exports = { name: "movieshunt", getStreams };
