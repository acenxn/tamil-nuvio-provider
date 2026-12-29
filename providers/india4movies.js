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

// src/india4movies/index.js
var { extractUrlFilename, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://go.india4movies.cloud";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 6e3);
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
function originOf(u) {
  const m = String(u).match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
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
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
var NOISE = /\b(hd|hq|cam|camrip|hdtc|hdrip|dvdscr|dvdrip|predvd|webrip|web|dl|tc|ts|4k|2160p|1080p|720p|480p|360p|tamil|telugu|malayalam|hindi|kannada|english|multi|audio|dual|dubbed|full|movie|movies|download|watch|online|org|original|esub|esubs|hc|rip|brrip|bluray|uncut|hevc|x264|x265|dd5|dd2|dd|1|0)\b/gi;
function siteTitle(s) {
  return String(s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(/\|/g, " ").replace(NOISE, " ");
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
function extractAudioLabel(title) {
  const m = String(title || "").match(/\[([^\]]+)\]/);
  if (m) return m[1].replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  const langs = [];
  if (/\btamil\b/i.test(title)) langs.push("Tamil");
  if (/\bhindi\b/i.test(title)) langs.push("Hindi");
  if (/\btelugu\b/i.test(title)) langs.push("Telugu");
  if (/\bmalayalam\b/i.test(title)) langs.push("Malayalam");
  if (/\bmulti\s*audio\b/i.test(title)) langs.push("Multi Audio");
  return langs.length ? langs.join(" + ") : "Multi Audio";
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
    const re = /<h2[^>]*class="[^"]*title[^"]*"[^>]*>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while (m = re.exec(html)) {
      const url = m[1];
      if (seen[url] || /\/(category|tag|page)\//i.test(url)) continue;
      seen[url] = true;
      const title = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (!title) continue;
      out.push({ url, title, year: yearOf(title) });
    }
    return out;
  });
}
var QUALITY_RANK = { "2160p": 7, "4K": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, HD: 3 };
function extractQuality(label) {
  const m = String(label || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return "HD";
  const q = m[1].toUpperCase();
  return q === "4K" ? "2160p" : q.replace("P", "p");
}
function extractSize(label) {
  const m = String(label || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}
function extractDownloadLinks(html) {
  const out = [];
  const seen = {};
  const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let m;
  while (m = re.exec(html)) {
    const url = decodeEntities(m[1]).trim();
    if (seen[url]) continue;
    const isMultiCloud = /multicloudlinks\.com\/view\//i.test(url);
    const isFull4Drive = /full4drive\.online\/file\//i.test(url);
    if (!isMultiCloud && !isFull4Drive) continue;
    seen[url] = true;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    out.push({
      url,
      kind: isMultiCloud ? "multicloud" : "full4drive",
      quality: extractQuality(label),
      size: extractSize(label),
      label
    });
  }
  out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
  const picked = [];
  const qCount = {};
  for (const item of out) {
    const k = item.quality;
    qCount[k] = (qCount[k] || 0) + 1;
    if (qCount[k] > 2) continue;
    picked.push(item);
    if (picked.length >= 4) break;
  }
  return picked;
}
function resolveMultiCloud(item) {
  return __async(this, null, function* () {
    const { text, url } = yield getText(item.url, { Referer: BASE_URL + "/" });
    const origin = originOf(url);
    const drM = text.match(/https:\/\/dr\d*\.multi2download\.store\/d\/[^"'\s<>]+/i);
    if (!drM) return [];
    const drUrl = decodeEntities(drM[0]);
    const res = yield fetchT(drUrl, {
      headers: Object.assign({}, HEADERS, { Referer: origin + "/" }),
      redirect: "manual"
    });
    const loc = res.headers.get("location");
    if (!loc || !/^https?:\/\//i.test(loc)) return [];
    return [{
      url: loc,
      quality: item.quality,
      size: item.size,
      host: "Cloudflare R2",
      kind: "mkv",
      label: item.label
    }];
  });
}
function resolveFull4Drive(item) {
  return __async(this, null, function* () {
    const { text } = yield getText(item.url, { Referer: BASE_URL + "/" });
    const hcM = text.match(/https?:\/\/[^"'\s<>]*hubcloud\.[a-z]+\/drive\/[^"'\s<>]+/i);
    if (!hcM) return [];
    const hcRes = yield getText(decodeEntities(hcM[0]), { Referer: originOf(item.url) + "/" });
    const titleM = hcRes.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const headerM = hcRes.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const filename = decodeEntities((headerM && headerM[1] || titleM && titleM[1] || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const nextM = hcRes.text.match(/href="(https?:\/\/[^"]*hubcloud\.php[^"]*)"/i) || hcRes.text.match(/var\s+url\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (!nextM) return [];
    const step2 = yield getText(decodeEntities(nextM[1]), { Referer: originOf(hcRes.url) + "/" });
    const candidates = [];
    const aRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,80}?)<\/a>/gi;
    let am;
    while (am = aRe.exec(step2.text)) {
      const u = decodeEntities(am[1]).trim();
      const lbl = decodeEntities(am[2].replace(/<[^>]+>/g, "")).trim();
      if (/r2\.cloudflarestorage|fsl\.|hubcdn|workers\.dev/i.test(u)) {
        candidates.push({ url: u, host: "HubCloud" });
      } else if (/pixeldrain\.[a-z]+\/u\/([A-Za-z0-9]+)/i.test(u)) {
        const id = u.match(/\/u\/([A-Za-z0-9]+)/i)[1];
        candidates.push({ url: `${originOf(u)}/api/file/${id}?download`, host: "PixelDrain" });
      } else if (/download/i.test(lbl) && /\.(mkv|mp4)(?:$|\?)/i.test(u)) {
        candidates.push({ url: u, host: "HubCloud" });
      }
    }
    for (const c of candidates) {
      try {
        const check = yield fetchT(c.url, { headers: { "User-Agent": UA, Range: "bytes=0-1" } }, 4e3);
        if (check.ok || check.status === 206) {
          return [{ url: c.url, quality: item.quality, size: item.size, host: c.host, kind: "mkv", filename, label: item.label }];
        }
      } catch (e) {
      }
    }
    return [];
  });
}
function findPost(info) {
  return __async(this, null, function* () {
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
        if (/\b(tamil|multi\s*audio)\b/i.test(r.title)) score += 0.05;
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
      const { text: pageHtml } = yield getText(post.url, { Referer: BASE_URL + "/" });
      const links = extractDownloadLinks(pageHtml);
      if (!links.length) return [];
      const audio = extractAudioLabel(post.title);
      const fmt = (s) => {
        const resolvedFn = s.filename || extractUrlFilename(s.url) || "";
        const releaseMeta = [resolvedFn, s.label, post.title].filter(Boolean).join(" ");
        const container = (s.kind || "mkv").toUpperCase();
        const specs = parseMediaSpecs(releaseMeta, { container, quality: s.quality });
        return {
          name: `India4Movies [${s.host}] (${s.quality})`,
          title: post.title,
          description: [
            `\u{1F3AC} ${post.title}`,
            `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}${s.size ? ` \u2022 ${s.size}` : ""}`,
            specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
            `\u26A1 Source: India4Movies \u2022 ${s.host}`,
            `\u{1F3A7} Audio: ${audio}`
          ].filter(Boolean).join("\n"),
          url: s.url,
          quality: `${s.quality} \u2022 ${container} \u2022 ${s.host}
${s.size ? `\u{1F4E6} ${s.size} \u2022 ` : ""}\u{1F3A7} ${audio}`,
          size: s.size || void 0,
          filename: resolvedFn || void 0,
          releaseMeta: releaseMeta || void 0,
          headers: {},
          subtitles: [],
          provider: "india4movies",
          type: s.kind || "mkv"
        };
      };
      const groups = yield Promise.all(
        links.map(
          (item) => (item.kind === "multicloud" ? resolveMultiCloud(item) : resolveFull4Drive(item)).catch(() => []).then((g) => {
            (g || []).forEach((s) => partial.push(fmt(s)));
            return g || [];
          })
        )
      );
      const seen = {};
      const streams = [];
      for (const s of [].concat.apply([], groups).map(fmt)) {
        if (!s.url || seen[s.url]) continue;
        seen[s.url] = true;
        streams.push(s);
      }
      streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
      return streams;
    } catch (e) {
      return [];
    }
  });
}
var OVERALL_DEADLINE_MS = 25e3;
function qRank(q) {
  return QUALITY_RANK[(String(q || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0;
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
module.exports = { name: "india4movies", getStreams };
