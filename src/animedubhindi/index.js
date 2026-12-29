/**
 * animedubhindi.js
 *
 * Nuvio provider for animedubhindi.one (Multi-audio Tamil/Hindi/Telugu/English/Japanese anime movies & TV).
 * Exports: { name, getStreams }
 *
 * Flow: TMDB movie/tv -> WP REST title search (search_columns=post_title) -> strict title+season+Tamil filter
 *       -> new.adhlinks.com/(episode|movie)/... -> hubcloud.mov/drive/<id> -> gamerxyt hubcloud.php
 *       (with ungated GDFlix /file/ PixelDrain fallback) -> verified MKV/MP4/AVI/TS streams.
 */

const { extractUrlFilename, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://www.animedubhindi.one";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const OVERALL_DEADLINE_MS = 22000;
const MIN_VIDEO_BYTES = 5 * 1024 * 1024;
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
const SKIP_BTN_RE = /hubcloud\.[^/]+\/drive\/admin|hubcloud\.fans|t\.me|telegram|\/tg\/go|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|\/drive\/zd\/|\btbox\b|zipdisk|\.zip(?:$|[?#])|pixeldrain\.dev\/u\/negn6f|pixel\.hubcloud\.ist|jsdelivr|cdnjs|one\.one\.one\.one|tinyurl|google\.com\/search|play4u|snvhost|gamerxyt\.com/i;
const BAD_CT_RE = /text\/html|text\/css|application\/json|text\/plain|javascript|application\/(?:x-)?zip|application\/x-rar|application\/xml|text\/xml|image\//i;

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7500);
    fetch(url, options).then(
      (r) => { clearTimeout(timer); resolve(r); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#8217;|&#8216;|&#0?39;/g, "'")
    .replace(/&quot;|&#8220;|&#8221;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function normalizeHubCloud(url) {
  return String(url || "").replace(/hubcloud\.(ink|dad|cx|lol|top|rocks|site|buzz|ist|one|foo)/gi, "hubcloud.mov");
}

async function tmdbFetch(pathAndQuery) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetchT(base + pathAndQuery, { headers: HEADERS }, 5000);
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

async function getText(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}) }, ms || 8000);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return { text: await res.text(), url: res.url || url };
}

async function getJson(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 8500);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}

// ── Title normalization & strict matching ────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[-_:]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}

function stripAnimeTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/^\s*download\s+/i, "");
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:season\s*\d+|s0?\d+|hindi|tamil|telugu|malayalam|kannada|english|japanese|multi\s*audio|dual\s*audio|dubbed|episodes?|movie|all\s*ep|bluray|web-?dl|1080p|720p|480p|download)\b[\s\S]*/i, "");
  return t.replace(/[\[\]()|]/g, " ").replace(/\s+/g, " ").trim();
}

function extractYears(s) {
  const years = [];
  const re = /\b((?:19|20)\d{2})\b/g;
  let m;
  while ((m = re.exec(String(s || "")))) years.push(+m[1]);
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
  return (overlap * 2) / (setA.size + setB.size);
}

function extractPostSeason(title) {
  const m = String(title || "").match(/\b(?:season|s)\s*0?(\d+)\b/i);
  return m ? parseInt(m[1], 10) : null;
}

function hasTamilMeta(fullTitle, contentHtml) {
  if (/\btamil\b/i.test(fullTitle)) return true;
  const plain = String(contentHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/\b(?:language|audio)s?\s*[:\-]?[\s\S]{0,160}\btamil\b/i.test(plain)) return true;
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
  const t = String(title || "") + " " + String(contentHtml || "").replace(/<[^>]+>/g, " ").slice(0, 700);
  const langs = [];
  if (/\btamil\b|\btam\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b|\bhin\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b|\btel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b|\bmal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b|\bkan\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b|\beng\b/i.test(t)) langs.push("English");
  if (/\bjapanese\b|\bjap\b/i.test(t)) langs.push("Japanese");
  return langs.length ? langs.join(" + ") : "Tamil";
}

