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
const BASE_URL = "https://site9.ssrmovies.page";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
const OVERALL_DEADLINE_MS = 22e3;
const MIN_VIDEO_BYTES = 10 * 1024 * 1024;
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
const SKIP_BTN_RE = /hubcloud\.[^/]+\/drive\/admin|hubcloud\.fans|t\.me|telegram|\/tg\/go|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|\/drive\/zd\/|\btbox\b|zipdisk|\.zip(?:$|[?#])|pixeldrain\.dev\/u\/negn6f|pixel\.hubcloud\.ist|jsdelivr|cdnjs|one\.one\.one\.one|tinyurl|google\.com\/search|play4u|snvhost|gamerxyt\.com/i;
const BAD_CT_RE = /text\/html|text\/css|application\/json|text\/plain|javascript|application\/(?:x-)?zip|application\/x-rar|application\/xml|text\/xml|image\//i;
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
const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase().replace(/[-_:]/g, " ").replace(/[^a-z0-9\s]/g, "").replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r]).replace(/\s+/g, " ").trim();
}
function stripReleaseTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:v\d+|uncut|dual\s*audio|multi\s*audio|hindi|tamil|telugu|malayalam|kannada|english|480p|720p|1080p|2160p|4k|web-?dl|webrip|bluray|hq\s*hdtc|hdtc|hdrip|cleaned|x264|x265|hevc|esubs?|season\s*\d+|s0?\d+)\b[\s\S]*/i, "");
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
function hasTamilMeta(fullTitle, contentHtml) {
  if (/\btamil\b/i.test(fullTitle)) return true;
  if (/\[[^\]]*\btam\b[^\]]*\]/i.test(fullTitle)) return true;
  const plain = String(contentHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/\b(?:language|audio)s?\s*[:\-]?[\s\S]{0,140}\btamil\b/i.test(plain)) return true;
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
  const t = String(title || "") + " " + String(contentHtml || "").replace(/<[^>]+>/g, " ").slice(0, 800);
  const langs = [];
  if (/\btamil\b|\btam\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b|\bhin\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b|\btel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b|\bmal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b|\bkan\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b|\beng\b/i.test(t)) langs.push("English");
  return langs.length ? langs.join(" + ") : "Tamil";
}
function searchPosts(info) {
  return __async(this, null, function* () {
    const mainTitle = info.titles[0];
    const qClean = String(mainTitle || "").replace(/['’]/g, "").trim();
    const queries = [];
    if (qClean) queries.push(qClean);
    const head = qClean.split(/[:\-–(]/)[0].trim();
    if (head && head.toLowerCase() !== qClean.toLowerCase() && head.length >= 3) {
      queries.push(head);
    } else if (info.year && qClean.split(/\s+/).length === 1 && qClean.length <= 5) {
      queries.push(`${qClean} ${info.year}`);
    }
    const responses = yield Promise.all(
      queries.slice(0, 2).map(
        (q) => getJson(
          `${BASE_URL}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&search_columns=post_title&per_page=25&_fields=id,link,title,content`,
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
        if (/\b(season\s*\d+|s0?\d+|ep\s*\d+|complete\s*series|zip)\b/i.test(fullTitle)) continue;
        if (!/\b(tamil|tam)\b|\bdual\s*audio\b|\bmulti[\s-]*audio\b/i.test(fullTitle)) continue;
        const base = stripReleaseTitle(fullTitle);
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
        if (bestSim < 0.78) continue;
        const years = extractYears(fullTitle);
        let yearScore = 0;
        if (info.year && years.length) {
          const minDiff = Math.min(...years.map((y) => Math.abs(y - info.year)));
          if (minDiff === 0) yearScore = 0.25;
          else if (minDiff === 1) yearScore = 0.05;
          else continue;
        }
        let bonus = 0;
        if (/\btamil\b/i.test(fullTitle)) bonus += 0.2;
        if (/\b(cleaned|hdts|hdtc|dvdscr|cam|predvd)\b/i.test(fullTitle)) bonus -= 0.25;
        candidates.push({
          id: p.id,
          link: p.link,
          title: fullTitle,
          content: p.content && p.content.rendered || "",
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
function parseLinkszillaLinks(html) {
  const items = [];
  const seen = {};
  const re = /<a[^>]+href="(https?:\/\/[^"]*linkszilla\.[^"]+)"[^>]*>([\s\S]{0,180}?)<\/a>/gi;
  let m;
  while (m = re.exec(html)) {
    const url = decodeEntities(m[1]).trim();
    if (!url || seen[url]) continue;
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const before = decodeEntities(html.slice(Math.max(0, m.index - 140), m.index).replace(/<[^>]+>/g, " ")).trim();
    if (/\b(zip|pack|ep\s*0?\d+\s*-\s*0?\d+)\b/i.test(text) || /\bzip\b/i.test(before.slice(-80))) continue;
    seen[url] = true;
    items.push({
      url,
      label: text || before.slice(-80),
      quality: extractQuality(text || before),
      size: extractSize(text || before),
      hevc: /\b(hevc|x265|h\.?265)\b/i.test(text)
    });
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
          const srv = pdM ? "PixelDrain" : /fslv2/i.test(text) ? "FSLv2 R2" : /fsl/i.test(text) ? "FSL R2" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
          const rank = /fsl/i.test(srv) ? 4 : pdM ? 3 : /10gbps/i.test(srv) ? 2 : 1;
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
function resolveVault(item, postUrl) {
  return __async(this, null, function* () {
    try {
      const page = yield getText(item.url, { Referer: postUrl }, 7500);
      const hcM = page.text.match(/https?:\/\/[^"'\s<>]*hubcloud\.[^"'\s<>]+/i);
      if (hcM) {
        const links = yield resolveHubCloud(decodeEntities(hcM[0]).trim(), page.url);
        if (links.length) return links.map((l) => Object.assign({}, l, { item }));
      }
      const gdM = page.text.match(/https?:\/\/[^"'\s<>]*(?:gdflix|gdlink)\.[^"'\s<>]+/i);
      if (gdM) {
        const links = yield resolveGdflixPixelDrain(decodeEntities(gdM[0]).trim(), page.url);
        if (links.length) return links.map((l) => Object.assign({}, l, { item }));
      }
      return [];
    } catch (e) {
      return [];
    }
  });
}
function formatStream(entry, displayTitle, audioInfo) {
  const item = entry.item;
  const metaText = `${entry.filename || ""} ${item.label || ""}`;
  const quality = item.quality !== "HD" ? item.quality : extractQuality(entry.filename);
  const size = item.size || extractSize(entry.filename) || entry.detectedSize || "";
  const codec = /hevc|x265|h\.?265/i.test(metaText) ? "HEVC" : "x264";
  const fmt = /\.mp4(\?|$)/i.test(entry.url) || /\.mp4$/i.test(entry.filename || "") ? "mp4" : "mkv";
  const qLabel = quality === "2160p" ? "4K" : quality;
  return {
    name: `SSRMovies [${entry.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `${qLabel} \u2022 ${codec} \u2022 ${fmt.toUpperCase()}`,
      `Source: SSRMovies \u2022 ${entry.server}`,
      size ? `\u{1F4BE} ${size}` : "",
      `\u{1F3A7} Audio: ${audioInfo}`
    ].filter(Boolean).join("\n"),
    url: entry.url,
    quality: qLabel,
    size: size || void 0,
    headers: {},
    subtitles: [],
    provider: "ssrmovies",
    type: fmt
  };
}
function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  return __async(this, null, function* () {
    if (mediaType && mediaType !== "movie") return [];
    try {
      const d = yield tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
      if (!d) return [];
      const info = {
        titles: [d.title, d.original_title].filter(Boolean),
        year: parseInt(String(d.release_date || "").slice(0, 4), 10) || null
      };
      if (!info.titles.length) return [];
      const candidates = yield searchPosts(info);
      if (!candidates.length) return [];
      const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "");
      for (const cand of candidates) {
        const contentHtml = yield fetchPostContent(cand);
        if (!contentHtml) continue;
        if (!hasTamilMeta(cand.title, contentHtml)) continue;
        const links = parseLinkszillaLinks(contentHtml);
        if (!links.length) continue;
        const audioInfo = extractAudioInfo(cand.title, contentHtml);
        const resolvedLists = yield Promise.all(
          links.map(
            (item) => resolveVault(item, cand.link).then(
              (list) => list.map((entry) => {
                const s = formatStream(entry, displayTitle, audioInfo);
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
module.exports = { name: "ssrmovies", getStreams };
