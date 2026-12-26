var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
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
const cheerio = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");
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
function queryParam(u, k) {
  const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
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
const BASE_URL = "https://tamilgun.now";
const PLAYER_ORIGIN = "https://play.playallu.xyz";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const KEY_IDFILE = "jcLycoRJT6OWjoWspgLMOZwS3aSS0lEn";
const KEY_IDUSER = "PZZ3J3LDbLT0GY7qSA5wW5vchqgpO36O";
const KEY_PAYLOAD = "vlVbUQhkOhoSfyteyzGeeDzU0BHoeTyZ";
const MD5_SALT = "KRWN3AdgmxEMcd2vLN1ju9qKe8Feco5h";
const KEY_RESPONSE = "oJwmvmVBajMaRCTklxbfjavpQO7SZpsL";
const HEADERS = {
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
const NOISE_WORDS = /\b(hd|hq|cam|camrip|hdrip|hdtv|predvd|dvdrip|dvdscr|webrip|web|dl|tc|ts|4k|1080p|720p|480p|tamil|dubbed|full|movie|uncut|original|audio|new|print|watch|online)\b/gi;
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
const QUALITY_RANK = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, HD: 0 };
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
  if (qs.length <= 1) return [{ name: `${name} ${qs[0] || "HD"}`, url, headers, quality: qs[0] || "HD" }];
  qs.sort((a, b) => QUALITY_RANK[b] - QUALITY_RANK[a]);
  return qs.map((q) => ({ name: `${name} ${q}`, url: byQ[q].url, headers, quality: q }));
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
        return {
          name: s.name,
          title: best.title,
          description: [
            `\u{1F3AC} ${best.title}`,
            `\u{1F39E}\uFE0F ${q} \u2022 HLS`,
            `\u26A1 Source: TamilGun${srv ? ` \u2022 ${srv}` : ""}`,
            "\u{1F3A7} Audio: Tamil"
          ].join("\n"),
          url: s.url,
          quality: `${q} \u2022 HLS${srv ? ` \u2022 ${srv}` : ""}
\u{1F3A7} Tamil`,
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
const OVERALL_DEADLINE_MS = 25e3;
const RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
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
