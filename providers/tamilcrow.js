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

// src/tamilcrow/index.js
var { extractHlsMasterSpecs, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://www.tamilcrow1.com";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 5e3);
    fetch(url, options).then((r) => {
      clearTimeout(timer);
      resolve(r);
    }, (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
function originOf(u) {
  const m = String(u).match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}
function resolveUrl(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return "https:" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return base.split("?")[0].replace(/[^/]*$/, "") + rel;
}
function decodeEntities(s) {
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;/g, "-").replace(/&#8217;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function tmdbFetch(pathAndQuery) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetchT(base + pathAndQuery, { headers: HEADERS });
        if (res.ok) return yield res.json();
      } catch (e) {
      }
    }
    return null;
  });
}
function getText(url, headers) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return { text: yield res.text(), url: res.url || url };
  });
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return (s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
var NOISE = /\b(watch|hd|hq|cam|camrip|hdrip|predvd|dvdrip|webrip|web|dl|4k|1080p|720p|480p|tamil|dubbed|full|movie|online|uncut)\b/gi;
function siteTitle(s) {
  return (s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(NOISE, " ");
}
function titleSimilarity(a, b) {
  const ca = cleanTitle(a), cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.8;
  const wa = new Set(ca.split(" ")), wb = new Set(cb.split(" "));
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return n * 2 / (wa.size + wb.size);
}
function yearOf(s) {
  const m = String(s).match(/\b(19|20)\d{2}\b/);
  return m ? +m[0] : null;
}
function searchSite(query) {
  return __async(this, null, function* () {
    let html;
    try {
      html = (yield getText(`${BASE_URL}/?s=${encodeURIComponent(query)}`, { Referer: BASE_URL + "/" })).text;
    } catch (e) {
      return [];
    }
    const out = [];
    const seen = {};
    const re = /class="post-listing-title"\s+href="(https?:\/\/(?:www\.)?[0-9]*tamilcrow[0-9]*\.[a-z]+\/[^"]+)"\s+title="([^"]+)"/gi;
    let m;
    while (m = re.exec(html)) {
      if (seen[m[1]]) continue;
      seen[m[1]] = true;
      const title = decodeEntities(m[2]);
      if (/episode|season|day \d+|live stream|vijay tv|serial|web series/i.test(title)) continue;
      out.push({ url: m[1], title, year: yearOf(title) });
    }
    return out;
  });
}
function getEmbeds(pageUrl) {
  return __async(this, null, function* () {
    const { text } = yield getText(pageUrl, { Referer: BASE_URL + "/" });
    const out = [];
    const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
    let m;
    while (m = re.exec(text)) {
      const src = resolveUrl(BASE_URL + "/", decodeEntities(m[1]));
      if (/youtube\.com|facebook\.com|googletagmanager|disqus/i.test(src)) continue;
      if (out.indexOf(src) < 0) out.push(src);
    }
    return out;
  });
}
var OK_QUALITY = { full: "1080p", hd: "720p", sd: "480p", low: "360p", lowest: "240p", mobile: "144p", quad: "1440p", ultra: "2160p" };
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, "144p": 0, Auto: -1 };
function extractOkRu(embedUrl) {
  return __async(this, null, function* () {
    const { text } = yield getText(embedUrl, { Referer: BASE_URL + "/" });
    const m = text.match(/data-options="([^"]+)"/);
    if (!m) return [];
    const opts = JSON.parse(decodeEntities(m[1]));
    let md = opts && opts.flashvars && opts.flashvars.metadata;
    if (typeof md === "string") md = JSON.parse(md);
    if (!md || !md.videos) return [];
    const headers = { "User-Agent": UA, Referer: "https://ok.ru/" };
    const all = md.videos.filter((v) => v && v.url && OK_QUALITY[v.name] && !v.disallowed).map((v) => ({ url: v.url, quality: OK_QUALITY[v.name], headers, host: "OK.ru", kind: "mp4" }));
    const good = all.filter((v) => QUALITY_RANK[v.quality] >= QUALITY_RANK["480p"]);
    const list = good.length ? good : all.slice(-1);
    list.sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]);
    return list;
  });
}
function unpack(code) {
  const m = code.match(/}\((['"])([\s\S]*?)\1,\s*(\d+),\s*(\d+),\s*(['"])([\s\S]*?)\5\.split\((['"])\|\7\)/);
  if (!m) return null;
  const p = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const radix = parseInt(m[3]);
  let count = parseInt(m[4]);
  const k = m[6].split("|");
  const enc = (n) => (n < radix ? "" : enc(Math.floor(n / radix))) + ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
  const d = {};
  while (count--) d[enc(count)] = k[count] || enc(count);
  return p.replace(/\b\w+\b/g, (w) => d[w]);
}
function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1e3) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  if (w > 0 || h > 0) return "360p";
  return "Auto";
}
function verifyHlsSegment(variantUrl, headers) {
  return __async(this, null, function* () {
    try {
      const res = yield fetchT(variantUrl, { headers }, 6e3);
      if (!res.ok) return false;
      const text = yield res.text();
      if (!/#EXTM3U/i.test(text)) return false;
      const lines = text.split(/\r?\n/);
      let segRef = "";
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i].trim();
        if (l && !l.startsWith("#")) {
          segRef = l;
          break;
        }
      }
      if (!segRef) return false;
      const segUrl = resolveUrl(res.url || variantUrl, segRef);
      if (/tiktokcdn\.com/i.test(segUrl)) return false;
      const segRes = yield fetchT(segUrl, {
        headers: Object.assign({}, headers, { Range: "bytes=0-8191" })
      }, 6e3);
      if (segRes.status !== 200 && segRes.status !== 206) return false;
      const ct = String(segRes.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html") || ct.includes("application/json")) return false;
      const ab = yield segRes.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (bytes.length < 377) return false;
      const limit = Math.min(bytes.length - 189, 4096);
      for (let p = 0; p <= limit; p++) {
        if (bytes[p] === 71 && bytes[p + 188] === 71) return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  });
}
function expandMaster(master, referer, host) {
  return __async(this, null, function* () {
    const headers = { Referer: referer, Origin: referer.replace(/\/$/, ""), "User-Agent": UA };
    const res = yield fetchT(master, { headers });
    if (!res.ok) return [];
    const body = yield res.text();
    if (!/#EXTM3U/.test(body)) return [];
    const hlsSpecs = extractHlsMasterSpecs(body);
    const byQ = {};
    const lines = body.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!/^#EXT-X-STREAM-INF/i.test(lines[i])) continue;
      const r = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i);
      const bw = lines[i].match(/[^-]BANDWIDTH=(\d+)/i);
      let uri = "";
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j] && !lines[j].startsWith("#")) {
          uri = lines[j].trim();
          break;
        }
      }
      if (!uri) continue;
      const v = { url: resolveUrl(res.url || master, uri), quality: r ? qualityLabel(+r[1], +r[2]) : "Auto", bw: bw ? +bw[1] : 0 };
      if (!byQ[v.quality] || v.bw > byQ[v.quality].bw) byQ[v.quality] = v;
    }
    const uniq = Object.keys(byQ).map((q) => byQ[q]);
    uniq.sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]);
    const probeUrl = uniq.length ? uniq[0].url : master;
    if (!(yield verifyHlsSegment(probeUrl, headers))) return [];
    if (uniq.length <= 1) return [{ url: master, quality: uniq.length ? uniq[0].quality : "Auto", headers, host, kind: "hls", hlsSpecs }];
    return uniq.map((v) => ({ url: v.url, quality: v.quality, headers, host, kind: "hls", hlsSpecs }));
  });
}
function extractVidHide(embedUrl) {
  return __async(this, null, function* () {
    const { text, url } = yield getText(embedUrl, { Referer: BASE_URL + "/" });
    const origin = originOf(url);
    const packed = text.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    const src = packed ? unpack(packed[0]) || "" : text;
    const links = {};
    const lre = /"(hls\d)"\s*:\s*"([^"]+)"/g;
    let m;
    while (m = lre.exec(src)) links[m[1]] = m[2];
    const masters = [];
    for (const k of ["hls2", "hls3", "hls4"]) if (links[k] && /\.m3u8/.test(links[k])) masters.push(resolveUrl(url, links[k]));
    const f = src.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
    if (f) masters.push(resolveUrl(url, f[1]));
    for (const master of masters) {
      try {
        const out = yield expandMaster(master, origin + "/", "VidHide");
        if (out.length) return out;
      } catch (e) {
      }
    }
    return [];
  });
}
function decodeVoe(blob) {
  let s = blob.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= "Z" ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
  });
  ["@$", "^^", "~@", "%?", "*~", "!!", "#&"].forEach((p) => {
    s = s.split(p).join("");
  });
  s = atob(s);
  let shifted = "";
  for (let i = 0; i < s.length; i++) shifted += String.fromCharCode(s.charCodeAt(i) - 3);
  s = atob(shifted.split("").reverse().join(""));
  try {
    s = decodeURIComponent(escape(s));
  } catch (e) {
  }
  return JSON.parse(s);
}
function extractVoe(embedUrl) {
  return __async(this, null, function* () {
    let { text, url } = yield getText(embedUrl, { Referer: BASE_URL + "/" });
    const red = text.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/);
    if (red && !/<script type="application\/json">/.test(text)) {
      ({ text, url } = yield getText(red[1], { Referer: BASE_URL + "/" }));
    }
    const m = text.match(/<script type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return [];
    const arr = JSON.parse(m[1]);
    const cfg = decodeVoe(Array.isArray(arr) ? arr[0] : arr);
    if (!cfg || !cfg.source) return [];
    return expandMaster(cfg.source, originOf(url) + "/", "VOE");
  });
}
function resolveEmbed(src) {
  return __async(this, null, function* () {
    if (/ok\.ru\/video(embed)?\//i.test(src)) return extractOkRu(src);
    if (/voe\.sx/i.test(src)) return extractVoe(src);
    if (/youtube/i.test(src)) return [];
    if (/\/(embed|e|v)\/[A-Za-z0-9]+/.test(src)) return extractVidHide(src);
    return [];
  });
}
function findPost(info) {
  return __async(this, null, function* () {
    const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.tamilcrow;
    if (Array.isArray(idx) && idx.length) {
      let bestIdx = null, bestIdxScore = 0;
      for (let i = 0; i < idx.length; i++) {
        const row = idx[i];
        const rTitle = row[0], rUrl = row[1], rYear = row[2];
        for (const t of info.titles) {
          let score = titleSimilarity(t, rTitle);
          if (info.year && rYear) {
            const diff = Math.abs(rYear - info.year);
            if (diff === 0) score += 0.1;
            else if (diff > 1) score -= 0.3;
          }
          if (score > bestIdxScore) {
            bestIdxScore = score;
            bestIdx = { url: rUrl, title: rTitle, year: rYear };
          }
        }
      }
      if (bestIdx && bestIdxScore >= 0.85) return bestIdx;
    }
    const titles = info.titles.filter((t) => /[a-z]{3}/.test(cleanTitle(t)));
    const queries = [];
    for (const t of titles) {
      const head = t.split(/[:\-–(]/)[0].trim();
      const first = cleanTitle(t).split(" ")[0];
      for (const q of [t, head, first]) {
        if (q && q.length >= 3 && !queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) queries.push({ q, t });
      }
    }
    const done = yield Promise.all(
      queries.map(({ q, t }) => searchSite(q).then((results) => ({ t, results })).catch(() => ({ t, results: [] })))
    );
    let best = null, bestScore = 0;
    for (const { t, results } of done) {
      for (const r of results) {
        let score = titleSimilarity(t, siteTitle(r.title));
        if (info.year && r.year) {
          const diff = Math.abs(r.year - info.year);
          if (diff === 0) score += 0.1;
          else if (diff > 1) score -= 0.3;
        }
        if (score > bestScore) {
          bestScore = score;
          best = r;
        }
      }
    }
    return best && bestScore >= 0.7 ? best : null;
  });
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    partial = partial || [];
    try {
      if (mediaType !== "movie") return [];
      const d = yield tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const info = {
        titles: [d.title, d.original_title].filter(Boolean),
        year: parseInt((d.release_date || "").slice(0, 4)) || null
      };
      if (!info.titles.length) return [];
      const post = yield findPost(info);
      if (!post) return [];
      const embeds = yield getEmbeds(post.url);
      const fmt = (s) => {
        const fmtLabel = s.kind === "mp4" ? "MP4" : "HLS";
        const releaseMeta = [s.hlsSpecs, post.title].filter(Boolean).join(" ");
        const specs = parseMediaSpecs(releaseMeta, { container: fmtLabel, quality: s.quality });
        return {
          name: `TamilCrow ${s.host} ${s.quality}`,
          title: post.title,
          description: [
            `\u{1F3AC} ${post.title}`,
            `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
            specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
            `\u26A1 Source: TamilCrow \u2022 ${s.host}`,
            "\u{1F3A7} Audio: Tamil"
          ].filter(Boolean).join("\n"),
          url: s.url,
          quality: `${s.quality} \u2022 ${fmtLabel} \u2022 ${s.host}
\u{1F3A7} Tamil`,
          releaseMeta: releaseMeta || void 0,
          headers: s.headers,
          subtitles: [],
          provider: "tamilcrow",
          type: s.kind
        };
      };
      const groups = yield Promise.all(embeds.map((src) => resolveEmbed(src).catch(() => []).then((g) => {
        (g || []).forEach((s) => partial.push(fmt(s)));
        return g || [];
      })));
      const streams = [].concat.apply([], groups).map(fmt);
      streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
      return streams;
    } catch (e) {
      return [];
    }
  });
}
var OVERALL_DEADLINE_MS = 25e3;
var RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
function qRank(q) {
  return RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0;
}
function byQuality(list) {
  return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality));
}
function getStreams(tmdbId, mediaType, season, episode) {
  const partial = [];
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
module.exports = { name: "tamilcrow", getStreams };
