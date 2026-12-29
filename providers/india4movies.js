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
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://go.india4movies.cloud";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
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
const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
const NOISE = /\b(hd|hq|cam|camrip|hdtc|hdrip|dvdscr|dvdrip|predvd|webrip|web|dl|tc|ts|4k|2160p|1080p|720p|480p|360p|tamil|telugu|malayalam|hindi|kannada|english|multi|audio|dual|dubbed|full|movie|movies|download|watch|online|org|original|esub|esubs|hc|rip|brrip|bluray|uncut|hevc|x264|x265|dd5|dd2|dd|1|0)\b/gi;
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
const QUALITY_RANK = { "2160p": 7, "4K": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, HD: 3 };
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
      kind: "mkv"
    }];
  });
}
function resolveFull4Drive(item) {
  return __async(this, null, function* () {
    const { text } = yield getText(item.url, { Referer: BASE_URL + "/" });
    const hcM = text.match(/https?:\/\/[^"'\s<>]*hubcloud\.[a-z]+\/drive\/[^"'\s<>]+/i);
    if (!hcM) return [];
    const hcRes = yield getText(decodeEntities(hcM[0]), { Referer: originOf(item.url) + "/" });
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
          return [{ url: c.url, quality: item.quality, size: item.size, host: c.host, kind: "mkv" }];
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
      const fmt = (s) => ({
        name: `India4Movies [${s.host}] (${s.quality})`,
        title: post.title,
        description: [
          `\u{1F3AC} ${post.title}`,
          `\u{1F39E}\uFE0F ${s.quality} \u2022 MKV${s.size ? ` \u2022 ${s.size}` : ""}`,
          `\u26A1 Source: India4Movies \u2022 ${s.host}`,
          `\u{1F3A7} Audio: ${audio}`
        ].join("\n"),
        url: s.url,
        quality: `${s.quality} \u2022 MKV \u2022 ${s.host}
${s.size ? `\u{1F4E6} ${s.size} \u2022 ` : ""}\u{1F3A7} ${audio}`,
        size: s.size || void 0,
        headers: {},
        subtitles: [],
        provider: "india4movies",
        type: s.kind || "mkv"
      });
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
const OVERALL_DEADLINE_MS = 25e3;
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
