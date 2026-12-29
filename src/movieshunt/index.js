/**
 * movieshunt.js
 *
 * Nuvio provider for movieshunt.cam (Tamil, Multi-Audio & 4K Movies + Series).
 * Exports: { getStreams }
 *
 * Flow: TMDB title+year -> movieshunt.cam WP REST search (strict title+year match)
 *       -> abhilinks.site quality/episode page -> hubcloud.mov -> gamerxyt hubcloud.php
 *       -> direct FSL / Cloudflare R2 / direct CDN MKV/MP4 streams.
 */

const { extractUrlFilename, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://movieshunt.cam";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7000);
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
    .replace(/&#8217;|&#8216;|&#039;/g, "'")
    .replace(/&quot;|&#8220;|&#8221;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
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
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}) }, ms || 7000);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}

// ── Title normalization & strict matching ────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };
function cleanTitle(s) {
  return String(s || "").toLowerCase()
    .replace(/[-_:]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}

function stripReleaseTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}(?:\s*[-–]\s*(?:19|20)\d{2})?\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:season\s*\d+|web-?dl|bluray|hq-?hdtc|hdrip|multi\s*audio|dual\s*audio|hindi|tamil|telugu|malayalam|kannada|english|480p|720p|1080p|2160p|4k|reloaded|uncut|director'?s?\s*cut)\b[\s\S]*/i, "");
  return t.replace(/\s+/g, " ").trim();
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
  // Require strict match for short 1-word titles (prevents "Leo" matching "The Leopard" / "Napoleon")
  if (wa.length === 1 && wb.length === 1) return ca === cb ? 1 : 0;
  if (wa.length === 1) {
    if (wb[0] === wa[0] && wb.length <= 2) return 0.7;
    return 0;
  }
  const setA = new Set(wa);
  const setB = new Set(wb);
  let overlap = 0;
  for (const w of setA) if (setB.has(w)) overlap++;
  return (overlap * 2) / (setA.size + setB.size);
}

function postMatchesSeason(title, season) {
  if (!season) return true;
  const s = Number(season);
  const rangeM = title.match(/season\s*(\d+)\s*[-–to]+\s*(\d+)/i);
  if (rangeM) return s >= Number(rangeM[1]) && s <= Number(rangeM[2]);
  const singleM = title.match(/\b(?:season|s)\s*0?(\d+)\b/i);
  if (singleM) return Number(singleM[1]) === s;
  return true;
}

