var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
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

// src/tamilgun/index.js
var { extractHlsMasterSpecs, parseMediaSpecs } = require_media_specs();
var cheerio = require("cheerio-without-node-native");
var CryptoJS = require("crypto-js");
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
function originOf(u) {
  const m = String(u).match(/^(https?:[/][/][^/?#]+)/i);
  return m ? m[1] : "";
}
var TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
function tmdbFetch(pathAndQuery, options) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetchT(base + pathAndQuery, options);
        if (res.ok) return res;
      } catch (e) {
      }
    }
    return { ok: false, status: 0, json: () => Promise.resolve(null), text: () => Promise.resolve("") };
  });
}
var BASE_URL = "https://tamilgun.now";
var PLAYER_ORIGIN = "https://play.playallu.xyz";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var KEY_IDFILE = "jcLycoRJT6OWjoWspgLMOZwS3aSS0lEn";
var KEY_IDUSER = "PZZ3J3LDbLT0GY7qSA5wW5vchqgpO36O";
var KEY_PAYLOAD = "vlVbUQhkOhoSfyteyzGeeDzU0BHoeTyZ";
var MD5_SALT = "KRWN3AdgmxEMcd2vLN1ju9qKe8Feco5h";
var KEY_RESPONSE = "oJwmvmVBajMaRCTklxbfjavpQO7SZpsL";
var HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
function aesDecryptHex(hex, pass) {
  const b64 = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Hex.parse(hex));
  return CryptoJS.AES.decrypt(b64, pass).toString(CryptoJS.enc.Utf8);
}
function aesEncryptToHex(plain, pass) {
  const b64 = CryptoJS.AES.encrypt(plain, pass).toString();
  return CryptoJS.enc.Base64.parse(b64).toString(CryptoJS.enc.Hex);
}
function cleanTitle(s) {
  const ROMAN = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6" };
  return (s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi)\b/g, (r) => ROMAN[r]).replace(/\s+/g, " ").trim();
}
var NOISE_WORDS = /\b(hd|hq|cam|camrip|hdrip|hdtv|predvd|dvdrip|dvdscr|webrip|web|dl|tc|ts|4k|1080p|720p|480p|tamil|dubbed|full|movie|uncut|original|audio|new|print|watch|online)\b/gi;
function siteTitle(s) {
  return (s || "").replace(/\[[^\]]*\]/g, " ").replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(NOISE_WORDS, " ");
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
function getText(_0) {
  return __async(this, arguments, function* (url, headers = {}) {
    const res = yield fetchT(url, { headers: __spreadValues(__spreadValues({}, HEADERS), headers) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  });
}
function fetchTmdbMovie(tmdbId) {
  return __async(this, null, function* () {
    const res = yield tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`, { headers: HEADERS });
    if (!res.ok) return null;
    const d = yield res.json();
    return {
      titles: [d.title, d.original_title].filter(Boolean),
      year: parseInt((d.release_date || "").slice(0, 4)) || null
    };
  });
}
function searchSite(query) {
  return __async(this, null, function* () {
    const html = yield getText(`${BASE_URL}/?s=${encodeURIComponent(query)}`, { Referer: BASE_URL });
    const $ = cheerio.load(html);
    const out = [];
    $(".image-item").each((_, el) => {
      const $el = $(el);
      const href = $el.find("a").first().attr("href");
      if (!href || !href.includes("/video/")) return;
      const year = parseInt($el.find(".year").text().trim()) || null;
      out.push({ title: $el.find(".item-title").text().trim(), url: href, quality: $el.find(".top-button").text().trim(), year });
    });
    return out;
  });
}
function getPlayers(movieUrl) {
  return __async(this, null, function* () {
    const html = yield getText(movieUrl, { Referer: BASE_URL });
    const players = [];
    const seen = {};
    const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["'](https?:[^"']+)["']/gi;
    let m;
    while (m = re.exec(html)) {
      const src = m[1].replace(/&amp;/g, "&");
      if (seen[src]) continue;
      if (/spirituallifewell\.com\/(?:embed|videos)\//i.test(src) || /play\.playallu\.xyz/i.test(src)) {
        seen[src] = true;
        players.push({ index: players.length + 1, src });
      }
    }
    return players;
  });
}
function resolveNextEmbed(playerUrl, movieUrl) {
  return __async(this, null, function* () {
    const html = yield getText(playerUrl, { Referer: movieUrl });
    const out = [];
    const seen = {};
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (m) {
      try {
        const data = JSON.parse(m[1]);
        const servers = data && data.props && data.props.pageProps && data.props.pageProps.moviesRedis || {};
        for (const k of Object.keys(servers)) {
          const s = servers[k];
          if (s && typeof s.urlStream === "string" && /^https?:/.test(s.urlStream) && !seen[s.urlStream]) {
            seen[s.urlStream] = true;
            out.push({ url: s.urlStream, label: s.name || "Server", main: !!s.isMainServer, type: s.type || "direct" });
          }
        }
      } catch (e) {
      }
    }
    if (!out.length) {
      const normalized = html.replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/&amp;/g, "&");
      const m3u8Re = /https?:\/\/[^"'\\\s<>]+\.m3u8(?:\?[^"'\\\s<>]*)?/gi;
      let mm;
      while (mm = m3u8Re.exec(normalized)) {
        const url = mm[0];
        if (seen[url]) continue;
        seen[url] = true;
        out.push({ url, label: "Main Server", main: true, type: "direct" });
      }
    }
    if (!out.length) throw new Error("no stream URL found in spirituallifewell player");
    out.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));
    return out;
  });
}
function resolvePlayallu(playerUrl, movieUrl) {
  return __async(this, null, function* () {
    const html = yield getText(playerUrl, { Referer: movieUrl });
    const f = html.match(/const\s+idfile_enc\s*=\s*["']([^"']+)["']/);
    const u = html.match(/const\s+idUser_enc\s*=\s*["']([^"']+)["']/);
    const d = html.match(/DOMAIN_API\s*=\s*['"]([^'"]+)['"]/);
    if (!f || !u || !d) throw new Error("player vars not found");
    const idfile = aesDecryptHex(f[1], KEY_IDFILE);
    const iduser = aesDecryptHex(u[1], KEY_IDUSER);
    const payload = JSON.stringify({
      idfile,
      iduser,
      domain_play: originOf(movieUrl),
      platform: "Win32",
      hlsSupport: true,
      jwplayer: {
        Browser: { androidNative: false, chrome: true, edge: false, facebook: false, firefox: false, ie: false, msie: false, safari: false, version: { version: "131.0.0.0", major: 131, minor: 0 } },
        OS: { android: false, iOS: false, mobile: false, mac: false, iPad: false, iPhone: false, windows: true, tizen: false, tizenApp: false, version: { version: "10.0", major: 10, minor: 0 } },
        Features: { iframe: true, passiveEvents: true, backgroundLoading: true }
      }
    });
    const hex = aesEncryptToHex(payload, KEY_PAYLOAD);
    const sig = CryptoJS.MD5(hex + MD5_SALT).toString();
    const res = yield fetchT(`${d[1]}/playiframe`, {
      method: "POST",
      headers: __spreadProps(__spreadValues({}, HEADERS), {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Accept": "*/*",
        "Origin": PLAYER_ORIGIN,
        "Referer": `${PLAYER_ORIGIN}/`
      }),
      body: `data=${hex}%7C${sig}`
    });
    if (!res.ok) throw new Error(`playiframe HTTP ${res.status}`);
    const json = yield res.json();
    if (json.status !== 1) throw new Error(json.msg || "playiframe error");
    const m3u8 = aesDecryptHex(json.data, KEY_RESPONSE);
    if (!m3u8 || !m3u8.startsWith("http")) throw new Error("decrypt failed");
    return m3u8;
  });
}
var QUALITY_RANK = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, HD: 0 };
function qualityLabel(w, h) {
  if (w >= 1800 || h >= 1e3) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (w >= 800 || h >= 460) return "480p";
  return "360p";
}
function resolveRel(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return base.split("?")[0].replace(/[^/]*$/, "") + rel;
}
function splitMaster(text, url, headers, name) {
  const hlsSpecs = extractHlsMasterSpecs(text);
  const byQ = {};
  const lines = String(text || "").split(/\r?\n/);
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
    if (!uri || !r) continue;
    const q = qualityLabel(+r[1], +r[2]);
    const b = bw ? +bw[1] : 0;
    if (!byQ[q] || b > byQ[q].bw) byQ[q] = { url: resolveRel(url, uri), bw: b };
  }
  const qs = Object.keys(byQ);
  if (qs.length <= 1) return [{ name: `${name} ${qs[0] || "HD"}`, url, headers, quality: qs[0] || "HD", hlsSpecs }];
  qs.sort((a, b) => QUALITY_RANK[b] - QUALITY_RANK[a]);
  return qs.map((q) => ({ name: `${name} ${q}`, url: byQ[q].url, headers, quality: q, hlsSpecs }));
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    partial = partial || [];
    try {
      if (mediaType !== "movie") return [];
      const info = yield fetchTmdbMovie(tmdbId);
      if (!info || !info.titles.length) return [];
      let best = null, bestScore = 0;
      const titles = info.titles.filter((t) => /[a-z]{3}/.test(cleanTitle(t)));
      const queries = [];
      for (const t of titles) {
        const head = t.split(/[:\-–(]/)[0].trim();
        const first = cleanTitle(t).split(" ")[0];
        for (const q of [t, head, first]) {
          if (q && q.length >= 3 && !queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) queries.push({ q, t });
        }
      }
      const searchResults = yield Promise.all(
        queries.map(({ q, t }) => searchSite(q).then((results) => ({ t, results })).catch(() => ({ t, results: [] })))
      );
      for (const { t, results } of searchResults) {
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
      if (!best || bestScore < 0.7) return [];
      const players = yield getPlayers(best.url);
      const direct = [];
      const playallu = [];
      const seen = {};
      const addPlayallu = (src) => {
        if (!seen[src]) {
          seen[src] = true;
          playallu.push(src);
        }
      };
      for (const p of players) {
        if (/play\.playallu\.xyz/i.test(p.src)) {
          addPlayallu(p.src);
          continue;
        }
        try {
          const origin = originOf(p.src);
          for (const s of yield resolveNextEmbed(p.src, best.url)) {
            if (seen[s.url]) continue;
            if (/play\.playallu\.xyz/i.test(s.url)) {
              addPlayallu(s.url);
              continue;
            }
            if (s.type !== "direct") continue;
            seen[s.url] = true;
            direct.push({ url: s.url, label: s.label, origin });
          }
        } catch (e) {
        }
      }
      const fmt = (s) => {
        const q = s.quality || best.quality || "HD";
        const srv = String(s.name || "TamilGun").replace(/^TamilGun\s*/i, "").replace(/\s+(?:\d{3,4}p|4K|HD|Auto)$/i, "").trim();
        const releaseMeta = [s.hlsSpecs, best.title].filter(Boolean).join(" ");
        const specs = parseMediaSpecs(releaseMeta, { container: "HLS", quality: q });
        return {
          name: s.name,
          title: best.title,
          description: [
            `\u{1F3AC} ${best.title}`,
            `\u{1F39E}\uFE0F ${specs.video.join(" \u2022 ")}`,
            specs.audio.length ? `\u{1F50A} ${specs.audio.join(" \u2022 ")}` : "",
            `\u26A1 Source: TamilGun${srv ? ` \u2022 ${srv}` : ""}`,
            "\u{1F3A7} Audio: Tamil"
          ].filter(Boolean).join("\n"),
          url: s.url,
          quality: `${q} \u2022 HLS${srv ? ` \u2022 ${srv}` : ""}
\u{1F3A7} Tamil`,
          releaseMeta: releaseMeta || void 0,
          headers: s.headers,
          subtitles: [],
          provider: "tamilgun",
          type: "hls"
        };
      };
      const tasks = [];
      for (const d of direct) {
        tasks.push((() => __async(null, null, function* () {
          const headers = { "Referer": `${d.origin}/`, "Origin": d.origin, "User-Agent": UA };
          const res = yield fetchT(d.url, { headers }, 8e3);
          if (!res.ok) return [];
          const text = yield res.text();
          if (!/^\s*#EXTM3U/.test(text)) return [];
          return splitMaster(text, res.url || d.url, headers, `TamilGun ${d.label}`);
        }))().catch(() => []));
      }
      playallu.forEach((src, i) => {
        tasks.push((() => __async(null, null, function* () {
          const m3u8 = yield resolvePlayallu(src, best.url);
          const headers = { "Referer": `${PLAYER_ORIGIN}/`, "Origin": PLAYER_ORIGIN, "User-Agent": UA };
          const name = `TamilGun Playallu${playallu.length > 1 ? " " + (i + 1) : ""}`;
          let text = "";
          try {
            const r = yield fetchT(m3u8, { headers }, 8e3);
            if (r.ok) text = yield r.text();
          } catch (e) {
          }
          return splitMaster(text, m3u8, headers, name);
        }))().catch(() => []));
      });
      const resolved = [].concat.apply([], yield Promise.all(tasks.map((t) => t.then((g) => {
        (g || []).forEach((s) => partial.push(fmt(s)));
        return g || [];
      }))));
      if (!resolved.length && typeof process !== "undefined" && process.env && (process.env.PORT || process.env.RENDER)) {
        console.warn(`[tamilgun] movie/${tmdbId} ("${best.title}"): 0 streams (players=${players.length}, direct=${direct.length}, playallu=${playallu.length})`);
      }
      resolved.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
      return resolved.map(fmt);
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
module.exports = { name: "tamilgun", getStreams };
