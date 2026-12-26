"use strict";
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
const DOMAINS_URL = "https://cdn.jsdelivr.net/gh/phisher98/TVVVV@main/domains.json";
const FALLBACK_DOMAIN = "https://new7.moviesdrive.cyou";
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
const SKIP_BTN_RE = /telegram|\/tg\/go|\/drive\/zd\/|\btbox\b|\.zip(?:$|[?#])|gpdl|10gbps|pixel\.hubcloud\.ist|pixeldrain\.dev|mega\.nz|gamerxyt\.com|whatsapp|a-ads|\/login\b|\/register\b/i;
function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 8e3);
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
  const m = String(u || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}
function hostnameOf(u) {
  const m = String(u || "").match(/^https?:\/\/([^/?#]+)/i);
  return m ? m[1].toLowerCase() : "";
}
function resolveAbs(base, rel) {
  if (!rel) return "";
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return "https:" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return String(base).replace(/[?#].*$/, "").replace(/[^/]*$/, "") + rel;
}
function decodeEntities(s) {
  return String(s || "").replace(/&#0?38;|&amp;/g, "&").replace(/&#8211;|&#8212;/g, "-").replace(/&#8217;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function normalizeHubCloud(url) {
  return String(url || "").replace(/hubcloud\.(ink|dad|cx|lol|top|rocks|site|buzz|ist)/gi, "hubcloud.mov");
}
function extractQuality(s) {
  const m = String(s || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return "1080p";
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
  if (/\btamil|tam\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi|hin\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu|tel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam|mal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada|kan\b/i.test(t)) langs.push("Kannada");
  if (/\benglish|eng\b/i.test(t)) langs.push("English");
  if (langs.length) return langs.join(" + ");
  if (/\bmulti[- ]?audio\b/i.test(t)) return "Multi-Audio";
  if (/\bdual[- ]?audio\b/i.test(t)) return "Dual-Audio";
  return "";
}
const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
const RELEASE_NOISE = /\b(download|web-?dl|webrip|bluray|bdrip|brrip|hdrip|hdtv|cam|hdcam|hdts|ts|tc|predvd|dvdrip|4k|ds4k|2160p|1440p|1080p|720p|480p|360p|uhd|fhd|hd|sd|sdr|hdr10\+?|hdr|dv|dolby|vision|atmos|x264|x265|hevc|h\.?264|h\.?265|10-?bit|ddp?5\.?1|dd2\.?0|aac|esubs?|msubs?|org\.?|line|hindi|tamil|telugu|malayalam|kannada|english|chinese|korean|japanese|dubbed|dual|multi|audio|full|movie|uncut|unrated|amzn|nf|jc|series|season|complete|all|episodes?|added|hq)\b/gi;
function stripAccents(str) {
  try {
    return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (e) {
    return String(str || "");
  }
}
function cleanTitle(s) {
  return stripAccents(s).toLowerCase().replace(/[-_–—/:]+/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function stripPostTitle(raw) {
  const s = String(raw || "").replace(/\[[^\]]*\]/g, " ").replace(/\{[^}]*\}/g, " ").replace(/\(\s*(?:19|20)\d{2}\s*\)/g, " ").replace(/\b(?:19|20)\d{2}\b/g, " ").replace(/\b\d+(?:\.\d+)?\s*(?:gb|mb)\b/gi, " ").replace(/\|.*$/, " ").replace(RELEASE_NOISE, " ");
  return cleanTitle(s);
}
function extractYear(raw) {
  const m = String(raw || "").match(/(?:^|[^0-9])((?:19|20)\d{2})(?:[^0-9]|$)/);
  return m ? parseInt(m[1], 10) : null;
}
function titleSimilarity(a, b) {
  const ca = cleanTitle(a);
  const cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const wa = ca.split(" ");
  const wb = cb.split(" ");
  const setA = new Set(wa);
  const setB = new Set(wb);
  let common = 0;
  for (const w of setA) if (setB.has(w)) common++;
  return common * 2 / (setA.size + setB.size);
}
let cachedMainUrl = "";
function getMainUrl() {
  return __async(this, null, function* () {
    if (cachedMainUrl) return cachedMainUrl;
    try {
      const res = yield fetchT(DOMAINS_URL, { headers: { "User-Agent": UA } }, 3e3);
      if (res.ok) {
        const data = yield res.json();
        let d = data && data.moviesdrive || FALLBACK_DOMAIN;
        if (d.includes(".beer") || !d.includes("moviesdrive")) d = FALLBACK_DOMAIN;
        d = d.replace(/\/+$/, "");
        try {
          const probe = yield fetchT(d, { method: "HEAD", headers: { "User-Agent": UA } }, 2500);
          if (!probe.ok && probe.status >= 400) d = FALLBACK_DOMAIN;
        } catch (e) {
          d = FALLBACK_DOMAIN;
        }
        cachedMainUrl = d;
        return cachedMainUrl;
      }
    } catch (e) {
    }
    return FALLBACK_DOMAIN;
  });
}
function fetchTmdb(tmdbId, mediaType) {
  return __async(this, null, function* () {
    const ep = mediaType === "tv" || mediaType === "series" ? "tv" : "movie";
    for (const base of TMDB_HOSTS) {
      try {
        const res = yield fetchT(`${base}/${ep}/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=external_ids`, {
          headers: { "User-Agent": UA, Accept: "application/json" }
        }, 5e3);
        if (!res.ok) continue;
        const d = yield res.json();
        if (!d) continue;
        return {
          titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
          year: parseInt((d.release_date || d.first_air_date || "").slice(0, 4), 10) || null,
          imdbId: d.external_ids && d.external_ids.imdb_id || ""
        };
      } catch (e) {
      }
    }
    return null;
  });
}
function verifyDirectMedia(url, headers) {
  return __async(this, null, function* () {
    try {
      if (!url || !/^https?:\/\//i.test(url)) return null;
      if (SKIP_BTN_RE.test(url)) return null;
      const r = yield fetchT(url, {
        headers: Object.assign({}, HEADERS, headers || {}, { Range: "bytes=0-15" }),
        redirect: "follow"
      }, 5e3);
      if (r.status !== 200 && r.status !== 206) return null;
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      if (/text\/html|application\/json|text\/plain|application\/x-zip|application\/zip/.test(ct)) return null;
      const ab = yield r.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (!bytes.length) return null;
      if (bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4) return null;
      if (bytes[0] === 60 || bytes[0] === 123) return null;
      return { url: r.url || url, contentType: ct };
    } catch (e) {
      return null;
    }
  });
}
function searchMoviesDrive(mainUrl, info, mediaType) {
  return __async(this, null, function* () {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const imdbId = info.imdbId || "";
    if (imdbId) {
      try {
        const r = yield fetchT(`${mainUrl}/search.php?q=${encodeURIComponent(imdbId)}`, { headers: HEADERS }, 5e3);
        if (r.ok && String(r.headers.get("content-type") || "").includes("json")) {
          const j = yield r.json();
          const hits = j && Array.isArray(j.hits) ? j.hits : [];
          for (let i = 0; i < hits.length; i++) {
            const doc = hits[i] && hits[i].document;
            if (doc && doc.imdb_id === imdbId && doc.permalink) return doc;
          }
        }
      } catch (e) {
      }
    }
    const mainTitle = info.titles[0];
    if (!mainTitle) return null;
    try {
      const r = yield fetchT(`${mainUrl}/search.php?q=${encodeURIComponent(mainTitle)}`, { headers: HEADERS }, 5e3);
      if (!r.ok || !String(r.headers.get("content-type") || "").includes("json")) return null;
      const j = yield r.json();
      const hits = j && Array.isArray(j.hits) ? j.hits : [];
      let bestDoc = null;
      let bestScore = 0;
      for (let i = 0; i < hits.length; i++) {
        const doc = hits[i] && hits[i].document;
        if (!doc || !doc.permalink) continue;
        if (imdbId && doc.imdb_id && doc.imdb_id !== imdbId) continue;
        const rawTitle = String(doc.post_title || "");
        const postIsSeries = /\b(season\s*\d+|s\d{2}\s*e\d{2}|all\s+episodes?)\b/i.test(rawTitle);
        if (isSeries && !postIsSeries) continue;
        if (!isSeries && postIsSeries) continue;
        const stripped = stripPostTitle(rawTitle);
        let sim = 0;
        for (const t of info.titles) {
          const s = titleSimilarity(t, stripped);
          if (s > sim) sim = s;
        }
        if (sim < 0.85) continue;
        const postYear = extractYear(rawTitle);
        if (info.year && postYear && Math.abs(postYear - info.year) > 1) continue;
        let score = sim;
        if (info.year && postYear && postYear === info.year) score += 0.1;
        if (/\btamil\b/i.test(rawTitle)) score += 0.15;
        if (score > bestScore) {
          bestScore = score;
          bestDoc = doc;
        }
      }
      return bestDoc;
    } catch (e) {
      return null;
    }
  });
}
function extractMdrive(url) {
  return __async(this, null, function* () {
    try {
      const cleanUrl = normalizeHubCloud(url);
      const res = yield fetchT(cleanUrl, { headers: HEADERS, redirect: "follow" }, 6e3);
      if (!res.ok) return [];
      const html = yield res.text();
      if (cleanUrl.includes("search-recover.php")) {
        const qMatch = html.match(/const Q_INITIAL\s*=\s*"([^"]+)"/);
        const tokenMatch = html.match(/const FROM_AC_TOKEN\s*=\s*"([^"]+)"/);
        if (qMatch && tokenMatch) {
          const apiBase = cleanUrl.split("?")[0];
          const query = `api=search&q=${encodeURIComponent(qMatch[1])}&page=1&from_ac=${encodeURIComponent(tokenMatch[1])}`;
          const apiRes = yield fetchT(`${apiBase}?${query}`, {
            headers: Object.assign({}, HEADERS, { Accept: "application/json" })
          }, 6e3);
          if (apiRes.ok) {
            const data = yield apiRes.json();
            if (data && Array.isArray(data.hits)) {
              return data.hits.map((h) => h && h.url ? normalizeHubCloud(h.url) : "").filter(Boolean);
            }
          }
        }
        return [];
      }
      const $ = cheerio.load(html);
      const out = [];
      const seen = {};
      $("a[href]").each((_, el) => {
        const href = $(el).attr("href") || "";
        if (!/hubcloud|gdflix|gdlink/i.test(href)) return;
        const full = normalizeHubCloud(resolveAbs(res.url || cleanUrl, href));
        if (!seen[full]) {
          seen[full] = true;
          out.push(full);
        }
      });
      return out;
    } catch (e) {
      return [];
    }
  });
}
function hubCloudExtractor(url, referer) {
  return __async(this, null, function* () {
    try {
      let currentUrl = normalizeHubCloud(url);
      const pageRes = yield fetchT(currentUrl, {
        headers: Object.assign({}, HEADERS, { Referer: referer || FALLBACK_DOMAIN + "/" }),
        redirect: "follow"
      }, 6e3);
      if (!pageRes.ok) return [];
      let pageData = yield pageRes.text();
      currentUrl = pageRes.url || currentUrl;
      if (!currentUrl.includes("hubcloud.php")) {
        const $first = cheerio.load(pageData);
        let nextHref = $first("#download").attr("href") || "";
        if (!nextHref) {
          const m = pageData.match(/var url = '([^']*)'/) || pageData.match(/["'](https?:\/\/[^"']*hubcloud\.php[^"']*)["']/i);
          if (m) nextHref = m[1];
        }
        if (!nextHref) return [];
        const finalUrl = resolveAbs(currentUrl, decodeEntities(nextHref));
        const secondRes = yield fetchT(finalUrl, {
          headers: Object.assign({}, HEADERS, { Referer: currentUrl }),
          redirect: "follow"
        }, 6e3);
        if (!secondRes.ok) return [];
        pageData = yield secondRes.text();
      }
      const $ = cheerio.load(pageData);
      const size = $("i#size").text().trim();
      const header = $("div.card-header").text().trim();
      const quality = extractQuality(header);
      const candidates = [];
      const seen = {};
      $("a.btn").each((_, el) => {
        let link = decodeEntities($(el).attr("href") || "").trim();
        const text = $(el).text().trim();
        if (!link || link.startsWith("#") || !/^https?:\/\//i.test(link)) return;
        if (SKIP_BTN_RE.test(link) || SKIP_BTN_RE.test(text)) return;
        if (link.includes("pixeldrain.com/u/")) {
          link = link.replace("pixeldrain.com/u/", "pixeldrain.com/api/file/");
        }
        if (seen[link]) return;
        seen[link] = true;
        let label = "HubCloud";
        const tl = text.toLowerCase();
        if (link.includes("r2.dev") || link.includes("cloudflarestorage")) label = "Direct R2";
        else if (link.includes("workers.dev")) label = "ZipDisk Server";
        else if (link.includes("pixeldrain")) label = "PixelServer";
        else if (tl.includes("fsl server") || tl.includes("download file")) label = "HubCloud FSL";
        else if (tl.includes("s3 server")) label = "HubCloud S3";
        else if (tl.includes("fslv2")) label = "HubCloud FSLv2";
        candidates.push({ name: label, quality, url: link, size, realFilename: header });
      });
      if (!candidates.length) return [];
      const checked = yield Promise.all(
        candidates.slice(0, 3).map((c) => __async(null, null, function* () {
          const ok = yield verifyDirectMedia(c.url);
          return ok ? Object.assign({}, c, { url: ok.url }) : null;
        }))
      );
      return checked.filter(Boolean);
    } catch (e) {
      return [];
    }
  });
}
function gdFlixExtractor(url, referer) {
  return __async(this, null, function* () {
    try {
      const res = yield fetchT(url, {
        headers: Object.assign({}, HEADERS, { Referer: referer || FALLBACK_DOMAIN + "/" }),
        redirect: "follow"
      }, 6e3);
      if (!res.ok) return [];
      const filePageUrl = res.url || url;
      const html = yield res.text();
      const $ = cheerio.load(html);
      const header = $("h5").first().text().trim() || $("title").text().replace(/\s*[-|].*$/, "").trim();
      const sizeText = $(".list-group-item").text() || html.slice(0, 4e3);
      const size = extractSize(sizeText);
      const quality = extractQuality(header);
      const cloudMatch = html.match(/href="((?:https?:\/\/[^"]*)?\/cloud\/[^"]+)"/i);
      if (!cloudMatch) return [];
      const cloudUrl = resolveAbs(filePageUrl, decodeEntities(cloudMatch[1]));
      const cloudRes = yield fetchT(cloudUrl, {
        headers: Object.assign({}, HEADERS, { Referer: filePageUrl }),
        redirect: "follow"
      }, 6e3);
      if (!cloudRes.ok) return [];
      const cloudHtml = yield cloudRes.text();
      const candidates = [];
      const seen = {};
      const aRe = /href="(https?:\/\/[^"]+)"/gi;
      let m;
      while (m = aRe.exec(cloudHtml)) {
        const link = decodeEntities(m[1]).trim();
        if (seen[link] || SKIP_BTN_RE.test(link)) continue;
        if (!/(?:workers\.dev|r2\.cloudflarestorage\.com|\.r2\.dev|googleusercontent\.com|pixeldrain\.com\/api\/file)/i.test(link)) {
          continue;
        }
        seen[link] = true;
        candidates.push({ name: "GDFlix Direct", quality, url: link, size, realFilename: header });
      }
      if (!candidates.length) return [];
      const checked = yield Promise.all(
        candidates.slice(0, 3).map((c) => __async(null, null, function* () {
          const ok = yield verifyDirectMedia(c.url);
          return ok ? Object.assign({}, c, { url: ok.url }) : null;
        }))
      );
      return checked.filter(Boolean);
    } catch (e) {
      return [];
    }
  });
}
function loadExtractor(url, referer) {
  return __async(this, null, function* () {
    const host = hostnameOf(url);
    if (host.includes("hubcloud")) return hubCloudExtractor(url, referer);
    if (host.includes("gdflix") || host.includes("gdlink")) return gdFlixExtractor(url, referer);
    return [];
  });
}
function formatStream(s, info, postTitle, mediaType, seasonNum, episodeNum) {
  const isSeries = mediaType === "tv" || mediaType === "series";
  const label = info.titles[0] + (info.year ? ` (${info.year})` : "") + (isSeries ? ` - S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}` : "");
  const q = s.quality || "1080p";
  const fn = s.realFilename || postTitle || label;
  const audio = extractAudioInfo(`${fn} ${postTitle || ""}`);
  const type = /\.mkv(?:$|[?#])/i.test(s.url) ? "mkv" : "mp4";
  const fmt = type.toUpperCase();
  const desc = [
    `\u{1F3AC} ${label}`,
    `\u{1F39E}\uFE0F ${q} \u2022 ${fmt}`,
    s.size ? `\u{1F4E6} ${s.size}` : "",
    audio ? `\u{1F3A7} Audio: ${audio}` : "",
    `\u26A1 Source: MoviesDrive \u2022 ${s.name}`
  ].filter(Boolean).join("\n");
  return {
    name: `MoviesDrive [${s.name}] (${q})`,
    title: fn,
    description: desc,
    url: s.url,
    quality: q,
    size: s.size || "",
    provider: "moviesdrive",
    type
  };
}
function getStreams(tmdbId, mediaType, seasonNum = 1, episodeNum = 1) {
  return __async(this, null, function* () {
    try {
      const isSeries = mediaType === "tv" || mediaType === "series";
      const info = yield fetchTmdb(tmdbId, mediaType);
      if (!info || !info.titles.length) return [];
      const mainUrl = yield getMainUrl();
      const match = yield searchMoviesDrive(mainUrl, info, mediaType);
      if (!match) return [];
      const href = resolveAbs(mainUrl + "/", match.permalink);
      const pageRes = yield fetchT(href, { headers: HEADERS, redirect: "follow" }, 6e3);
      if (!pageRes.ok) return [];
      const pageHtml = yield pageRes.text();
      const $ = cheerio.load(pageHtml);
      const out = [];
      const seenUrls = {};
      const addStream = (s) => {
        if (!s || !s.url || seenUrls[s.url]) return;
        seenUrls[s.url] = true;
        out.push(formatStream(s, info, match.post_title, mediaType, seasonNum, episodeNum));
      };
      if (!isSeries) {
        const qEntries = [];
        const seenPage = {};
        $("h5 > a, p > a.btn, a[href*='search-recover'], a[href*='hubcloud'], a[href*='gdflix']").each((_, el) => {
          const u = $(el).attr("href") || "";
          if (!u || seenPage[u]) return;
          const full = resolveAbs(href, decodeEntities(u));
          if (!/^https?:\/\//i.test(full)) return;
          seenPage[u] = true;
          const text = ($(el).text().trim() + " " + $(el).closest("p").prev("h5").text().trim()).trim();
          const q = extractQuality(text);
          const isHuge = /60\s*fps|remux/i.test(text);
          qEntries.push({ url: full, q, rank: QUALITY_RANK[q] || 3, isHuge });
        });
        qEntries.sort((a, b) => a.isHuge - b.isHuge || b.rank - a.rank);
        const topEntries = qEntries.slice(0, 3);
        const mirrorGroups = yield Promise.all(
          topEntries.map(
            (entry) => extractMdrive(entry.url).then((ms) => ms.map((m) => ({ m, ref: entry.url }))).catch(() => [])
          )
        );
        const uniqueMirrors = [];
        const seenM = {};
        for (const grp of mirrorGroups) {
          for (const item of grp) {
            if (!item.m || seenM[item.m]) continue;
            seenM[item.m] = true;
            uniqueMirrors.push(item);
          }
        }
        const results = yield Promise.allSettled(
          uniqueMirrors.slice(0, 6).map(({ m, ref }) => loadExtractor(m, ref))
        );
        for (const r of results) {
          if (r.status === "fulfilled" && Array.isArray(r.value)) {
            for (const s of r.value) addStream(s);
          }
        }
      } else {
        const stag = `Season ${seasonNum}`;
        const sep = `Ep${String(episodeNum).padStart(2, "0")}|Ep${episodeNum}`;
        const entries = $("h5").filter((_, el) => new RegExp(stag, "i").test($(el).text()));
        for (const entry of entries.get()) {
          const nextHref = $(entry).next().find("a").attr("href");
          if (!nextHref) continue;
          const epPageRes = yield fetchT(resolveAbs(href, nextHref), { headers: HEADERS }, 6e3);
          if (!epPageRes.ok) continue;
          const $ep = cheerio.load(yield epPageRes.text());
          const epEntries = $ep("h5").filter((_, el) => new RegExp(sep, "i").test($ep(el).text()));
          for (const epEntry of epEntries.get()) {
            const links = [
              $ep(epEntry).next().find("a").attr("href"),
              $ep(epEntry).next().next().find("a").attr("href")
            ].filter(Boolean).map((u) => resolveAbs(nextHref, decodeEntities(u)));
            const results = yield Promise.allSettled(links.map((l) => loadExtractor(l, nextHref)));
            for (const r of results) {
              if (r.status === "fulfilled" && Array.isArray(r.value)) {
                for (const s of r.value) addStream(s);
              }
            }
            if (out.length >= 4) break;
          }
          if (out.length >= 4) break;
        }
      }
      out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
      return out;
    } catch (e) {
      return [];
    }
  });
}
module.exports = { name: "moviesdrive", getStreams };
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}