async function searchMoviesHunt(info, mediaType, season) {
  const isSeries = mediaType === "tv" || mediaType === "series";
  const mainTitle = info.titles[0];
  const queries = [];
  if (info.year && !isSeries) queries.push(`${mainTitle} ${info.year}`);
  queries.push(mainTitle);
  const head = mainTitle.split(/[:\-–(]/)[0].trim();
  if (head && head.toLowerCase() !== mainTitle.toLowerCase() && head.length >= 3) {
    queries.push(head);
  }

  const seen = {};
  const candidates = [];

  const responses = await Promise.all(
    queries.slice(0, 2).map((q) =>
      getJson(`${BASE_URL}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=15&_fields=id,link,title,content`)
        .catch(() => [])
    )
  );

  for (const list of responses) {
    if (!Array.isArray(list)) continue;
    for (const p of list) {
      if (!p || !p.link || seen[p.link]) continue;
      seen[p.link] = true;
      const fullTitle = decodeEntities((p.title && p.title.rendered) || "").replace(/\s+/g, " ").trim();
      if (!fullTitle) continue;
      const postIsSeries = /\b(season\s*\d+|ep-?\d+|web\s*series|complete\s*.*series)\b/i.test(fullTitle);
      if (isSeries && !postIsSeries) continue;
      if (!isSeries && postIsSeries) continue;
      if (isSeries && !postMatchesSeason(fullTitle, season)) continue;

      const base = stripReleaseTitle(fullTitle);
      let bestSim = 0;
      for (const t of info.titles) {
        const sim = titleSimilarity(t, base);
        if (sim > bestSim) bestSim = sim;
        const tHead = t.split(/[:\-–(]/)[0].trim();
        if (tHead && tHead !== t) {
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
        else if (!isSeries && minDiff > 1) continue;
      }

      let langBonus = 0;
      if (/\btamil\b/i.test(fullTitle)) langBonus += 0.15;
      else if (/\bmulti\s*audio\b/i.test(fullTitle)) langBonus += 0.08;
      if (/\bhdtc|cam|hdcam|ts\b/i.test(fullTitle)) langBonus -= 0.12;

      candidates.push({
        link: p.link,
        title: fullTitle,
        content: (p.content && p.content.rendered) || "",
        score: bestSim + yearScore + langBonus,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

// ── Quality, language & HubCloud resolution ──────────────────────────────────

const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };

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

function extractAudioInfo(s) {
  const t = String(s || "");
  const langs = [];
  if (/\btamil\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b/i.test(t)) langs.push("English");
  if (langs.length) return langs.join(" + ");
  if (/\bmulti\s*audio\b/i.test(t)) return "Multi-Audio";
  if (/\bdual\s*audio\b/i.test(t)) return "Dual-Audio";
  return "Multi-Audio";
}

function parsePostAbhilinks(html) {
  const items = [];
  const seen = {};
  const blockRe = /<h[345][^>]*>([\s\S]*?)<\/h[345]>\s*<div[^>]*downloads-btns-div[^>]*>([\s\S]*?)<\/div>/gi;
  let m;
  while ((m = blockRe.exec(html))) {
    const heading = decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const linkM = m[2].match(/href="(https?:\/\/[^"]+)"/i);
    if (!linkM) continue;
    const url = decodeEntities(linkM[1]).trim();
    if (seen[url]) continue;
    seen[url] = true;
    items.push({ url, heading, quality: extractQuality(heading), size: extractSize(heading) });
  }
  if (!items.length) {
    const fallbackRe = /href="(https?:\/\/abhilinks\.[^"]+)"/gi;
    let fm;
    while ((fm = fallbackRe.exec(html))) {
      const url = decodeEntities(fm[1]).trim();
      if (seen[url]) continue;
      seen[url] = true;
      items.push({ url, heading: "", quality: "HD", size: "" });
    }
  }
  return items;
}

function parseAbhilinksEntries(html, isSeries, episode) {
  const entries = [];
  const blockRe = /<h([45])[^>]*>([\s\S]*?)<\/h\1>\s*<div[^>]*downloads-btns-div[^>]*>([\s\S]*?)<\/div>/gi;
  let m;
  while ((m = blockRe.exec(html))) {
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const btnsHtml = m[3];
    if (isSeries && episode) {
      const epM = label.match(/(?:episode|ep)s?\s*[:\-]?\s*0?(\d+)/i);
      if (epM && Number(epM[1]) !== Number(episode)) continue;
    }
    const hcM = btnsHtml.match(/href="(https?:\/\/[^"]*hubcloud\.[^"]+)"/i);
    if (hcM) {
      entries.push({
        hubcloudUrl: decodeEntities(hcM[1]).trim(),
        label,
        quality: extractQuality(label),
        size: extractSize(label),
      });
    }
  }
  return entries;
}

async function resolveHubCloud(hcUrl, referer) {
  try {
    const hcPage = await getText(hcUrl, { Referer: referer || "https://abhilinks.site/" }, 8000);
    const titleM = hcPage.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const headerM = hcPage.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const filename = decodeEntities(((headerM && headerM[1]) || (titleM && titleM[1]) || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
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
      const url = decodeEntities(am[1]).trim();
      const text = decodeEntities(am[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (!url || seen[url]) continue;
      // Skip non-direct HTML pages & blocked hosts
      if (/hubcloud\.[^/]+\/drive\/admin|hubcloud\.fans|t\.me|telegram|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|\/drive\/zd\/|pixeldrain/i.test(url)) {
        continue;
      }

      // Direct Cloudflare R2 / FSL / 10Gbps / direct MKV/MP4 CDN links
      if (/r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|cdn\./i.test(url) ||
          /fsl\s*server|10gbps|direct\s*download|download\s*file/i.test(text)) {
        seen[url] = true;
        const srv = /fsl/i.test(text) ? "FSL R2" : /10gbps/i.test(text) ? "10Gbps" : "HubCloud";
        candidates.push({ url, server: srv });
      }
    }

    // Verify each candidate actually returns playable media (200/206, not 403/404/HTML/JSON)
    const verified = await Promise.all(
      candidates.slice(0, 3).map(async (c) => {
        try {
          const r = await fetchT(c.url, {
            headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
            redirect: "follow",
          }, 5000);
          if (r.status !== 200 && r.status !== 206) return null;
          const ct = (r.headers.get("content-type") || "").toLowerCase();
          if (/text\/html|application\/json|text\/plain/.test(ct)) return null;
          return { url: r.url || c.url, server: c.server, filename };
        } catch (e) {
          return null;
        }
      })
    );
    return verified.filter(Boolean);
  } catch (e) {
    return [];
  }
}

// ── Main entry point ─────────────────────────────────────────────────────────

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  partial = partial || [];
  try {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const ep = isSeries ? "tv" : "movie";
    const d = await tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];

    const info = {
      titles: [d.title || d.name, d.original_title || d.original_name].filter(Boolean),
      year: parseInt(((d.release_date || d.first_air_date || "").slice(0, 4)), 10) || null,
    };
    if (!info.titles.length) return [];

    const post = await searchMoviesHunt(info, mediaType, season);
    if (!post) return [];

    const postHtml = post.content || (await getText(post.link, { Referer: BASE_URL + "/" }, 8000)).text;
    const postUrl = post.link;
    const abhiItems = parsePostAbhilinks(postHtml);
    if (!abhiItems.length) return [];

    const audioInfo = extractAudioInfo(post.title);
    const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "") +
      (isSeries && season && episode ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "");

    // Fetch abhilinks pages (1 for movies, up to 3 quality pages for series)
    const abhiTargets = isSeries
      ? abhiItems.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)).slice(0, 3)
      : abhiItems.slice(0, 2);

    const hcJobs = [];
    const seenHc = {};

    const abhiPages = await Promise.all(
      abhiTargets.map((item) =>
        getText(item.url, { Referer: postUrl }, 8000)
          .then((p) => ({ item, html: p.text, url: p.url }))
          .catch(() => null)
      )
    );

    for (const ap of abhiPages) {
      if (!ap) continue;
      const entries = parseAbhilinksEntries(ap.html, isSeries, episode);
      for (const e of entries) {
        if (!e.hubcloudUrl || seenHc[e.hubcloudUrl]) continue;
        seenHc[e.hubcloudUrl] = true;
        const quality = e.quality !== "HD" ? e.quality : ap.item.quality;
        const size = e.size || ap.item.size;
        hcJobs.push({
          hubcloudUrl: e.hubcloudUrl,
          referer: ap.url,
          quality,
          size,
          label: e.label || ap.item.heading,
        });
      }
    }

    if (!hcJobs.length) return [];

    // Pick diverse top qualities (prefer 1080p, 720p, 2160p, 480p — up to 4 concurrent resolutions)
    hcJobs.sort((a, b) => {
      const qa = QUALITY_RANK[a.quality] || 0;
      const qb = QUALITY_RANK[b.quality] || 0;
      if (qb !== qa) return qb - qa;
      // Prefer non-HEVC standard size when same resolution
      return (/hevc/i.test(a.label) ? 1 : 0) - (/hevc/i.test(b.label) ? 1 : 0);
    });

    const picked = [];
    const seenQ = {};
    for (const job of hcJobs) {
      if (picked.length >= 4) break;
      const qKey = job.quality + (/hevc/i.test(job.label) ? "-hevc" : "");
      if (seenQ[qKey]) continue;
      seenQ[qKey] = true;
      picked.push(job);
    }

    const resolvedLists = await Promise.all(
      picked.map((job) =>
        resolveHubCloud(job.hubcloudUrl, job.referer)
          .then((links) =>
            links.map((l) => {
              const stream = formatStream(l, job, displayTitle, audioInfo, post.title);
              partial.push(stream);
              return stream;
            })
          )
          .catch(() => [])
      )
    );

    const seenUrl = {};
    const streams = [];
    for (const list of resolvedLists) {
      for (const s of list) {
        if (!s || !s.url || seenUrl[s.url]) continue;
        seenUrl[s.url] = true;
        streams.push(s);
      }
    }

    streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
    return streams;
  } catch (e) {
    return [];
  }
}

function formatStream(link, job, displayTitle, audioInfo, postTitle) {
  const resolvedFn = link.filename || extractUrlFilename(link.url) || "";
  const releaseMeta = [resolvedFn, job.label, postTitle].filter(Boolean).join(" ");
  const fmt = /\.mp4(\?|$)/i.test(link.url) || /\.mp4$/i.test(resolvedFn) ? "mp4" : "mkv";
  const qLabel = job.quality === "2160p" ? "4K" : job.quality;
  const specs = parseMediaSpecs(releaseMeta, { container: fmt.toUpperCase(), quality: qLabel });
  const codecTag = specs.video.find((v) => /^(?:AV1|HEVC|x264|H\.264|VP9)$/i.test(v)) || "";
  const qLine = [qLabel, codecTag, fmt.toUpperCase()].filter(Boolean).join(" • ");
  return {
    name: `MoviesHunt [${link.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      `🎬 ${displayTitle}`,
      `🎞️ ${specs.video.join(" • ")}${job.size ? ` • ${job.size}` : ""}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      `⚡ Source: MoviesHunt (${link.server})`,
      `🎧 Audio: ${audioInfo}`,
    ].filter(Boolean).join("\n"),
    url: link.url,
    quality: `${qLine}\n${job.size ? `📦 ${job.size} • ` : ""}🎧 ${audioInfo}`,
    size: job.size || undefined,
    filename: resolvedFn || undefined,
    releaseMeta: releaseMeta || undefined,
    headers: {},
    subtitles: [],
    provider: "movieshunt",
    type: fmt,
  };
}

const OVERALL_DEADLINE_MS = 22000;
function qRank(q) {
  const m = String(q || "").match(/\b(2160p|4K|1440p|1080p|720p|480p|360p)\b/i);
  if (!m) return 0;
  const k = m[1].toLowerCase() === "4k" ? "2160p" : m[1].toLowerCase();
  return QUALITY_RANK[k] || 0;
}
function byQuality(list) { return list.slice().sort((a, b) => qRank(b.quality) - qRank(a.quality)); }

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
    const timer = setTimeout(() => resolve(byQuality(partial)), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "movieshunt", getStreams };
