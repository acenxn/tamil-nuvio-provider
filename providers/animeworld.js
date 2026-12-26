"use strict";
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
function originOf(u) {
  const m = String(u).match(/^(https?:[/][/][^/?#]+)/i);
  return m ? m[1] : "";
}
function queryParam(u, k) {
  const m = String(u).match(new RegExp("[?&]" + k + "=([^&#]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}
const MAIN_URL = "https://watchanimeworld.one";
const AJAX_URL = `${MAIN_URL}/wp-admin/admin-ajax.php`;
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
function tmdbFetch(pathAndQuery, options) {
  return __async(this, null, function* () {
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetch(base + pathAndQuery, options);
        if (res.ok) return res;
      } catch (e) {
      }
    }
    return { ok: false, status: 0, json: () => Promise.resolve(null), text: () => Promise.resolve("") };
  });
}
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "*/*",
  "Accept-Language": "en-US,en;q=0.5"
};
function cleanTitle(str) {
  return (str || "").toLowerCase().replace(/[-_–—/:]+/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}
function titleSimilarity(a, b) {
  const ca = cleanTitle(a);
  const cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.8;
  const wa = new Set(ca.split(" "));
  const wb = new Set(cb.split(" "));
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return n * 2 / (wa.size + wb.size);
}
function unpack(code) {
  try {
    const m = code.match(/}\((['"])([\s\S]*?)\1,\s*(\d+),\s*(\d+),\s*(['"])([\s\S]*?)\5\.split\((['"])\|\7\)/);
    if (!m) return code;
    let [, , p, a, c, , kStr] = m;
    p = p.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    const radix = parseInt(a);
    let count = parseInt(c);
    const k = kStr.split("|");
    const e = (n) => (n < radix ? "" : e(Math.floor(n / radix))) + ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
    const d = {};
    while (count--) d[e(count)] = k[count] || e(count);
    return p.replace(/\b\w+\b/g, (w) => d[w]);
  } catch (e) {
    return code;
  }
}
function isRealStreamUrl(url) {
  if (!url || typeof url !== "string") return false;
  if (!url.startsWith("http://") && !url.startsWith("https://")) return false;
  const lc = url.toLowerCase();
  if (lc.includes("/embed/") || lc.includes("/embed-") || lc.includes("/e/") || lc.includes("/play.php") || lc.includes("/player.php") || lc.includes("abyssplayer.com") || lc.includes("short.icu") || lc.includes("cloudy.upns.one") || lc.includes("vidcloud.upns.ink") || lc.includes("filesforever.link") || lc.includes("strmup.to") || lc.includes("emturbovid.com") || lc.includes("animedekho.app") || lc.includes("watchanimeworld.one") || lc.includes("youtube.com") || lc.includes("youtu.be") || lc.includes("vimeo.com") || lc.includes(".html") || lc.includes(".htm") || lc.includes(".php") || lc.includes("#") || // Abyss/Hydrax /sora/ links only play in Abyss's own web player (404 elsewhere)
  lc.includes("/sora/") || lc.includes("sssrr.org")) return false;
  return lc.includes(".m3u8") || lc.includes(".mp4") || lc.includes(".mkv") || lc.includes(".mpd") || lc.includes("/sora/") || lc.includes("/stream/");
}
function isPlayableStream(stream) {
  return __async(this, null, function* () {
    if (!isRealStreamUrl(stream == null ? void 0 : stream.url)) return false;
    try {
      const res = yield fetch(stream.url, {
        headers: __spreadProps(__spreadValues(__spreadValues({}, HEADERS), stream.headers || {}), { "Range": "bytes=0-10" })
      });
      if (!res.ok && res.status !== 206) return false;
      const ct = res.headers.get("content-type") || "";
      return !ct.includes("text/html");
    } catch (e) {
      return false;
    }
  });
}
function fetchTmdbDetails(tmdbId, mediaType) {
  return __async(this, null, function* () {
    var _a;
    try {
      const ep = mediaType === "movie" ? "movie" : "tv";
      const url = `/${ep}/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`;
      const res = yield tmdbFetch(url, { headers: HEADERS });
      if (!res.ok) return null;
      const d = yield res.json();
      return {
        title: mediaType === "movie" ? d.title || d.original_title || "" : d.name || d.original_name || "",
        year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4)) || null,
        imdbId: ((_a = d.external_ids) == null ? void 0 : _a.imdb_id) || null,
        // episode count per regular season, for shows the site numbers absolutely
        seasonCounts: (d.seasons || []).filter((x) => x.season_number > 0).reduce((m, x) => {
          m[x.season_number] = x.episode_count || 0;
          return m;
        }, {})
      };
    } catch (e) {
      return null;
    }
  });
}
function searchAnimeWorld(query) {
  return __async(this, null, function* () {
    try {
      const idx = typeof globalThis !== "undefined" && globalThis.__TAMIL_NUVIO_INDEXES__ && globalThis.__TAMIL_NUVIO_INDEXES__.animeworld;
      if (Array.isArray(idx) && idx.length) {
        const qNorm = String(query || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
        if (qNorm.length >= 2) {
          const hits = [];
          for (let i = 0; i < idx.length; i++) {
            const row = idx[i];
            const t = String(row[0] || "").toLowerCase();
            if (t === qNorm || t.includes(qNorm) || qNorm.includes(t)) {
              hits.push({ title: row[0], href: row[1] });
            }
          }
          if (hits.length) return hits.slice(0, 20);
        }
      }
      const res = yield fetch(`${MAIN_URL}/?s=${encodeURIComponent(query)}`, {
        headers: __spreadProps(__spreadValues({}, HEADERS), { "Referer": `${MAIN_URL}/` })
      });
      if (!res.ok) return [];
      const $ = cheerio.load(yield res.text());
      const results = [];
      $("article").each((_, el) => {
        const title = $(el).find("header h2").text().trim() || $(el).find("h2").text().trim();
        const href = $(el).find("a.lnk-blk").attr("href") || $(el).find("a").first().attr("href");
        if (title && href) results.push({ title, href });
      });
      return results;
    } catch (e) {
      return [];
    }
  });
}
function extractMultiLang(dataParam, serverName = "Abyss") {
  return __async(this, null, function* () {
    try {
      const decoded = typeof atob === "function" ? atob(dataParam) : Buffer.from(dataParam, "base64").toString("utf-8");
      const list = JSON.parse(decoded);
      if (!Array.isArray(list)) return [];
      const all = yield Promise.all(
        list.map((item) => {
          const lang = item.language || "Default";
          const link = item.link;
          if (!link) return Promise.resolve([]);
          return extractAbyss(link, lang, serverName);
        })
      );
      return all.flat();
    } catch (e) {
      return [];
    }
  });
}
function extractAbyss(url, langName = "Default", serverName = "Abyss") {
  return __async(this, null, function* () {
    var _a;
    try {
      const cleanUrl = url.replace("https://short.icu", "https://abyssplayer.com");
      const reqHeaders = {
        "User-Agent": UA,
        "Origin": "https://playhydrax.com",
        "Referer": "https://playhydrax.com/"
      };
      const pageRes = yield fetch(cleanUrl, { headers: reqHeaders });
      if (!pageRes.ok) return [];
      const html = yield pageRes.text();
      const match = html.match(/const\s+datas\s*=\s*"([^"]*)"/);
      if (!(match == null ? void 0 : match[1])) return [];
      const decRes = yield fetch("https://enc-dec.app/api/dec-abyss", {
        method: "POST",
        headers: __spreadProps(__spreadValues({}, reqHeaders), { "Content-Type": "application/json" }),
        body: JSON.stringify({ text: match[1] })
      });
      if (!decRes.ok) return [];
      const decData = yield decRes.json();
      const sources = ((_a = decData == null ? void 0 : decData.result) == null ? void 0 : _a.sources) || [];
      return sources.filter((s) => (s == null ? void 0 : s.url) && s.status).map((s) => {
        const codec = (s.codec || "MP4").toUpperCase();
        const quality = s.type || "720p";
        return {
          name: `AnimeWorld [${serverName} \xB7 ${langName}] (${codec} ${quality})`,
          url: s.url,
          quality,
          headers: {
            "Referer": "https://playhydrax.com/",
            "Origin": "https://playhydrax.com",
            "User-Agent": UA
          },
          type: s.url.includes(".m3u8") ? "m3u8" : "mp4"
        };
      });
    } catch (e) {
      return [];
    }
  });
}
function extractAwsStream(url) {
  return __async(this, null, function* () {
    try {
      const hash = url.split("/").filter(Boolean).pop();
      if (!hash) return null;
      const origin = originOf(url);
      const pageRes = yield fetch(url, { headers: HEADERS });
      if (!pageRes.ok) return null;
      const html = yield pageRes.text();
      const postRes = yield fetch(`${origin}/player/index.php?data=${hash}&do=getVideo`, {
        method: "POST",
        headers: __spreadProps(__spreadValues({}, HEADERS), {
          "x-requested-with": "XMLHttpRequest",
          "Origin": origin,
          "Referer": url,
          "Content-Type": "application/x-www-form-urlencoded"
        }),
        body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`
      });
      if (!postRes.ok) return null;
      const json = yield postRes.json();
      const m3u8 = json == null ? void 0 : json.videoSource;
      if (!m3u8) return null;
      let subtitle = null;
      const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
      if (packedM) {
        const up = unpack(packedM[0]);
        const sub = up.match(/"kind":\s*"captions"\s*,\s*"file":\s*"(https?:\/\/[^"]+)"/);
        if (sub) subtitle = sub[1].replace(/\\/g, "");
      }
      return {
        url: m3u8,
        headers: { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
        subtitles: subtitle ? [{ lang: "English", url: subtitle }] : []
      };
    } catch (e) {
      return null;
    }
  });
}
function extractFirePlayer(url, serverName = "MyStream") {
  return __async(this, null, function* () {
    try {
      const hash = url.split("/").filter(Boolean).pop();
      if (!hash) return null;
      const origin = originOf(url);
      const pageRes = yield fetch(url, { headers: __spreadProps(__spreadValues({}, HEADERS), { Referer: `${MAIN_URL}/` }) });
      if (!pageRes.ok) return null;
      const rawSetCookie = pageRes.headers.get("set-cookie") || "";
      const sessionCookie = rawSetCookie.split(/,(?=\s*\w+=)/).map((c) => c.trim().split(";")[0]).filter(Boolean).join("; ");
      const postRes = yield fetch(
        `${origin}/player/index.php?data=${hash}&do=getVideo`,
        {
          method: "POST",
          headers: __spreadValues(__spreadProps(__spreadValues({}, HEADERS), {
            "x-requested-with": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded",
            "Origin": origin,
            "Referer": url
          }), sessionCookie ? { Cookie: sessionCookie } : {}),
          body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(origin)}`
        }
      );
      if (!postRes.ok) return null;
      const json = yield postRes.json();
      const m3u8 = (json == null ? void 0 : json.securedLink) || (json == null ? void 0 : json.videoSource);
      if (!m3u8) return null;
      return {
        name: `AnimeWorld [${serverName}] (HLS 1080p)`,
        url: m3u8,
        quality: "1080p",
        headers: { Referer: `${origin}/`, Origin: origin, "User-Agent": UA },
        subtitles: [],
        type: "m3u8"
      };
    } catch (e) {
      return null;
    }
  });
}
function extractMegaPlay(url) {
  return __async(this, null, function* () {
    var _a;
    try {
      let streamPageUrl = url;
      if (!url.includes("/stream/s-")) {
        const pageRes = yield fetch(url, { headers: HEADERS });
        if (!pageRes.ok) return [];
        const html = yield pageRes.text();
        const $ = cheerio.load(html);
        const src = $("iframe.s5-embed").attr("src");
        if (!src) return [];
        streamPageUrl = src;
      }
      const idM = streamPageUrl.match(/\/stream\/s-\d+\/(\d+)\//);
      if (!(idM == null ? void 0 : idM[1])) return [];
      const id = idM[1];
      const origin = originOf(streamPageUrl);
      const apiRes = yield fetch(`${origin}/stream/getSources?id=${id}`, {
        headers: {
          "Accept": "*/*",
          "X-Requested-With": "XMLHttpRequest",
          "Referer": origin,
          "User-Agent": UA
        }
      });
      if (!apiRes.ok) return [];
      const resJson = yield apiRes.json();
      let file = (_a = resJson == null ? void 0 : resJson.sources) == null ? void 0 : _a.file;
      const enc = resJson == null ? void 0 : resJson.enc;
      if (!file && enc) {
        const keyStr = "i?LMTAx0Q6,:}50U";
        const keyHex = CryptoJS.enc.Utf8.parse(keyStr).toString(CryptoJS.enc.Hex).padEnd(64, "0");
        const key = CryptoJS.enc.Hex.parse(keyHex);
        const iv = CryptoJS.enc.Utf8.parse("W0;27ToaUpl_P%'c");
        const norm = enc.replace(/-/g, "+").replace(/_/g, "/");
        const padded = norm + "=".repeat((4 - norm.length % 4) % 4);
        const dec = CryptoJS.AES.decrypt(padded, key, {
          iv,
          mode: CryptoJS.mode.CBC,
          padding: CryptoJS.pad.Pkcs7
        });
        const decObj = JSON.parse(dec.toString(CryptoJS.enc.Utf8));
        file = decObj == null ? void 0 : decObj.file;
      }
      if (!file) return [];
      const tokenM = file.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
      if (tokenM && !file.includes("token=")) {
        const secret = "MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s";
        const expires = Math.floor(Date.now() / 1e3) + 90;
        const payload = `${expires}|${tokenM[1]}/${tokenM[2]}`;
        const hash = CryptoJS.HmacSHA256(payload, secret);
        const b64P = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const b64S = CryptoJS.enc.Base64.stringify(hash).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        file = `${file}${file.includes("?") ? "&" : "?"}token=${b64P}.${b64S}`;
      }
      const subtitles = ((resJson == null ? void 0 : resJson.tracks) || []).filter((t) => t.file && t.kind !== "thumbnails").map((t) => ({ lang: t.label || "English", url: t.file }));
      return [{
        name: "AnimeWorld [MegaPlay] (Auto M3U8)",
        url: file,
        quality: "1080p",
        headers: { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
        subtitles,
        type: "m3u8"
      }];
    } catch (e) {
      return [];
    }
  });
}
function extractStreamWish(url) {
  return __async(this, null, function* () {
    try {
      const embedUrl = url.includes("/e/") ? url : url.replace("/f/", "/e/");
      const res = yield fetch(embedUrl, { headers: HEADERS });
      if (!res.ok) return null;
      const html = yield res.text();
      const packedM = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
      if (packedM) {
        const up = unpack(packedM[0]);
        const fileM = up.match(/file\s*:\s*["'](https?:\/\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/);
        if (fileM) {
          const origin = originOf(embedUrl);
          return {
            name: "AnimeWorld [StreamWish] (Auto M3U8)",
            url: fileM[1],
            quality: "720p",
            headers: { "Referer": `${origin}/`, "Origin": origin, "User-Agent": UA },
            type: "m3u8"
          };
        }
      }
    } catch (e) {
    }
    return null;
  });
}
function extractStreamsFromPage(pageUrl) {
  return __async(this, null, function* () {
    const res = yield fetch(pageUrl, { headers: __spreadProps(__spreadValues({}, HEADERS), { "Referer": MAIN_URL }) });
    if (!res.ok) return [];
    const html = yield res.text();
    const $ = cheerio.load(html);
    const serverNames = [];
    $(".server-btn").each((i, el) => {
      serverNames[i] = $(".server-info", el).text().trim() || `Server ${i + 1}`;
    });
    const iframeServerName = /* @__PURE__ */ new Map();
    $("[id]").each((_, container) => {
      const idStr = $(container).attr("id") || "";
      const m = idStr.match(/^options-(\d+)$/);
      if (!m) return;
      const slotIndex = parseInt(m[1], 10);
      const serverName = serverNames[slotIndex] || `Server ${slotIndex + 1}`;
      $(container).find("iframe").each((__, iframe) => {
        const src = $(iframe).attr("data-src") || $(iframe).attr("src");
        if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
        const full = src.startsWith("//") ? `https:${src}` : src.startsWith("http") ? src : `${MAIN_URL}${src}`;
        iframeServerName.set(full, serverName);
      });
    });
    const iframeUrls = /* @__PURE__ */ new Set();
    $("iframe").each((_, el) => {
      const src = $(el).attr("data-src") || $(el).attr("src");
      if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
      const full = src.startsWith("//") ? `https:${src}` : src.startsWith("http") ? src : `${MAIN_URL}${src}`;
      iframeUrls.add(full);
    });
    const streams = [];
    yield Promise.allSettled(
      [...iframeUrls].map((iframeUrl) => {
        const serverName = iframeServerName.get(iframeUrl) || "Default";
        if (iframeUrl.includes("player.php")) {
          try {
            const dataParam = queryParam(iframeUrl, "data");
            if (dataParam) {
              return extractMultiLang(dataParam, serverName).then((r) => {
                if (r == null ? void 0 : r.length) streams.push(...r);
              });
            }
          } catch (e) {
          }
          return Promise.resolve();
        }
        if (iframeUrl.includes("ravok.buzz") || iframeUrl.includes("play.zephyrix.org")) {
          return extractFirePlayer(iframeUrl, serverName).then((r) => {
            if (r == null ? void 0 : r.url) streams.push(r);
          });
        }
        if (iframeUrl.includes("as-cdn") || iframeUrl.includes("awstream") || iframeUrl.includes("zephyrflick")) {
          return extractAwsStream(iframeUrl).then((r) => {
            if (r == null ? void 0 : r.url) streams.push({
              name: `AnimeWorld [${serverName}] (HLS 1080p)`,
              url: r.url,
              quality: "1080p",
              headers: r.headers,
              subtitles: r.subtitles || [],
              type: "m3u8"
            });
          });
        }
        if (iframeUrl.includes("abyssplayer.com") || iframeUrl.includes("short.icu")) {
          return extractAbyss(iframeUrl, "Default", serverName).then((r) => {
            if (r == null ? void 0 : r.length) streams.push(...r);
          });
        }
        if (iframeUrl.includes("megaplay.buzz") || iframeUrl.includes("rapid-cloud.co")) {
          return extractMegaPlay(iframeUrl).then((r) => {
            if (r == null ? void 0 : r.length) streams.push(...r);
          });
        }
        if (iframeUrl.includes("pixdrive") || iframeUrl.includes("ghbrisk") || iframeUrl.includes("streamwish") || iframeUrl.includes("filesim")) {
          return extractStreamWish(iframeUrl).then((r) => {
            if (r) streams.push(r);
          });
        }
        return Promise.resolve();
      })
    );
    return streams;
  });
}
function fetchSeasonEpisodes(seriesUrl, postId, season) {
  return __async(this, null, function* () {
    const epRes = yield fetch(AJAX_URL, {
      method: "POST",
      headers: __spreadProps(__spreadValues({}, HEADERS), {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": seriesUrl
      }),
      body: `action=action_select_season&season=${season}&post=${postId}`
    });
    if (!epRes.ok) return [];
    const $e = cheerio.load(yield epRes.text());
    const eps = [];
    $e("li article").each((_, el) => {
      const m = $e(el).find(".num-epi").text().trim().match(/(\d+)\s*$/);
      const href = $e(el).find("a.lnk-blk").attr("href") || $e(el).find("a").first().attr("href");
      if (href) eps.push({ n: m ? parseInt(m[1], 10) : NaN, href });
    });
    return eps;
  });
}
function findEpisodeUrl(seriesUrl, seasonNum, episodeNum, seasonCounts) {
  return __async(this, null, function* () {
    const seriesRes = yield fetch(seriesUrl, { headers: HEADERS });
    if (!seriesRes.ok) return null;
    const $s = cheerio.load(yield seriesRes.text());
    const seasons = [];
    $s("[data-season][data-post]").each((_, el) => {
      const n = parseInt($s(el).attr("data-season"), 10);
      if (n && !seasons.some((x) => x.n === n)) seasons.push({ n, post: $s(el).attr("data-post") });
    });
    if (!seasons.length) return null;
    seasons.sort((x, y) => x.n - y.n);
    const target = seasons.find((x) => x.n === seasonNum);
    if (target) {
      const eps = yield fetchSeasonEpisodes(seriesUrl, target.post, target.n);
      if (eps.some((e) => e.n === 1)) {
        const hit = eps.find((e) => e.n === episodeNum);
        if (hit) return hit.href;
        return null;
      }
    }
    let abs = episodeNum;
    for (let k = 1; k < seasonNum; k++) {
      if (!seasonCounts || !seasonCounts[k]) return null;
      abs += seasonCounts[k];
    }
    for (const sn of seasons) {
      const eps = yield fetchSeasonEpisodes(seriesUrl, sn.post, sn.n);
      if (!eps.length) continue;
      if (sn.n > 1 && eps.some((e) => e.n === 1)) return null;
      const hit = eps.find((e) => e.n === abs);
      if (hit) return hit.href;
      const max = Math.max(...eps.map((e) => e.n).filter((n) => n === n));
      if (max >= abs) return null;
    }
    return null;
  });
}
const RAVOK_MASTER_RE = /^https?:\/\/(?:ravok\.buzz|[^/]*zephyrix[^/]*)\/cdn\/hls\/.+\.m3u8/i;
const SEGMENT_HOST_RE = /^https?:\/\/([^/?#]+)/i;
const RAVOK_AVOID_HOSTS = ["as-cdn28.top"];
function ravokTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}
function ravokText(url, headers) {
  return __async(this, null, function* () {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = yield ravokTimeout(fetch(url, { headers }), 12e3, null);
      if (res && res.ok) {
        const text = yield ravokTimeout(res.text(), 12e3, null);
        if (text && text.indexOf("#EXTM3U") !== -1) return text;
      }
    }
    return null;
  });
}
function ravokResolve(base, ref) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
  if (ref.startsWith("//")) return "https:" + ref;
  if (ref.startsWith("/")) return originOf(base) + ref;
  return base.replace(/[?#].*$/, "").replace(/[^/]*$/, "") + ref;
}
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function ravokBase64(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 55296 && c <= 56319 && i + 1 < text.length) {
      c = 65536 + (c - 55296 << 10) + (text.charCodeAt(++i) - 56320);
    }
    if (c < 128) bytes.push(c);
    else if (c < 2048) bytes.push(192 | c >> 6, 128 | c & 63);
    else if (c < 65536) bytes.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63);
    else bytes.push(240 | c >> 18, 128 | c >> 12 & 63, 128 | c >> 6 & 63, 128 | c & 63);
  }
  const out = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes[i] << 16 | (bytes[i + 1] || 0) << 8 | (bytes[i + 2] || 0);
    out.push(
      B64_ALPHABET[n >> 18 & 63],
      B64_ALPHABET[n >> 12 & 63],
      i + 1 < bytes.length ? B64_ALPHABET[n >> 6 & 63] : "=",
      i + 2 < bytes.length ? B64_ALPHABET[n & 63] : "="
    );
  }
  return out.join("");
}
function ravokDataUri(text) {
  return "data:application/vnd.apple.mpegurl;base64," + ravokBase64(text);
}
function ravokAbsolutize(text, baseUrl) {
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return null;
    if (t.startsWith("#")) {
      return t.replace(/URI="([^"]+)"/g, (_, u) => `URI="${ravokResolve(baseUrl, u)}"`);
    }
    return ravokResolve(baseUrl, t);
  }).filter((l) => l !== null);
}
function ravokSegmentHosts(lines) {
  const hosts = [];
  for (const l of lines) {
    if (l.startsWith("#")) continue;
    const m = l.match(SEGMENT_HOST_RE);
    const h = m && m[1].toLowerCase();
    if (h && hosts.indexOf(h) === -1) hosts.push(h);
  }
  return hosts;
}
function expandRavokStream(stream, maxQualities = 3) {
  return __async(this, null, function* () {
    try {
      if (!RAVOK_MASTER_RE.test(stream.url)) return [stream];
      const headers = stream.headers || {};
      const master = yield ravokText(stream.url, headers);
      if (!master) return [stream];
      const lines = master.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const audios = [];
      const variants = [];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/.test(l)) {
          const m = l.match(/URI="([^"]+)"/);
          if (m) audios.push({ line: l, url: ravokResolve(stream.url, m[1]) });
        } else if (l.startsWith("#EXT-X-STREAM-INF:")) {
          let j = i + 1;
          while (j < lines.length && lines[j].startsWith("#")) j++;
          if (j < lines.length) {
            const h = l.match(/RESOLUTION=\d+x(\d+)/);
            variants.push({ inf: l, url: ravokResolve(stream.url, lines[j]), height: h ? parseInt(h[1], 10) : 0 });
            i = j;
          }
        }
      }
      if (!variants.length) return [stream];
      variants.sort((a, b) => b.height - a.height);
      const chosen = variants.filter((v) => v.height >= 480).slice(0, maxQualities);
      if (!chosen.length) chosen.push(variants[0]);
      const firstText = yield ravokText(chosen[0].url, headers);
      if (!firstText) return [stream];
      const firstLines = ravokAbsolutize(firstText, chosen[0].url);
      const firstHosts = ravokSegmentHosts(firstLines);
      if (!firstHosts.some((h) => RAVOK_AVOID_HOSTS.includes(h))) return [stream];
      const videoLines = [firstLines];
      for (let i = 1; i < chosen.length; i++) {
        const t = yield ravokText(chosen[i].url, headers);
        videoLines.push(t ? ravokAbsolutize(t, chosen[i].url) : null);
      }
      const audioLines = [];
      for (const a of audios) {
        const t = yield ravokText(a.url, headers);
        audioLines.push(t ? ravokAbsolutize(t, a.url) : null);
      }
      const hostList = [];
      for (const ls of [...audioLines, ...videoLines]) {
        if (!ls) continue;
        for (const h of ravokSegmentHosts(ls)) if (hostList.indexOf(h) === -1) hostList.push(h);
      }
      const good = hostList.filter((h) => !RAVOK_AVOID_HOSTS.includes(h));
      const bad = new Set(hostList.filter((h) => RAVOK_AVOID_HOSTS.includes(h)));
      if (!bad.size || !good.length) return [stream];
      let rr = 0;
      const fix = (ls) => {
        const out = ls.map((l) => {
          if (l.startsWith("#")) return l;
          const m = l.match(SEGMENT_HOST_RE);
          if (!m || !bad.has(m[1].toLowerCase())) return l;
          return l.replace(m[1], good[rr++ % good.length]);
        });
        if (!out.some((l) => l.startsWith("#EXT-X-ENDLIST"))) out.push("#EXT-X-ENDLIST");
        return out.join("\n") + "\n";
      };
      const audioMedia = [];
      audios.forEach((a, i) => {
        if (!audioLines[i]) return;
        audioMedia.push(a.line.replace(/URI="[^"]+"/, `URI="${ravokDataUri(fix(audioLines[i]))}"`));
      });
      const keepAudio = audioMedia.length > 0;
      const audioNames = [];
      audios.forEach((a, i) => {
        if (!audioLines[i]) return;
        const nm = a.line.match(/NAME="([^"]+)"/i);
        if (nm && audioNames.indexOf(nm[1]) < 0) audioNames.push(nm[1]);
      });
      const audioStr = audioNames.join(", ");
      const baseName = String(stream.name || "Ravok").replace(/\s*\(HLS[^)]*\)\s*$/, "");
      const srvM = baseName.match(/\[([^\]]+)\]/);
      const srvLabel = srvM ? srvM[1] : "Ravok";
      const mkDesc = (q, note) => [
        `\u{1F3AC} ${stream.title}`,
        `\u{1F39E}\uFE0F ${q} \u2022 HLS`,
        `\u26A1 Source: AnimeWorld \u2022 ${srvLabel}${note ? ` (${note})` : ""}`,
        audioStr ? `\u{1F3A7} Audio: ${audioStr}` : "",
        stream.subtitles && stream.subtitles.length ? `\u{1F4C4} Subtitles: ${stream.subtitles.map((x) => x.lang).filter(Boolean).join(", ")}` : ""
      ].filter(Boolean).join("\n");
      const mkQuality = (q, note) => [
        `${q} \u2022 HLS \u2022 ${srvLabel}${note ? ` (${note})` : ""}`,
        audioStr ? `\u{1F3A7} ${audioStr}` : ""
      ].filter(Boolean).join("\n");
      const fixed = [];
      chosen.forEach((v, i) => {
        if (!videoLines[i]) return;
        const inf = keepAudio ? v.inf : v.inf.replace(/,AUDIO="[^"]*"/, "");
        const masterText = ["#EXTM3U", "#EXT-X-VERSION:3", ...keepAudio ? audioMedia : [], inf, ravokDataUri(fix(videoLines[i]))].join("\n") + "\n";
        const q = v.height ? `${v.height}p` : stream.quality || "Auto";
        fixed.push(__spreadProps(__spreadValues({}, stream), {
          name: `${baseName} (HLS ${q}, CDN fix)`,
          description: mkDesc(q, "CDN fix"),
          url: ravokDataUri(masterText),
          quality: mkQuality(q, "CDN fix")
        }));
      });
      if (!fixed.length) return [stream];
      return [
        ...fixed,
        __spreadProps(__spreadValues({}, stream), {
          name: `${baseName} (HLS, direct)`,
          description: mkDesc(stream.quality || "Auto", "direct"),
          quality: mkQuality(stream.quality || "Auto", "direct")
        })
      ];
    } catch (e) {
      return [stream];
    }
  });
}
function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  return __async(this, null, function* () {
    try {
      const details = yield fetchTmdbDetails(tmdbId, mediaType);
      if (!(details == null ? void 0 : details.title)) return [];
      const kind = mediaType === "movie" ? "/movies/" : "/series/";
      let results = (yield searchAnimeWorld(details.title)).filter((r) => r.href.includes(kind));
      if (!results.length) {
        const alt = cleanTitle(details.title);
        if (alt && alt !== details.title.toLowerCase()) {
          results = (yield searchAnimeWorld(alt)).filter((r) => r.href.includes(kind));
        }
      }
      let best = null;
      let bestSim = 0;
      for (const item of results) {
        const sim = titleSimilarity(details.title, item.title);
        if (sim > bestSim) {
          bestSim = sim;
          best = item;
        }
      }
      if (bestSim < 1) {
        const slug = cleanTitle(details.title).replace(/\s+/g, "-");
        const direct = `${MAIN_URL}${kind}${slug}/`;
        if (slug && (!best || best.href !== direct)) {
          const res = yield fetch(direct, { headers: HEADERS }).catch(() => null);
          if (res && res.ok) {
            best = { title: details.title, href: direct };
            bestSim = 1;
          }
        }
      }
      if (!best || bestSim < 0.5) return [];
      let targetUrl = best.href;
      if (mediaType === "tv") {
        const epUrl = yield findEpisodeUrl(best.href, seasonNum, episodeNum, details.seasonCounts);
        if (!epUrl) return [];
        targetUrl = epUrl;
      }
      const rawStreams = yield extractStreamsFromPage(targetUrl);
      const seen = /* @__PURE__ */ new Set();
      const candidates = [];
      for (const s of rawStreams) {
        if ((s == null ? void 0 : s.url) && !seen.has(s.url) && isRealStreamUrl(s.url)) {
          seen.add(s.url);
          const label = mediaType === "movie" ? details.title : `${details.title} - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
          const q = s.quality || "Auto";
          const fmtType = (s.type || "m3u8") === "mp4" ? "MP4" : "HLS";
          const srvM = String(s.name || "").match(/\[([^\]]+)\]/);
          const srvLabel = srvM ? srvM[1] : "";
          const subs = (s.subtitles || []).map((x) => x.lang).filter(Boolean).join(", ");
          candidates.push({
            name: s.name || "AnimeWorld",
            title: label,
            description: [
              `\u{1F3AC} ${label}`,
              `\u{1F39E}\uFE0F ${q} \u2022 ${fmtType}`,
              `\u26A1 Source: AnimeWorld${srvLabel ? ` \u2022 ${srvLabel}` : ""}`,
              subs ? `\u{1F4C4} Subtitles: ${subs}` : ""
            ].filter(Boolean).join("\n"),
            url: s.url,
            quality: q,
            headers: s.headers || {},
            subtitles: s.subtitles || [],
            provider: "animeworld",
            type: s.type || "m3u8"
          });
        }
      }
      const probed = yield Promise.all(
        candidates.map((s) => __async(null, null, function* () {
          return { s, ok: yield isPlayableStream(s) };
        }))
      );
      let final = probed.filter((r) => r.ok).map((r) => r.s);
      if (!final.length) final = candidates;
      const Q = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, "Auto": 0 };
      final.sort((a, b) => {
        var _a, _b;
        return ((_a = Q[b.quality]) != null ? _a : 0) - ((_b = Q[a.quality]) != null ? _b : 0);
      });
      const expanded = yield Promise.all(final.map((s) => expandRavokStream(s)));
      return [].concat(...expanded);
    } catch (e) {
      return [];
    }
  });
}
module.exports = { name: "animeworld", getStreams };