async function searchPosts(info, isSeries, season) {
  const mainTitle = info.titles[0];
  const qClean = String(mainTitle || "").replace(/['’]/g, "").trim();
  const head = qClean.split(/[:\-–(]/)[0].trim();
  const targetSeason = Number(season) || 1;
  const queries = [];
  if (isSeries) {
    // Use head when title has punctuation/apostrophe (e.g. "Frieren: Beyond Journey's End")
    const sBase = (head && head.length >= 4 && /[:\-–('’]/.test(mainTitle)) ? head : qClean;
    queries.push(`${sBase} Season ${targetSeason}`);
    if (sBase.toLowerCase() !== qClean.toLowerCase()) queries.push(sBase);
    else queries.push(qClean);
  } else {
    queries.push(qClean);
    if (head && head.toLowerCase() !== qClean.toLowerCase() && head.length >= 3) {
      queries.push(head);
    }
  }

  const responses = await Promise.all(
    queries.slice(0, 2).map((q) =>
      getJson(
        `${BASE_URL}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&search_columns=post_title&per_page=30&_fields=id,link,title,content`,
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
      const fullTitle = decodeEntities((p.title && p.title.rendered) || "").replace(/\s+/g, " ").trim();
      if (!fullTitle) continue;

      const hasTamilTitle = /\btamil\b/i.test(fullTitle);
      const isMultiCandidate = /\bmulti[\s-]*audio\b/i.test(fullTitle);
      // Pre-filter: reject Hindi-only anime posts immediately
      if (!hasTamilTitle && !isMultiCandidate) continue;

      const postSeason = extractPostSeason(fullTitle);
      if (isSeries) {
        if (/\bmovie\b/i.test(fullTitle) && postSeason === null && !/\bepisode/i.test(fullTitle)) continue;
        if (postSeason !== null && postSeason !== targetSeason) continue;
        if (postSeason === null && targetSeason > 1) continue;
      } else {
        if (postSeason !== null) continue;
      }

      const base = stripAnimeTitle(fullTitle);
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
      if (bestSim < 0.75) continue;

      const years = extractYears(fullTitle);
      let yearScore = 0;
      if (!isSeries && info.year && years.length) {
        const minDiff = Math.min(...years.map((y) => Math.abs(y - info.year)));
        if (minDiff === 0) yearScore = 0.25;
        else if (minDiff === 1) yearScore = 0.05;
        else continue;
      }

      let bonus = 0;
      if (hasTamilTitle) bonus += 0.2;
      if (isSeries && postSeason !== null && postSeason === targetSeason) bonus += 0.2;

      candidates.push({
        id: p.id,
        link: p.link,
        title: fullTitle,
        content: (p.content && p.content.rendered) || "",
        hasTamilTitle,
        score: bestSim + yearScore + bonus,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 2);
}

async function fetchPostContent(cand) {
  if (cand && cand.content) return cand.content;
  try {
    const j = await getJson(`${BASE_URL}/wp-json/wp/v2/posts/${cand.id}?_fields=content`, { Referer: BASE_URL + "/" }, 7500);
    if (j && j.content && j.content.rendered) return j.content.rendered;
  } catch (e) {}
  try {
    const p = await getText(cand.link, { Referer: BASE_URL + "/" }, 8000);
    return p.text;
  } catch (e) {
    return "";
  }
}

function parseAdhlinksItems(html, isSeries, episode) {
  let slice = html;
  if (isSeries && episode) {
    const epHeadings = [];
    const hRe = /<h[234][^>]*>[\s\S]{0,80}?\bEpisode\s*:?\s*0*(\d+)\b/gi;
    let hm;
    while ((hm = hRe.exec(html))) {
      epHeadings.push({ idx: hm.index, ep: parseInt(hm[1], 10) });
    }
    if (epHeadings.length) {
      const target = epHeadings.findIndex((e) => e.ep === Number(episode));
      if (target < 0) return [];
      const start = epHeadings[target].idx;
      const end = target + 1 < epHeadings.length ? epHeadings[target + 1].idx : html.length;
      slice = html.slice(start, end);
    } else {
      return [];
    }
  }

  // Collect all GDFlix links in this slice so each HubCloud link can fall back to the nearest/matching GDFlix link
  const gds = [];
  const gdRe = /https?:\/\/[^"'\s<>]*(?:gdflix|gdlink)\.[^"'\s<>]+/gi;
  let gm;
  while ((gm = gdRe.exec(slice))) {
    const url = decodeEntities(gm[0]).trim();
    if (!url) continue;
    const before = decodeEntities(slice.slice(Math.max(0, gm.index - 220), gm.index).replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    gds.push({
      url,
      idx: gm.index,
      label: before.slice(-100),
      quality: extractQuality(before),
      size: extractSize(before),
      hevc: /\b(hevc|x265|h\.?265)\b/i.test(before),
    });
  }

  const items = [];
  const seen = {};
  const hcRe = /https?:\/\/[^"'\s<>]*hubcloud\.[^"'\s<>]+/gi;
  let m;
  while ((m = hcRe.exec(slice))) {
    const url = decodeEntities(m[0]).trim();
    if (!url || seen[url]) continue;
    seen[url] = true;
    const before = decodeEntities(slice.slice(Math.max(0, m.index - 220), m.index).replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    const quality = extractQuality(before);
    // Pair nearest GDFlix link after this HubCloud button (within 600 chars) or matching quality
    let pairGd = gds.find((g) => g.idx > m.index && g.idx - m.index < 600);
    if (!pairGd && quality !== "HD") {
      pairGd = gds.find((g) => g.quality === quality);
    }
    items.push({
      hcUrl: url,
      gdUrl: pairGd ? pairGd.url : "",
      label: before.slice(-100),
      quality,
      size: extractSize(before),
      hevc: /\b(hevc|x265|h\.?265)\b/i.test(before),
    });
  }

  // If no HubCloud links were present in this slice, still try GDFlix PixelDrain links directly
  if (!items.length && gds.length) {
    const seenG = {};
    for (const g of gds) {
      if (seenG[g.url]) continue;
      seenG[g.url] = true;
      items.push({
        hcUrl: "",
        gdUrl: g.url,
        label: g.label,
        quality: g.quality,
        size: g.size,
        hevc: g.hevc,
      });
    }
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

async function verifyVideoUrl(url, minBytes) {
  const min = minBytes || MIN_VIDEO_BYTES;
  try {
    const r = await fetchT(url, {
      headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
      redirect: "follow",
    }, 5000);
    if (r.status !== 200 && r.status !== 206) return null;
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    if (BAD_CT_RE.test(ct)) return null;
    const cr = r.headers.get("content-range") || "";
    const totalM = cr.match(/\/(\d+)$/);
    const sizeBytes = totalM ? parseInt(totalM[1], 10) : parseInt(r.headers.get("content-length") || "0", 10);
    if (sizeBytes > 0 && sizeBytes < min) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    const isMkv = b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    const isMp4 = b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
    const isAvi = b.length >= 4 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46;
    const isTs = b.length >= 1 && b[0] === 0x47;
    if (!isMkv && !isMp4 && !isAvi && !isTs) return null;
    return {
      url: r.url || url,
      detectedSize: sizeBytes > min ? formatBytes(sizeBytes) : "",
    };
  } catch (e) {
    return null;
  }
}

async function resolveHubCloud(hcUrl, referer) {
  try {
    const hcPage = await getText(normalizeHubCloud(hcUrl), { Referer: referer || BASE_URL + "/" }, 8000);
    const titleM = hcPage.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const headerM = hcPage.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const filename = decodeEntities(((headerM && headerM[1]) || (titleM && titleM[1]) || "").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();

    const genM =
      hcPage.text.match(/["'](https?:\/\/[^"']*hubcloud\.php[^"']*)["']/i) ||
      hcPage.text.match(/id="download"[^>]*href="(https?:\/\/[^"]+)"/i) ||
      hcPage.text.match(/href="(https?:\/\/[^"]*gamerxyt\.[^"]+)"/i);
    if (!genM) return [];

    const genUrl = decodeEntities(genM[1]).trim();
    const gPage = await getText(genUrl, { Referer: hcPage.url }, 8000);

    const candidates = [];
    const seen = {};
    const aRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{0,180}?)<\/a>/gi;
    let am;
    while ((am = aRe.exec(gPage.text))) {
      let url = decodeEntities(am[1]).trim();
      const text = decodeEntities(am[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (!url || SKIP_BTN_RE.test(url) || SKIP_BTN_RE.test(text)) continue;

      const pdM = url.match(/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
      if (pdM) {
        if (pdM[1] === "negn6f") continue;
        url = "https://pixeldrain.com/api/file/" + pdM[1];
      }
      if (seen[url]) continue;

      if (pdM ||
          /r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|pub-/i.test(url) ||
          /fsl|10gbps|direct\s*download|download\s*file|pixelserver/i.test(text)) {
        seen[url] = true;
        const srv = pdM ? "PixelDrain" : /fslv2/i.test(text) ? "FSLv2 R2" : /fsl/i.test(text) ? "FSL R2" : /workers\.dev/i.test(url) ? "Workers" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
        const rank = /fsl/i.test(srv) ? 4 : pdM ? 3 : /workers|10gbps/i.test(srv) ? 2 : 1;
        candidates.push({ url, server: srv, rank });
      }
    }
    candidates.sort((a, b) => b.rank - a.rank);

    const verified = await Promise.all(
      candidates.slice(0, 3).map(async (c) => {
        const ok = await verifyVideoUrl(c.url, MIN_VIDEO_BYTES);
        if (!ok) return null;
        return {
          url: ok.url,
          server: c.server,
          filename,
          detectedSize: ok.detectedSize,
        };
      })
    );
    return verified.filter(Boolean).slice(0, 2);
  } catch (e) {
    return [];
  }
}

async function resolveGdflixPixelDrain(gdUrl, referer) {
  try {
    const page = await getText(gdUrl, { Referer: referer || BASE_URL + "/" }, 7000);
    const h5M = page.text.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
    const titleM = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const filename = decodeEntities(((h5M && h5M[1]) || (titleM && titleM[1]) || "").replace(/<[^>]+>/g, " "))
      .replace(/^\s*GDFlix\s*\|\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();

    let r2Url = "";
    const r2M = page.text.match(/https?:\/\/pub-[^"'\s<>]+\.r2\.dev\/[^"'\s<>]+/i);
    if (r2M) r2Url = decodeEntities(r2M[0]).trim();

    const pdM = page.text.match(/https?:\/\/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
    const pdUrl = pdM && pdM[1] !== "negn6f" ? "https://pixeldrain.com/api/file/" + pdM[1] : "";

    if (!r2Url && !pdUrl) return [];
    const [r2Ok, pdOk] = await Promise.all([
      r2Url ? verifyVideoUrl(r2Url, MIN_VIDEO_BYTES) : Promise.resolve(null),
      pdUrl ? verifyVideoUrl(pdUrl, MIN_VIDEO_BYTES) : Promise.resolve(null),
    ]);

    const out = [];
    if (r2Ok) {
      out.push({
        url: r2Ok.url,
        server: "GDFlix R2",
        filename,
        detectedSize: r2Ok.detectedSize,
      });
    }
    if (pdOk) {
      out.push({
        url: pdOk.url,
        server: "PixelDrain",
        filename,
        detectedSize: pdOk.detectedSize,
      });
    }
    return out;
  } catch (e) {
    return [];
  }
}

async function resolveAdhItem(item, adhPageUrl) {
  if (item.hcUrl) {
    const links = await resolveHubCloud(item.hcUrl, adhPageUrl);
    if (links.length) return links;
  }
  if (item.gdUrl) {
    return await resolveGdflixPixelDrain(item.gdUrl, adhPageUrl);
  }
  return [];
}

function formatStream(entry, item, displayTitle, audioInfo) {
  const resolvedFn = entry.filename || extractUrlFilename(entry.url) || "";
  const releaseMeta = [resolvedFn, item.label].filter(Boolean).join(" ");
  const fnQuality = extractQuality(resolvedFn);
  const quality = item.quality !== "HD" ? item.quality : fnQuality;
  const size = item.size || extractSize(resolvedFn) || entry.detectedSize || "";
  const fmt = /\.mp4(\?|$)/i.test(entry.url) || /\.mp4$/i.test(resolvedFn) ? "mp4" : "mkv";
  const qLabel = quality === "2160p" ? "4K" : quality;
  const specs = parseMediaSpecs(releaseMeta, { container: fmt.toUpperCase(), quality: qLabel });

  return {
    name: `AnimeDubHindi [${entry.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `🎞️ ${specs.video.join(" • ")}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      `Source: AnimeDubHindi • ${entry.server}`,
      size ? `💾 ${size}` : "",
      `🎧 Audio: ${audioInfo}`,
    ].filter(Boolean).join("\n"),
    url: entry.url,
    quality: qLabel,
    size: size || undefined,
    filename: resolvedFn || undefined,
    releaseMeta: releaseMeta || undefined,
    headers: {},
    subtitles: [],
    provider: "animedubhindi",
    type: fmt,
  };
}

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  try {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const ep = isSeries ? "tv" : "movie";
    const d = await tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];

    const info = {
      titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
      year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null,
    };
    if (!info.titles.length) return [];

    const candidates = await searchPosts(info, isSeries, season);
    if (!candidates.length) return [];

    const displayTitle =
      info.titles[0] +
      (info.year && !isSeries ? ` (${info.year})` : "") +
      (isSeries && season && episode
        ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
        : "");

    for (const cand of candidates) {
      let contentHtml = await fetchPostContent(cand);
      if (!contentHtml) continue;
      // STRICT TAMIL CHECK
      if (!cand.hasTamilTitle && !hasTamilMeta(cand.title, contentHtml)) continue;

      let adhM = contentHtml.match(/https?:\/\/[^"'\s<>]*adhlinks\.[^"'\s<>]+/i);
      if (!adhM) {
        try {
          const postPage = await getText(cand.link, { Referer: BASE_URL + "/" }, 8000);
          contentHtml = postPage.text;
          adhM = contentHtml.match(/https?:\/\/[^"'\s<>]*adhlinks\.[^"'\s<>]+/i);
        } catch (e) {}
      }
      if (!adhM) continue;

      let adhPage;
      try {
        adhPage = await getText(decodeEntities(adhM[0]).trim(), { Referer: cand.link }, 8000);
      } catch (e) {
        continue;
      }
      const items = parseAdhlinksItems(adhPage.text, isSeries, episode);
      if (!items.length) continue;

      const audioInfo = extractAudioInfo(cand.title, contentHtml);
      const resolvedLists = await Promise.all(
        items.map((item) =>
          resolveAdhItem(item, adhPage.url)
            .then((links) =>
              links.map((entry) => {
                const s = formatStream(entry, item, displayTitle, audioInfo);
                partial.push(s);
                return s;
              })
            )
            .catch(() => [])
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
}

function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  if (typeof onStream === "function") {
    const origPush = partial.push.bind(partial);
    partial.push = function () {
      for (let i = 0; i < arguments.length; i++) {
        try { onStream(arguments[i]); } catch (e) {}
      }
      return origPush.apply(partial, arguments);
    };
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(partial.slice().sort((a, b) => (QUALITY_RANK[b.quality === "4K" ? "2160p" : b.quality] || 0) - (QUALITY_RANK[a.quality === "4K" ? "2160p" : a.quality] || 0)));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "animedubhindi", getStreams };
