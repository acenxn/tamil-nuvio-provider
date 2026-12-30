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

// src/moviesda/index.js
var { extractUrlFilename, parseMediaSpecs } = require_media_specs();
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
var BASE_URL = "https://moviesda38.com";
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
function getText(url, headers, ms) {
  return __async(this, null, function* () {
    const res = yield fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return { text: yield res.text(), url: res.url || url };
  });
}
var NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function slugify(s) {
  return String(s || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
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
function parseSlugTitle(url) {
  const slug = String(url || "").replace(/^https?:\/\/[^/]+\//i, "").replace(/\/+$/, "");
  const ym = slug.match(/-(\d{4})(?:-|$)/);
  const year = ym ? +ym[1] : null;
  const title = slug.replace(/-tamil-web-series.*$/i, "").replace(/-tamil-movie.*$/i, "").replace(/-web-series.*$/i, "").replace(/-movie.*$/i, "").replace(/-original.*$/i, "").replace(/-\d{4}.*$/, "").replace(/-/g, " ").trim();
  return { title, year };
}
function extractLinks(html, baseUrl) {
  const out = [];
  const seen = {};
  const re = /<a[^>]+href="([^"#]+)"[^>]*>([\s\S]{0,160}?)<\/a>/gi;
  let m;
  while (m = re.exec(html)) {
    const url = resolveUrl(baseUrl, decodeEntities(m[1]).trim());
    if (seen[url]) continue;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!label) continue;
    seen[url] = true;
    out.push({ url, label });
  }
  return out;
}
function extractFolderLinks(html, baseUrl, pageUrl) {
  const out = [];
  const seen = {};
  const add = (url, label) => {
    if (!url || !label || seen[url] || url === pageUrl) return;
    if (/\/(tamil-\d{4}-movies|tamil-movies\/[a-z]|tamil-atoz|tamil-hd|tamil-web-series|moviesda-tamil|privacy|dmca|contact)/i.test(url)) return;
    if (/^(home|a-z|category|telegram|back|next|prev|\d+)$/i.test(label)) return;
    seen[url] = true;
    out.push({ url, label });
  };
  const fRe = /<div[^>]*class="[^"]*\bf\b[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"#]+)"[^>]*>([\s\S]{0,160}?)<\/a>/gi;
  let fm;
  while (fm = fRe.exec(html)) {
    const url = resolveUrl(baseUrl, decodeEntities(fm[1]).trim());
    const label = decodeEntities(fm[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    add(url, label);
  }
  for (const x of extractLinks(html, baseUrl)) {
    if (/moviesda/i.test(x.url) && /(-movie\b|-original\b|-hd\b|1080p|720p|480p|360p)/i.test(x.url)) {
      add(x.url, x.label);
    }
  }
  return out;
}
var LISTING_CACHE_TTL_MS = 20 * 60 * 1e3;
var listingCache = {};
var sitemapCache = null;
function getSitemapCached() {
  return __async(this, null, function* () {
    const now = Date.now();
    if (sitemapCache && now < sitemapCache.exp) return sitemapCache.items;
    try {
      const { text } = yield getText(`${BASE_URL}/sitemap.xml`, { Referer: BASE_URL + "/" });
      const items = [];
      const seen = {};
      const re = /<loc>([^<]+)<\/loc>/gi;
      let m;
      while (m = re.exec(text)) {
        const url = decodeEntities(m[1]).trim();
        if (seen[url] || !/-tamil-movie\/?$/i.test(url)) continue;
        seen[url] = true;
        const parsed = parseSlugTitle(url);
        if (parsed.title && parsed.title.length >= 2) {
          items.push({ url, title: parsed.title, year: parsed.year });
        }
      }
      if (items.length) sitemapCache = { items, exp: now + LISTING_CACHE_TTL_MS };
      return items;
    } catch (e) {
      return [];
    }
  });
}
function fetchListingCached(url) {
  return __async(this, null, function* () {
    const now = Date.now();
    const hit = listingCache[url];
    if (hit && now < hit.exp) return hit.items;
    try {
      const { text, url: finalUrl } = yield getText(url, { Referer: BASE_URL + "/" });
      const items = extractLinks(text, finalUrl).filter((x) => /-movie\/$/i.test(x.url)).map((x) => ({ url: x.url, title: x.label, year: yearOf(x.label) || yearOf(x.url) }));
      if (items.length) listingCache[url] = { items, exp: now + LISTING_CACHE_TTL_MS };
      return items;
    } catch (e) {
      return [];
    }
  });
}
function searchPrebuiltIndex(info) {
  const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.moviesda;
  if (!Array.isArray(idx) || !idx.length) return null;
  let best = null, bestScore = 0;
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
      if (score > bestScore) {
        bestScore = score;
        best = { url: rUrl, title: rTitle, year: rYear };
      }
    }
  }
  return best && bestScore >= 0.85 ? best : null;
}
function findMoviePage(info) {
  return __async(this, null, function* () {
    const indexed = searchPrebuiltIndex(info);
    if (indexed) {
      try {
        const page2 = yield getText(indexed.url, { Referer: BASE_URL + "/" });
        if (/-movie\/?$/i.test(page2.url)) {
          const titleM = page2.text.match(/<title>([^<]+)<\/title>/i);
          const title = titleM ? decodeEntities(titleM[1]).replace(/\s*Tamil Movie Download.*$/i, "").trim() : indexed.title;
          return { url: page2.url, title, html: page2.text };
        }
      } catch (e) {
      }
    }
    const candidates = [];
    const seenCand = {};
    const addCand = (s) => {
      if (!s || !info.year) return;
      const u = `${BASE_URL}/${s}-${info.year}-tamil-movie/`;
      if (!seenCand[u]) {
        seenCand[u] = true;
        candidates.push(u);
      }
    };
    for (const t of info.titles) {
      addCand(slugify(t));
      addCand(slugify(cleanTitle(t)));
      const head = t.split(/[:\-–(]/)[0];
      addCand(slugify(head));
      addCand(slugify(cleanTitle(head)));
    }
    for (const u of candidates) {
      try {
        const page2 = yield getText(u, { Referer: BASE_URL + "/" });
        if (!/-movie\/?$/i.test(page2.url)) continue;
        const folders = extractFolderLinks(page2.text, page2.url, page2.url);
        if (folders.length || /\/download\//i.test(page2.text)) {
          const titleM = page2.text.match(/<title>([^<]+)<\/title>/i);
          const title = titleM ? decodeEntities(titleM[1]).replace(/\s*Tamil Movie Download.*$/i, "").trim() : info.titles[0];
          return { url: page2.url, title, html: page2.text };
        }
      } catch (e) {
      }
    }
    const urls = [];
    if (info.year && info.year >= 2012) {
      urls.push(`${BASE_URL}/tamil-${info.year}-movies/`);
      urls.push(`${BASE_URL}/tamil-${info.year}-movies/?page=2`);
    }
    const firstChar = (cleanTitle(info.titles[0]) || "").charAt(0);
    if (/^[a-z]$/.test(firstChar)) {
      urls.push(`${BASE_URL}/tamil-movies/${firstChar}/`);
    }
    const [sitemapItems, ...listPages] = yield Promise.all([
      getSitemapCached(),
      ...urls.map(fetchListingCached)
    ]);
    let best = null, bestScore = 0;
    for (const items of [sitemapItems, ...listPages]) {
      for (const r of items) {
        const cleaned = r.title.replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").trim();
        for (const t of info.titles) {
          let score = titleSimilarity(t, cleaned);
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
    }
    if (!best || bestScore < 0.7) return null;
    const page = yield getText(best.url, { Referer: BASE_URL + "/" });
    return { url: page.url, title: best.title, html: page.text };
  });
}
var QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, HD: 3 };
function extractQuality(s) {
  const m = String(s || "").match(/\b(2160p|1440p|1080p|720p|480p|360p)\b/i);
  return m ? m[1].toLowerCase() : "HD";
}
function extractSize(s) {
  const m = String(s || "").match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1].replace(/\s+/g, " ").toUpperCase() : "";
}
function pickBestEdition(folders) {
  if (!folders.length) return null;
  const rankEdition = (x) => {
    const s = (x.label + " " + x.url).toLowerCase();
    if (/original|web-?dl|hdrip/.test(s)) return 3;
    if (/hd/.test(s) && !/predvd|cam/.test(s)) return 2;
    if (/predvd/.test(s)) return 1;
    return 0;
  };
  return folders.slice().sort((a, b) => rankEdition(b) - rankEdition(a))[0];
}
function isPlayableMediaUrl(url, contentType) {
  const u = String(url || "");
  if (!/^https?:\/\//i.test(u)) return false;
  const hostM = u.match(/^https?:\/\/([^/?#:]+)/i);
  const host = hostM ? hostM[1].toLowerCase() : "";
  const pathQ = u.replace(/^https?:\/\/[^/?#]+/i, "").toLowerCase();
  const ct = String(contentType || "").toLowerCase();
  if (host === "fastly.com" || host === "www.fastly.com") return false;
  if (ct.includes("text/html") || ct.includes("application/json") || ct.includes("text/plain")) return false;
  if (ct.includes("video/") || ct.includes("audio/") || ct.includes("application/octet-stream") || ct.includes("binary/octet-stream") || ct.includes("application/vnd.apple.mpegurl")) {
    return true;
  }
  if (/\.(mp4|m3u8|mkv|webm|mov|avi|ts)(\?|$)/i.test(pathQ)) return true;
  if (/\b(southbytes|mvbytes|fastbytes|kollybytes|fileraja|skyvault|kollydown|downloadpage|moviespage|onestream|streamcdn)\b/i.test(host) && /\/files?\//i.test(pathQ)) {
    return true;
  }
  return false;
}
function resolveFinalMediaUrl(url, referer) {
  return __async(this, null, function* () {
    try {
      const r = yield fetchT(url, {
        headers: Object.assign({}, HEADERS, { Referer: referer, Range: "bytes=0-0" }),
        redirect: "follow"
      }, 8e3);
      const finalUrl = r.url || url;
      const ct = r.headers.get("content-type") || "";
      if ((r.status === 200 || r.status === 206) && isPlayableMediaUrl(finalUrl, ct)) {
        return finalUrl;
      }
      return null;
    } catch (e) {
      return null;
    }
  });
}
function resolveOnestream(fileId, referer) {
  return __async(this, null, function* () {
    try {
      const osUrl = `https://play.onestream.today/stream/page/${fileId}`;
      const p = yield getText(osUrl, { Referer: referer }, 8e3);
      const candidates = [];
      const seen = {};
      const addSrc = (raw) => {
        const abs = resolveUrl(p.url, decodeEntities(raw).trim());
        if (abs && !seen[abs]) {
          seen[abs] = true;
          candidates.push(abs);
        }
      };
      let m;
      const srcRe = /<source[^>]+src=["']([^"']+)["']/gi;
      while (m = srcRe.exec(p.text)) addSrc(m[1]);
      const vidRe = /<video[^>]+src=["']([^"']+)["']/gi;
      while (m = vidRe.exec(p.text)) addSrc(m[1]);
      for (const raw of candidates) {
        const verified = yield resolveFinalMediaUrl(raw, p.url);
        if (verified) return verified;
      }
      return null;
    } catch (e) {
      return null;
    }
  });
}
function resolveDownloadPage(dlUrl, referer, qualityHint, labelHint) {
  return __async(this, null, function* () {
    const dlPage = yield getText(dlUrl, { Referer: referer }, 8e3);
    const fileLinks = extractLinks(dlPage.text, dlPage.url).filter((x) => /(?:download|open)\/file\/\d+/i.test(x.url));
    const idM = fileLinks.length ? fileLinks[0].url.match(/\/file\/(\d+)/i) : dlPage.text.match(/\/uploads\/shots\/(\d+)-/i);
    if (!fileLinks.length && !idM) return null;
    const fileLinkUrl = fileLinks.length ? fileLinks[0].url : dlPage.url;
    const pageSizeM = dlPage.text.match(/File\s*Size\s*:<\/strong>\s*([^<]+)/i);
    let size = extractSize(labelHint) || (pageSizeM ? extractSize(pageSizeM[1]) : "");
    const pageNameM = dlPage.text.match(/File\s*Name\s*:<\/strong>\s*([^<]+)/i);
    const pageFileName = pageNameM ? decodeEntities(pageNameM[1]).replace(/\s+/g, " ").trim() : "";
    const quality = extractQuality(qualityHint + " " + labelHint + " " + pageFileName);
    if (idM) {
      const osFinal = yield resolveOnestream(idM[1], fileLinkUrl);
      if (osFinal) {
        return { url: osFinal, quality, size, label: labelHint, qualityHint, pageFileName };
      }
    }
    let serverHtml = "";
    let serverUrl = "";
    if (idM) {
      const pageHosts = [
        `https://download.kollydown.xyz/download/page/${idM[1]}`,
        `https://movies.downloadpage.xyz/download/page/${idM[1]}`
      ];
      for (const pageUrl of pageHosts) {
        try {
          const p = yield getText(pageUrl, { Referer: fileLinkUrl }, 8e3);
          if (/(?:download|open)\.php/i.test(p.text)) {
            serverHtml = p.text;
            serverUrl = p.url;
            break;
          }
        } catch (e) {
        }
      }
    }
    if (!serverHtml && fileLinks.length) {
      const mid = yield getText(fileLinks[0].url, { Referer: dlPage.url }, 8e3);
      const next = extractLinks(mid.text, mid.url).find((x) => /download\/page\/\d+/i.test(x.url));
      if (!next) return null;
      const p = yield getText(next.url, { Referer: mid.url }, 8e3);
      serverHtml = p.text;
      serverUrl = p.url;
    }
    if (!size && serverHtml) {
      const srvSizeM = serverHtml.match(/File\s*Size\s*:<\/strong>\s*([^<]+)/i);
      if (srvSizeM) size = extractSize(srvSizeM[1]);
    }
    const mirrorLinks = extractLinks(serverHtml, serverUrl).filter(
      (x) => /(?:download|open)\.php\?(?:[^"']*&)?(?:dl|stream)=/i.test(x.url) || /(?:southbytes|mvbytes|fastbytes|kollybytes|fileraja|skyvault)\.[a-z]+\/(?:open|download)\.php/i.test(x.url)
    );
    if (!mirrorLinks.length) return null;
    for (const link of mirrorLinks.slice(0, 4)) {
      const finalUrl = yield resolveFinalMediaUrl(link.url, serverUrl);
      if (finalUrl) {
        return {
          url: finalUrl,
          quality,
          size,
          label: labelHint,
          qualityHint,
          pageFileName
        };
      }
    }
    return null;
  });
}
function resolveQualityPage(qItem, referer) {
  return __async(this, null, function* () {
    const qPage = yield getText(qItem.url, { Referer: referer });
    const allDlLinks = extractLinks(qPage.text, qPage.url).filter((x) => /\/download\//i.test(x.url));
    const dlLinks = allDlLinks.filter((x) => !/\bsample\b/i.test(x.label + " " + x.url));
    const chosen = dlLinks[0] || allDlLinks[0];
    if (!chosen) return null;
    return resolveDownloadPage(chosen.url, qPage.url, qItem.label + " " + qItem.url, chosen.label);
  });
}
function getStreamsInner(tmdbId, mediaType, season, episode, emit) {
  return __async(this, null, function* () {
    emit = typeof emit === "function" ? emit : function() {
    };
    try {
      if (mediaType !== "movie") return [];
      const d = yield tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const info = {
        titles: [d.title, d.original_title].filter(Boolean),
        year: parseInt((d.release_date || "").slice(0, 4)) || null
      };
      if (!info.titles.length) return [];
      const movie = yield findMoviePage(info);
      if (!movie) return [];
      const folders = extractFolderLinks(movie.html, movie.url, movie.url);
      let qLinks = folders.filter((x) => /(?:1080p|720p|480p|360p)/i.test(x.label + " " + x.url));
      let qReferer = movie.url;
      if (!qLinks.length && folders.length) {
        const edition = pickBestEdition(folders);
        if (edition) {
          const edPage = yield getText(edition.url, { Referer: movie.url });
          qReferer = edPage.url;
          qLinks = extractFolderLinks(edPage.text, edPage.url, edPage.url);
          if (!qLinks.length) {
            const directDls = extractLinks(edPage.text, edPage.url).filter((x) => /\/download\//i.test(x.url));
            if (directDls.length) {
              const s = yield resolveDownloadPage(directDls[0].url, edPage.url, edition.label, directDls[0].label).catch(() => null);
              if (s) {
                const stream = formatStream(s, movie.title);
                emit(stream);
                return [stream];
              }
            }
          }
        }
      }
      if (!qLinks.length) return [];
      qLinks.sort((a, b) => (QUALITY_RANK[extractQuality(b.label + " " + b.url)] || 0) - (QUALITY_RANK[extractQuality(a.label + " " + a.url)] || 0));
      const topQ = qLinks.slice(0, 3);
      const results = yield Promise.all(
        topQ.map(
          (qItem) => resolveQualityPage(qItem, qReferer).catch(() => null).then((s) => {
            if (s) emit(formatStream(s, movie.title));
            return s;
          })
        )
      );
      const seen = {};
      const streams = [];
      for (const s of results) {
        if (!s || !s.url || seen[s.url]) continue;
        seen[s.url] = true;
        streams.push(formatStream(s, movie.title));
      }
      streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
      return streams;
    } catch (e) {
      return [];
    }
  });
}
function formatStream(s, movieTitle) {
  const urlFn = extractUrlFilename(s.url);
  const cleanPageFn = s.pageFileName ? s.pageFileName.replace(/^Moviesda\.[A-Za-z]+\s*-\s*/i, "").trim() : "";
  const filename = urlFn || (cleanPageFn ? /\.mp4$/i.test(cleanPageFn) ? cleanPageFn : cleanPageFn + ".mp4" : "");
  const releaseMeta = [urlFn, cleanPageFn, s.label, s.qualityHint].filter(Boolean).join(" ");
  const specs = parseMediaSpecs(releaseMeta, { container: "MP4", quality: s.quality });
  return {
    name: `Moviesda [R2] (${s.quality})`,
    title: movieTitle,
    description: [
      `\u{1F3AC} ${movieTitle}`,
      `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}${s.size ? ` \u2022 ${s.size}` : ""}`,
      specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
      "\u26A1 Source: Moviesda \u2022 Cloudflare R2",
      "\u{1F3A7} Audio: Tamil"
    ].filter(Boolean).join("\n"),
    url: s.url,
    quality: `${s.quality} \u2022 MP4 \u2022 R2
${s.size ? `\u{1F4E6} ${s.size} \u2022 ` : ""}\u{1F3A7} Tamil`,
    size: s.size || void 0,
    filename: filename || void 0,
    releaseMeta: releaseMeta || void 0,
    headers: {},
    subtitles: [],
    provider: "moviesda",
    type: "mp4"
  };
}
var OVERALL_DEADLINE_MS = 25e3;
function qRank(q) {
  return QUALITY_RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0;
}
function byQuality(list) {
  return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality));
}
function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  const seenPartial = {};
  const emit = (streamObj) => {
    if (!streamObj || !streamObj.url || seenPartial[streamObj.url]) return;
    seenPartial[streamObj.url] = true;
    partial.push(streamObj);
    if (typeof onStream === "function") {
      try {
        onStream(streamObj);
      } catch (e) {
      }
    }
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, emit).then(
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
module.exports = { name: "moviesda", getStreams };
