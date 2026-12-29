/**
 * tamilbulb.js
 *
 * Nuvio provider for tamilbulb.cc (Tamil & Tamil-dubbed movies, HLS).
 * Exports: { name, getStreams }
 *
 * Flow: TMDB movie -> tamilbulb.cc/?s= search -> strict title match (verify year on page)
 *       -> beeteam368 video_url iframe -> resolve launcher layer:
 *            1) player.playcdnbulb.lol (requires Sec-Fetch-Dest: iframe) -> launch-form GET
 *            2) embed.streambulb.site/index.php?id=<id> -> ?action=generate&id=<id>
 *            3) direct cdntamil.online/video/<hash> or VidHide embed
 *       -> inner FirePlayer POST (/player/index.php?data=<hash>&do=getVideo) or packed VidHide
 *       -> master.m3u8 (keep intact for separate audio tracks).
 */

const { extractHlsMasterSpecs, parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const BASE_URL = "https://tamilbulb.cc";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const OVERALL_DEADLINE_MS = 20000;
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 1 };

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 7500);
    fetch(url, options).then(
      (r) => { clearTimeout(timer); resolve(r); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

function originOf(u) {
  const m = String(u || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

function queryParam(u, k) {
  const m = String(u || "").match(new RegExp("[?&]" + k + "=([^&#]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

function resolveUrl(base, rel) {
  if (!rel) return "";
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return (String(base).split(":")[0] || "https") + ":" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return String(base).split("?")[0].replace(/[^/]*$/, "") + rel;
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#8217;|&#8216;|&#0?39;/g, "'")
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

// ── Title matching ───────────────────────────────────────────────────────────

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

function stripMovieTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}\b\)?\s*/g, " ");
  t = t.replace(/\b(tamil|dubbed|full|movie|hd|watch|online|video)\b/gi, " ");
  return t.replace(/\s+/g, " ").trim();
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

async function searchSite(info) {
  const mainTitle = info.titles[0];
  const queries = [mainTitle];
  const head = mainTitle.split(/[:\-–(]/)[0].trim();
  if (head && head.toLowerCase() !== mainTitle.toLowerCase() && head.length >= 3) {
    queries.push(head);
  }

  const pages = await Promise.all(
    queries.slice(0, 2).map((q) =>
      getText(`${BASE_URL}/?s=${encodeURIComponent(q)}`, { Referer: BASE_URL + "/" }, 7500)
        .then((r) => r.text)
        .catch(() => "")
    )
  );

  const seen = {};
  const out = [];
  for (const html of pages) {
    if (!html) continue;
    const reTitled = /<a[^>]+href="(https:\/\/tamilbulb\.cc\/Movie\/[^"]+\/)"[^>]*title="([^"]+)"/gi;
    let m;
    while ((m = reTitled.exec(html))) {
      const url = m[1];
      if (seen[url] || /\/video-category\//i.test(url)) continue;
      seen[url] = true;
      out.push({ url, title: decodeEntities(m[2]).trim() });
    }
    const reFallback = /<a[^>]+href="(https:\/\/tamilbulb\.cc\/Movie\/[^"]+\/)"[^>]*>([\s\S]{1,120}?)<\/a>/gi;
    while ((m = reFallback.exec(html))) {
      const url = m[1];
      if (seen[url] || /\/video-category\//i.test(url)) continue;
      const text = decodeEntities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (!text || /^watch\s*now$|^play$/i.test(text)) continue;
      seen[url] = true;
      out.push({ url, title: text });
    }
  }

  const scored = [];
  for (const item of out) {
    const cleaned = stripMovieTitle(item.title);
    let bestSim = 0;
    for (const t of info.titles) {
      const sim = titleSimilarity(t, cleaned);
      if (sim > bestSim) bestSim = sim;
      const tHead = t.split(/[:\-–(]/)[0].trim();
      if (tHead && tHead !== t && tHead.length >= 3) {
        const sim2 = titleSimilarity(tHead, cleaned);
        if (sim2 > bestSim) bestSim = sim2;
      }
    }
    if (bestSim >= 0.78) {
      // Exact slug bonus when single-word/exact matches
      const slug = (item.url.match(/\/Movie\/([^/]+)\//i) || [])[1] || "";
      const exactSlug = info.titles.some((t) => cleanTitle(t).replace(/\s+/g, "-") === slug.toLowerCase()) ? 0.15 : 0;
      scored.push({ url: item.url, title: item.title, score: bestSim + exactSlug });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2);
}

// ── Embed extraction helpers ─────────────────────────────────────────────────

function unpack(code) {
  const m =
    code.match(/}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/) ||
    code.match(/}\("((?:\\.|[^"\\])*)"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"((?:\\.|[^"\\])*)"\.split\("\|"\)/);
  if (!m) return null;
  let p = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const radix = parseInt(m[2], 10);
  let count = parseInt(m[3], 10);
  const k = m[4].split("|");
  const enc = (n) =>
    (n < radix ? "" : enc(Math.floor(n / radix))) +
    ((n = n % radix) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
  const d = {};
  while (count--) d[enc(count)] = k[count] || enc(count);
  return p.replace(/\b\w+\b/g, (w) => (d[w] !== undefined ? d[w] : w));
}

function unescapeJsonString(raw) {
  try {
    return JSON.parse('"' + raw + '"');
  } catch (e) {
    return raw.replace(/\\\//g, "/").replace(/\\"/g, '"').replace(/\\n/g, " ");
  }
}

function extractPageYear(html) {
  // Look near Release / Year metadata first, avoiding footer copyright years
  const metaM = html.match(/(?:Release\s*(?:Date|Year)|Year|Released)[\s\S]{0,80}\b((?:19|20)\d{2})\b/i);
  if (metaM) return parseInt(metaM[1], 10);
  const ldM = html.match(/"datePublished"\s*:\s*"((?:19|20)\d{2})/i);
  if (ldM) return parseInt(ldM[1], 10);
  const titleM = html.match(/<h1[^>]*>[\s\S]{0,120}\b((?:19|20)\d{2})\b[\s\S]{0,60}<\/h1>/i);
  if (titleM) return parseInt(titleM[1], 10);
  return null;
}

function extractTopIframe(html) {
  const vm = html.match(/"video_url":"((?:\\.|[^"\\])*)"/);
  if (vm) {
    const vurl = unescapeJsonString(vm[1]);
    const sm = vurl.match(/src=["'](https?:[^"']+)["']/i);
    if (sm) return decodeEntities(sm[1]).trim();
    if (/^https?:\/\//i.test(vurl.trim())) return decodeEntities(vurl.trim());
  }
  const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["'](https?:[^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const src = decodeEntities(m[1]).trim();
    if (/youtube\.com|youtu\.be|facebook\.com|googletagmanager|a-ads/i.test(src)) continue;
    return src;
  }
  return "";
}

function extractInnerIframes(html) {
  const out = [];
  const seen = {};
  const re = /<iframe\b[^>]*?\b(?:data-src|src)\s*=\s*["'](https?:[^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const src = decodeEntities(m[1]).trim();
    if (!src || seen[src]) continue;
    if (/bulbmoviehd\.online|abyss\.php|abyssplayer|tamilgun\.space|youtube\.com|youtu\.be|facebook\.com|googletagmanager|a-ads/i.test(src)) continue;
    seen[src] = true;
    out.push(src);
  }
  return out;
}

async function expandLauncher(embedUrl) {
  if (/playcdnbulb\.lol/i.test(embedUrl)) {
    const { text, url } = await getText(embedUrl, {
      Referer: BASE_URL + "/",
      "Sec-Fetch-Dest": "iframe",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Site": "cross-site",
    }, 7500);
    const fm = text.match(/<form[^>]*id=["']launch-form["'][^>]*>([\s\S]*?)<\/form>/i);
    if (!fm) return [];
    const formOpen = text.match(/<form[^>]*id=["']launch-form["'][^>]*>/i);
    const actM = formOpen && formOpen[0].match(/action=["']([^"']+)["']/i);
    if (!actM) return [];
    const target = resolveUrl(url, decodeEntities(actM[1]));
    const params = [];
    const inRe = /<input[^>]+>/gi;
    let im;
    while ((im = inRe.exec(fm[1]))) {
      const nm = im[0].match(/name=["']([^"']+)["']/i);
      const vm = im[0].match(/value=["']([^"']*)["']/i);
      if (nm) params.push(encodeURIComponent(nm[1]) + "=" + encodeURIComponent(decodeEntities(vm ? vm[1] : "")));
    }
    const launchUrl = target + (target.indexOf("?") >= 0 ? "&" : "?") + params.join("&");
    const page2 = await getText(launchUrl, { Referer: originOf(url) + "/" }, 8000);
    return extractInnerIframes(page2.text);
  }

  if (/embed\.streambulb\.site/i.test(embedUrl)) {
    const id = queryParam(embedUrl, "id");
    if (!id) return [];
    const genRes = await fetchT(
      `https://embed.streambulb.site/index.php?action=generate&id=${encodeURIComponent(id)}`,
      { headers: Object.assign({}, HEADERS, { Referer: embedUrl, Accept: "application/json" }) },
      7500
    );
    if (!genRes.ok) return [];
    const data = await genRes.json();
    if (!data || !data.success || !data.url) return [];
    const page2 = await getText(data.url, { Referer: "https://embed.streambulb.site/" }, 8000);
    return extractInnerIframes(page2.text);
  }

  if (/bulbmoviehd\.online|abyssplayer|abyss\.php/i.test(embedUrl)) return [];
  return [embedUrl];
}

function maxResolutionFromMaster(text) {
  let maxH = 0;
  const re = /RESOLUTION=\d+x(\d+)/gi;
  let m;
  while ((m = re.exec(text))) {
    const h = parseInt(m[1], 10) || 0;
    if (h > maxH) maxH = h;
  }
  if (maxH >= 2000) return "2160p";
  if (maxH >= 1300) return "1440p";
  if (maxH >= 1000) return "1080p";
  if (maxH >= 680) return "720p";
  if (maxH >= 440) return "480p";
  if (maxH > 0) return "360p";
  return "HD";
}

function parseMasterAudio(text, defaultAudio) {
  const langs = [];
  const re = /#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO[^\r\n]*/gi;
  let m;
  while ((m = re.exec(text))) {
    const line = m[0];
    const lm = line.match(/LANGUAGE="([^"]+)"/i);
    const nm = line.match(/NAME="([^"]+)"/i);
    const raw = String((lm && lm[1]) || (nm && nm[1]) || "").toLowerCase();
    if (/tam|\bta\b|தமிழ்/.test(raw) && langs.indexOf("Tamil") < 0) langs.push("Tamil");
    else if (/hin|\bhi\b/.test(raw) && langs.indexOf("Hindi") < 0) langs.push("Hindi");
    else if (/tel|\bte\b/.test(raw) && langs.indexOf("Telugu") < 0) langs.push("Telugu");
    else if (/mal|\bml\b/.test(raw) && langs.indexOf("Malayalam") < 0) langs.push("Malayalam");
    else if (/kan|\bkn\b/.test(raw) && langs.indexOf("Kannada") < 0) langs.push("Kannada");
    else if (/eng|\ben\b/.test(raw) && langs.indexOf("English") < 0) langs.push("English");
  }
  if (!langs.length) return defaultAudio;
  langs.sort((a, b) => (a === "Tamil" ? -1 : b === "Tamil" ? 1 : 0));
  return langs.join(" + ") + (defaultAudio.indexOf("Dubbed") >= 0 && langs.length === 1 ? " (Dubbed)" : "");
}

async function extractCdntamil(embedUrl, displayTitle, audioLabel) {
  const hm = embedUrl.match(/\/video\/([a-f0-9]+)/i);
  if (!hm) return null;
  const hash = hm[1];
  const origin = originOf(embedUrl);
  const res = await fetchT(`${origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`, {
    method: "POST",
    headers: Object.assign({}, HEADERS, {
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      Referer: `${origin}/video/${hash}`,
      Accept: "application/json, text/javascript, */*; q=0.01",
    }),
    body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(BASE_URL + "/")}`,
  }, 7500);
  if (!res.ok) return null;
  const data = await res.json();
  const masterUrl = (data && (data.securedLink || data.videoSource)) || "";
  if (!masterUrl || !/^https?:\/\//i.test(masterUrl)) return null;

  const reqHeaders = { Referer: origin + "/", Origin: origin, "User-Agent": UA };
  const mRes = await getText(masterUrl, reqHeaders, 7000);
  if (!/#EXTM3U/i.test(mRes.text)) return null;
  const resLabel = maxResolutionFromMaster(mRes.text);
  const audioStr = parseMasterAudio(mRes.text, audioLabel);
  const hlsSpecs = extractHlsMasterSpecs(mRes.text);
  const specs = parseMediaSpecs(hlsSpecs, { container: "HLS", quality: resLabel });

  return {
    name: `TamilBulb [CDN] (${resLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `🎞️ ${specs.video.join(" • ")}`,
      specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
      "Source: TamilBulb • CDN",
      `🎧 Audio: ${audioStr}`,
    ].filter(Boolean).join("\n"),
    url: masterUrl,
    quality: resLabel,
    releaseMeta: hlsSpecs || undefined,
    headers: reqHeaders,
    subtitles: [],
    provider: "tamilbulb",
    type: "m3u8",
  };
}

async function extractPackedFallback(embedUrl, displayTitle, audioLabel) {
  if (/cdntamil\.online|bulbmoviehd\.online|abyss\.php|abyssplayer|tamilgun\.space/i.test(embedUrl)) return null;
  try {
    const { text, url } = await getText(embedUrl, { Referer: BASE_URL + "/" }, 7500);
    if (/no longer available|expired or has been deleted|file not found|deleted/i.test(text)) return null;
    const origin = originOf(url);
    const packed = text.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)/);
    const src = packed ? unpack(packed[0]) || "" : text;

    const candidates = [];
    const seen = {};
    const add = (u) => {
      if (!u) return;
      const abs = resolveUrl(url, u);
      if (abs && /\.m3u8/i.test(abs) && !seen[abs]) {
        seen[abs] = true;
        candidates.push(abs);
      }
    };
    const links = {};
    const lre = /"(hls\d)"\s*:\s*"([^"]+)"/g;
    let lm;
    while ((lm = lre.exec(src))) links[lm[1]] = lm[2];
    for (const k of ["hls3", "hls4", "hls2"]) {
      if (links[k]) add(links[k]);
    }
    const fm = src.match(/file\s*:\s*["'](https?:[^"']+\.m3u8[^"']*)["']/i);
    if (fm) add(fm[1]);
    if (!candidates.length) return null;

    const reqHeaders = { Referer: origin + "/", Origin: origin, "User-Agent": UA };
    for (const masterUrl of candidates.slice(0, 2)) {
      try {
        const mRes = await getText(masterUrl, reqHeaders, 6500);
        if (!/#EXTM3U/i.test(mRes.text)) continue;
        const resLabel = maxResolutionFromMaster(mRes.text);
        const audioStr = parseMasterAudio(mRes.text, audioLabel);
        const hlsSpecs = extractHlsMasterSpecs(mRes.text);
        const specs = parseMediaSpecs(hlsSpecs, { container: "HLS", quality: resLabel });
        const serverTag = origin.replace(/^https?:\/\/(?:www\.)?/i, "").split(".")[0];
        const serverName = serverTag ? serverTag.charAt(0).toUpperCase() + serverTag.slice(1) : "Mirror";
        return {
          name: `TamilBulb [${serverName}] (${resLabel})`,
          title: displayTitle,
          description: [
            displayTitle,
            `🎞️ ${specs.video.join(" • ")}`,
            specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
            `Source: TamilBulb • ${serverName}`,
            `🎧 Audio: ${audioStr}`,
          ].filter(Boolean).join("\n"),
          url: masterUrl,
          quality: resLabel,
          releaseMeta: hlsSpecs || undefined,
          headers: reqHeaders,
          subtitles: [],
          provider: "tamilbulb",
          type: "m3u8",
        };
      } catch (e) {}
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function resolveMovieCandidate(cand, info, displayTitle, partial) {
  const { text: movieHtml } = await getText(cand.url, { Referer: BASE_URL + "/" }, 7500);
  const pageYear = extractPageYear(movieHtml);
  if (info.year && pageYear && Math.abs(pageYear - info.year) > 1) return [];

  const isDubbed = /\/video-category\/dmovie\//i.test(movieHtml);
  const audioLabel = isDubbed ? "Tamil (Dubbed)" : "Tamil";

  const topIframe = extractTopIframe(movieHtml);
  if (!topIframe) return [];

  const innerIframes = await expandLauncher(topIframe);
  if (!innerIframes.length) return [];

  const results = await Promise.all(
    innerIframes.slice(0, 4).map((iframeUrl) => {
      const job = /cdntamil\.online/i.test(iframeUrl)
        ? extractCdntamil(iframeUrl, displayTitle, audioLabel)
        : extractPackedFallback(iframeUrl, displayTitle, audioLabel);
      return job
        .then((s) => {
          if (s) partial.push(s);
          return s;
        })
        .catch(() => null);
    })
  );
  return results.filter(Boolean);
}

async function getStreamsInner(tmdbId, mediaType, season, episode, partial) {
  if (mediaType && mediaType !== "movie") return [];
  try {
    const d = await tmdbFetch(`/movie/${tmdbId}?api_key=${TMDB_KEY}`);
    if (!d) return [];
    const info = {
      titles: [d.title, d.original_title].filter(Boolean),
      year: parseInt(String(d.release_date || "").slice(0, 4), 10) || null,
    };
    if (!info.titles.length) return [];

    const candidates = await searchSite(info);
    if (!candidates.length) return [];

    const displayTitle = info.titles[0] + (info.year ? ` (${info.year})` : "");
    let streams = await resolveMovieCandidate(candidates[0], info, displayTitle, partial);
    if (!streams.length && candidates[1]) {
      streams = await resolveMovieCandidate(candidates[1], info, displayTitle, partial);
    }

    const seen = {};
    const out = [];
    for (const s of streams) {
      if (!s || !s.url || seen[s.url]) continue;
      seen[s.url] = true;
      out.push(s);
    }
    out.sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0));
    return out;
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
      resolve(partial.slice().sort((a, b) => (QUALITY_RANK[b.quality] || 0) - (QUALITY_RANK[a.quality] || 0)));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial).then(
      (res) => { clearTimeout(timer); resolve(res || []); },
      () => { clearTimeout(timer); resolve([]); }
    );
  });
}

module.exports = { name: "tamilbulb", getStreams };
