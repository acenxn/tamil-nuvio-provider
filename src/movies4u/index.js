/**
 * movies4u.js
 *
 * Nuvio provider for movies4u.fan (Tamil & Tamil-included Multi/Dual-Audio movies and web series up to 4K MKV/MP4).
 * Exports: { name, getStreams }
 *
 * Hermes / QuickJS / ES2016 safe: no Node built-ins, no Buffer, no AbortSignal.timeout, no new URL().
 *
 * Flow: TMDB lookup -> movies4u.fan WP REST title search (with domains.json fallback if primary fails)
 *       -> strict title/year/type + Tamil metadata filter -> batch mdrive.mom WP REST vault fetch
 *       -> GDFlix / HubCloud (/box/ & /drive/) / OxxFile / HubDrive / FastDL / VCloud
 *       -> 16-byte magic-verified direct MKV/MP4/AVI/TS streams.
 */

"use strict";

const PRIMARY_BASE = "https://movies4u.fan";
const DOMAINS_URL = "https://cdn.jsdelivr.net/gh/phisher98/TVVVV@main/domains.json";
const MDRIVE_BASE = "https://mdrive.mom";
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const OVERALL_DEADLINE_MS = 22000;
const MIN_VIDEO_BYTES = 10 * 1024 * 1024;
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, HD: 3 };
const SKIP_BTN_RE = /hubcloud\.[^/]+\/(?:drive|box)\/admin|hubcloud\.fans|t\.me|telegram|\/tg\/go|filesgram|whatsapp|winexch|a-ads|fuckingfast|gofile\.io|goflix\.sbs|transfer\.it|1fichier|megaup|\/drive\/zd\/|\btbox\b|zipdisk|\.zip(?:$|[?#])|pixeldrain\.(?:com|dev)\/u\/negn6f|pixel\.hubcloud\.ist|jsdelivr|cdnjs|one\.one\.one\.one|tinyurl|google\.com\/search|play4u|snvhost|gamerxyt\.com|\/login\b|\/register\b/i;
const BAD_CT_RE = /text\/html|text\/css|application\/json|text\/plain|javascript|application\/(?:x-)?zip|application\/x-rar|application\/xml|text\/xml|image\//i;

// ── Hermes-safe helpers ──────────────────────────────────────────────────────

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
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&#0?38;|&amp;/gi, "&")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/gi, "-")
    .replace(/&#8217;|&#8216;|&#0?39;/gi, "'")
    .replace(/&quot;|&#8220;|&#8221;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function originOf(u) {
  const m = String(u || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

function resolveAbs(base, rel) {
  if (!rel) return "";
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith("//")) return "https:" + rel;
  if (rel.startsWith("/")) return originOf(base) + rel;
  return String(base).replace(/[?#].*$/, "").replace(/[^/]*$/, "") + rel;
}

function normalizeHubCloud(url) {
  return String(url || "").replace(/hubcloud\.(ink|dad|cx|lol|top|rocks|site|buzz|ist|one|foo|club)/gi, "hubcloud.mov");
}

function normalizeVCloud(url) {
  return String(url || "").replace(/vcloud\.(my|zip|lol|top|site|buzz|one)/gi, "vcloud.fit");
}

function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function stripTagsKeepLines(html) {
  return decodeEntities(
    String(html || "")
      .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

async function getText(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, headers || {}), redirect: "follow" }, ms || 8000);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return { text: await res.text(), url: res.url || url };
}

async function getJson(url, headers, ms) {
  const res = await fetchT(url, { headers: Object.assign({}, HEADERS, { Accept: "application/json" }, headers || {}), redirect: "follow" }, ms || 8000);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  if (data === null || data === undefined) throw new Error("Invalid JSON");
  return data;
}

async function tmdbFetch(pathAndQuery) {
  for (const base of TMDB_HOSTS) {
    try {
      const res = await fetchT(base + pathAndQuery, { headers: HEADERS }, 5000);
      if (res.ok) {
        const d = await res.json();
        if (d) return d;
      }
    } catch (e) {}
  }
  return null;
}

async function fetchTmdbInfo(tmdbId, isSeries) {
  const ep = isSeries ? "tv" : "movie";
  const d = await tmdbFetch(`/${ep}/${tmdbId}?api_key=${TMDB_KEY}`);
  if (!d) return null;
  const titles = [];
  const seen = {};
  const rawTitles = [d.title || d.name, d.original_title || d.original_name];
  for (const t of rawTitles) {
    const clean = String(t || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    titles.push(clean);
  }
  if (!titles.length) return null;
  const year = parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || null;
  return {
    titles,
    year,
    origLang: String(d.original_language || "").toLowerCase(),
  };
}

let cachedFallbackBase = "";
async function getFallbackBase() {
  if (cachedFallbackBase) return cachedFallbackBase;
  try {
    const data = await getJson(DOMAINS_URL, {}, 4000);
    const candidate = data && data.movies4u ? String(data.movies4u).replace(/\/+$/, "") : "";
    if (candidate && /^https?:\/\//i.test(candidate) && candidate !== PRIMARY_BASE) {
      cachedFallbackBase = candidate;
      return candidate;
    }
  } catch (e) {}
  return "";
}

// ── Title normalization & strict matching ────────────────────────────────────

const NUMWORDS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", two: "2", three: "3", four: "4", five: "5" };

function stripAccents(str) {
  try { return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) { return String(str || ""); }
}

function cleanTitle(s) {
  return stripAccents(s)
    .toLowerCase()
    .replace(/[-_–—/:]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\b(ii|iii|iv|v|vi|two|three|four|five)\b/g, (r) => NUMWORDS[r])
    .replace(/\s+/g, " ")
    .trim();
}

function romanToArabicQuery(s) {
  return String(s || "").replace(/\b(II|III|IV|V|VI)\b/g, (tok) => NUMWORDS[tok.toLowerCase()] || tok);
}

function stripReleaseTitle(raw) {
  let t = decodeEntities(String(raw || "").replace(/<[^>]+>/g, " "));
  t = t.replace(/^\s*download\s+/i, "");
  t = t.replace(/\[[^\]]*\]/g, " ").replace(/\{[^}]*\}/g, " ");
  t = t.replace(/\s*\(?\b(?:19|20)\d{2}(?:\s*[-–]\s*(?:19|20)\d{2})?\)?[\s\S]*$/, "");
  t = t.replace(/\b(?:season\s*\d+|s0?\d+|ep[-.\s]*\d+|web[\s-]*dl|webrip|nf|amzn|jiohotstar|hotstar|bluray|bdrip|brrip|hq-?hdtc|hdtc|hdts|telesync|hdrip|dvdrip|dual[\s-]*audio|multi[\s-]*audios?|mutli[\s-]*audios?|hindi|tamil|telugu|malayalam|kannada|english|korean|japanese|chinese|dubbed|org\.?|ddp?5\.?1|dd2\.?0|480p|720p|1080p|2160p|4k|uncut|reloaded|complete|full\s*movie|web[\s-]*series|series|esubs?|k-drama)\b[\s\S]*/i, "");
  return t.replace(/[()|]/g, " ").replace(/\s+/g, " ").trim();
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

function postMatchesSeason(title, season) {
  if (!season) return true;
  const s = Number(season);
  const rangeM = String(title || "").match(/season\s*0?(\d+)\s*(?:[-–]|to)+\s*0?(\d+)/i);
  if (rangeM) return s >= Number(rangeM[1]) && s <= Number(rangeM[2]);
  const singleM = String(title || "").match(/\b(?:season|s)\s*0?(\d+)\b/i);
  if (singleM) return Number(singleM[1]) === s;
  return true;
}

function isSingleSeasonPostMatching(title, season) {
  if (!season) return false;
  const t = String(title || "");
  if (/season\s*0?\d+\s*(?:[-–]|to)+\s*0?\d+/i.test(t)) return false;
  const m = t.match(/\b(?:season|s)\s*0?(\d+)\b/i);
  return !!(m && Number(m[1]) === Number(season));
}

function hasTamilMeta(fullTitle, contentHtml, origLang) {
  if (/\btamil\b/i.test(fullTitle)) return true;
  if (/\[[^\]]*\btam\b[^\]]*\]/i.test(fullTitle)) return true;

  const html = String(contentHtml || "");
  const lines = stripTagsKeepLines(html);
  if (/\b(?:language|audio)s?\s*[:\-]+[^\n]{0,180}\btamil\b/i.test(lines)) return true;

  const hRe = /<h[3-5]\b[^>]*>([\s\S]*?)<\/h[3-5]>/gi;
  let hm;
  while ((hm = hRe.exec(html))) {
    if (/\btamil\b/i.test(stripTags(hm[1]))) return true;
  }

  if (origLang === "ta") {
    if (/\b(?:multi|mutli)[\s-]*audios?\b/i.test(fullTitle)) return true;
    if (/\b(?:language|audio)s?\s*[:\-]+[^\n]{0,180}\b(?:multi|mutli)[\s-]*audios?\b/i.test(lines)) return true;
  }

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

function scanAudioTokens(rawText) {
  const raw = String(rawText || "");
  const t = raw.replace(/[._\-+/|[\]()]+/g, " ");
  const langs = [];
  if (/\btamil\b|\btam\b/i.test(t)) langs.push("Tamil");
  if (/\bhindi\b|\bhin\b/i.test(t)) langs.push("Hindi");
  if (/\btelugu\b|\btel\b/i.test(t)) langs.push("Telugu");
  if (/\bmalayalam\b|\bmal\b/i.test(t)) langs.push("Malayalam");
  if (/\bkannada\b|\bkan\b/i.test(t)) langs.push("Kannada");
  if (/\benglish\b|\beng\b/i.test(t)) langs.push("English");
  if (/\bkorean\b|\bkor\b/i.test(t)) langs.push("Korean");
  if (/\bjapanese\b|\bjpn\b|\bjap\b/i.test(t)) langs.push("Japanese");
  if (/\bbengali\b/i.test(t)) langs.push("Bengali");
  if (/\bmarathi\b/i.test(t)) langs.push("Marathi");
  if (/\bpunjabi\b/i.test(t)) langs.push("Punjabi");
  if (/\bchinese\b|\bmandarin\b/i.test(t)) langs.push("Chinese");
  if (/\bspanish\b/i.test(t)) langs.push("Spanish");
  if (/\bfrench\b/i.test(t)) langs.push("French");
  const hasMulti = /\b(?:multi|mutli)\s*audios?\b|\bmulti\s*lang(?:uage)?s?\b/i.test(t) ||
    /\[[^\]]*\b(?:multi|mutli)\b[^\]]*\]/i.test(raw);
  const hasDual = /\bdual\s*audios?\b/i.test(t);
  return { langs, hasMulti, hasDual };
}

function mergeLangLists(primary, secondary) {
  const seen = {};
  const out = [];
  const pushAll = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
      const l = arr[i];
      if (!l || seen[l]) continue;
      seen[l] = true;
      out.push(l);
    }
  };
  pushAll(primary);
  pushAll(secondary);
  const taIdx = out.indexOf("Tamil");
  if (taIdx > 0) {
    out.splice(taIdx, 1);
    out.unshift("Tamil");
  }
  return out;
}

function extractUrlFilename(url) {
  const raw = String(url || "");
  if (!raw) return "";
  const dispM = raw.match(/filename\*?=(?:UTF-8'')?([^&]+)/i);
  if (dispM && dispM[1]) {
    try {
      return decodeURIComponent(dispM[1].replace(/\+/g, " "));
    } catch (e) {
      return dispM[1];
    }
  }
  const pathPart = raw.split("?")[0].split("#")[0];
  const baseM = pathPart.match(/\/([^/]+\.(?:mkv|mp4|avi|ts))$/i);
  if (baseM && baseM[1]) {
    try {
      return decodeURIComponent(baseM[1]);
    } catch (e) {
      return baseM[1];
    }
  }
  return "";
}

function extractPostAudioContext(title, contentHtml) {
  const lines = stripTagsKeepLines(contentHtml);
  const langParts = [String(title || "")];
  const langRe = /\b(?:language|audio)s?\s*[:\-]+([^\n]{0,180})/gi;
  let m;
  while ((m = langRe.exec(lines))) {
    if (m[1]) langParts.push(m[1]);
  }
  return scanAudioTokens(langParts.join(" "));
}

function resolveStreamAudio(entry, job, postAudioCtx, origLang) {
  const fileInfo = scanAudioTokens([entry && entry.filename, extractUrlFilename(entry && entry.url)].filter(Boolean).join(" "));
  const jobInfo = scanAudioTokens((job && (job.audioHint || job.label)) || "");
  const postInfo = postAudioCtx || { langs: [], hasMulti: false, hasDual: false };

  let langs = fileInfo.langs.slice();
  if (!langs.length || fileInfo.hasMulti || fileInfo.hasDual || (langs.length === 1 && jobInfo.langs.length > 1)) {
    langs = mergeLangLists(langs, jobInfo.langs);
  }
  if (!langs.length || fileInfo.hasMulti || fileInfo.hasDual || jobInfo.hasMulti || jobInfo.hasDual) {
    langs = mergeLangLists(langs, postInfo.langs);
  }

  const anyMulti = fileInfo.hasMulti || jobInfo.hasMulti || postInfo.hasMulti;
  if ((origLang === "ta" || anyMulti) && langs.indexOf("Tamil") === -1) {
    langs.unshift("Tamil");
  }
  langs = mergeLangLists(langs, []);

  if (anyMulti && langs.length < 3) {
    langs.push("Multi-Audio");
  }
  if (langs.length) return langs.join(" + ");
  return origLang === "ta" ? "Tamil + Multi-Audio" : "Multi-Audio";
}

function buildSearchQueries(info, isSeries) {
  const queries = [];
  const seen = {};
  const add = (q) => {
    const clean = String(q || "").replace(/['’]/g, "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2) return;
    const key = clean.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    queries.push(clean);
  };

  const mainTitle = info.titles[0];
  const q1 = String(mainTitle || "").replace(/['’]/g, "").replace(/\s+/g, " ").trim();
  add(q1);

  const arabic = romanToArabicQuery(q1);
  if (arabic !== q1) add(arabic);

  const head = q1.split(/[:\-–(]/)[0].trim();
  if (head && head.toLowerCase() !== q1.toLowerCase() && head.length >= 3) add(head);

  if (!isSeries && info.year && q1.split(/\s+/).length === 1 && q1.length <= 5) {
    add(`${q1} ${info.year}`);
  }
  return queries;
}

function filterSearchPosts(list, info, isSeries, season, seenLinks) {
  const candidates = [];
  if (!Array.isArray(list)) return candidates;

  for (const p of list) {
    if (!p || !p.id || !p.link || seenLinks[p.link]) continue;
    seenLinks[p.link] = true;

    const fullTitle = decodeEntities((p.title && p.title.rendered) || "").replace(/\s+/g, " ").trim();
    if (!fullTitle) continue;

    const postIsSeries = /\b(season\s*\d+|s0?\d+(?:\s*e\d+)?|\bep[-.\s]*\d+|web[\s-]*series|complete\s+.*series|all\s+episodes)\b/i.test(fullTitle);
    if (isSeries && !postIsSeries) continue;
    if (!isSeries && postIsSeries) continue;
    if (isSeries && !postMatchesSeason(fullTitle, season)) continue;

    const contentHtml = (p.content && p.content.rendered) || "";
    if (!hasTamilMeta(fullTitle, contentHtml, info.origLang)) continue;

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
      const tArab = romanToArabicQuery(t);
      if (tArab !== t) {
        const sim3 = titleSimilarity(tArab, base);
        if (sim3 > bestSim) bestSim = sim3;
      }
    }
    if (bestSim < 0.78) continue;

    const years = extractYears(fullTitle);
    let yearScore = 0;
    if (!isSeries && info.year && years.length) {
      const minDiff = Math.min.apply(null, years.map((y) => Math.abs(y - info.year)));
      if (minDiff === 0) yearScore = 0.25;
      else if (minDiff === 1) yearScore = 0.05;
      else continue;
    } else if (isSeries && info.year && years.length) {
      const minDiff = Math.min.apply(null, years.map((y) => Math.abs(y - info.year)));
      if (minDiff === 0) yearScore = 0.15;
    }

    let bonus = 0;
    if (/\btamil\b/i.test(fullTitle)) bonus += 0.2;
    else if (/\b(?:multi|mutli)[\s-]*audios?\b/i.test(fullTitle)) bonus += 0.08;
    if (/\b(1xbet|4rabet|voice\s*over|hdtc|cam|camrip|hdcam|predvd|hdts|telesync)\b/i.test(fullTitle)) bonus -= 0.35;

    candidates.push({
      id: p.id,
      link: p.link,
      title: fullTitle,
      content: contentHtml,
      score: bestSim + yearScore + bonus,
    });
  }

  return candidates;
}

async function queryPosts(baseUrl, query) {
  const url = `${baseUrl}/wp-json/wp/v2/posts?search=${encodeURIComponent(query)}&search_columns=post_title&per_page=20&_fields=id,link,title,content`;
  return await getJson(url, { Referer: baseUrl + "/" }, 7500);
}

async function searchMovies4u(info, isSeries, season) {
  const queries = buildSearchQueries(info, isSeries);
  if (!queries.length) return [];

  let activeBase = PRIMARY_BASE;
  const seenLinks = {};
  let candidates = [];

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    let list;
    try {
      list = await queryPosts(activeBase, q);
    } catch (e) {
      if (activeBase === PRIMARY_BASE) {
        const fb = await getFallbackBase();
        if (fb) {
          activeBase = fb;
          try {
            list = await queryPosts(activeBase, q);
          } catch (e2) {
            list = [];
          }
        } else {
          list = [];
        }
      } else {
        list = [];
      }
    }

    const hits = filterSearchPosts(list, info, isSeries, season, seenLinks);
    if (hits.length) {
      candidates = candidates.concat(hits);
      // Stop as soon as a query yields matching Tamil candidates (saves serialized fetches)
      break;
    }
    if (i >= 2) break;
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 2);
}

// ── Post & Vault Parsing ─────────────────────────────────────────────────────

function buttonPriority(text, url) {
  const t = String(text || "").toLowerCase();
  const u = String(url || "").toLowerCase();
  if (/hubcloud|gdflix|gdlink/.test(u) || /hubcloud|gdflix|episodes|download\s*now/.test(t)) return 4;
  if (/oxxfile|hubdrive/.test(u)) return 3;
  if (/v-?cloud/.test(t) || /vcloud\./.test(u)) return 2;
  if (/g-?direct|fastdl/.test(t) || /fastdl\./.test(u)) return 1;
  return 2;
}

function isSupportedVaultOrHost(url) {
  return /\/mdisk\/\d+|hubcloud\.|gdflix\.|gdlink\.|hubdrive\.|oxxfile\.|vcloud\.|fastdl\./i.test(url);
}

function parsePostVaults(contentHtml, isSeries, season, postTitle) {
  const items = [];
  const tokenRe = /<(h[2-6])\b[^>]*>([\s\S]*?)<\/\1>|<a\b[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let currentHeading = "";
  let m;

  while ((m = tokenRe.exec(contentHtml))) {
    if (m[1]) {
      const hText = stripTags(m[2]);
      if (hText && !/\b(?:movie|series)\s*info\b|storyline|screenshots|synopsis|\bplot\b/i.test(hText)) {
        currentHeading = hText;
      }
      continue;
    }

    const url = decodeEntities(m[3]).trim();
    const btnText = stripTags(m[4]);
    if (!url || !isSupportedVaultOrHost(url)) continue;
    if (/mdrive\.[^/]+\/file\//i.test(url)) continue;
    if (/batch|zip|\bpack\b/i.test(btnText)) continue;
    if (/g-?drive\s*\[login\]/i.test(btnText)) continue;
    if (SKIP_BTN_RE.test(url)) continue;

    const mdiskM = url.match(/\/mdisk\/(\d+)/i);
    const mdiskId = mdiskM ? mdiskM[1] : "";

    let headingSeason = null;
    if (currentHeading && !/(?:season|s)\s*0?\d+\s*(?:[-–]|to)+\s*0?\d+/i.test(currentHeading)) {
      const sm = currentHeading.match(/\b(?:season|s)\s*0?(\d+)\b/i);
      if (sm) headingSeason = Number(sm[1]);
    }

    const quality = extractQuality(currentHeading + " " + btnText);
    const size = extractSize(currentHeading);
    const hevc = /\b(hevc|x265|h\.?265)\b/i.test(currentHeading);
    const isHuge = /\b(60\s*fps|remux)\b/i.test(currentHeading);
    const hAudio = scanAudioTokens(currentHeading);
    const hasTamilInHeading = hAudio.langs.indexOf("Tamil") !== -1;
    const hasNonTamilInHeading = hAudio.langs.some((l) => l !== "Tamil");
    const hasTamilOrMulti = hasTamilInHeading || hAudio.hasMulti || (hAudio.hasDual && !hasNonTamilInHeading);
    const isOtherLangOnly = !hasTamilOrMulti && hasNonTamilInHeading;

    items.push({
      url,
      mdiskId,
      heading: currentHeading,
      btnText,
      headingSeason,
      quality,
      size,
      hevc,
      isHuge,
      isOtherLangOnly,
      prio: buttonPriority(btnText, url),
    });
  }

  if (!items.length) return [];

  // Drop Hindi-only (or other-language-only) sub-headings if Tamil/Multi sections exist
  let filtered = items;
  if (filtered.some((it) => !it.isOtherLangOnly)) {
    filtered = filtered.filter((it) => !it.isOtherLangOnly);
  }

  // Series season filter with copy-paste heading typo tolerance
  if (isSeries && season) {
    const reqSeason = Number(season);
    const distinctSeasons = {};
    let seasonCount = 0;
    for (const it of filtered) {
      if (it.headingSeason !== null && !distinctSeasons[it.headingSeason]) {
        distinctSeasons[it.headingSeason] = true;
        seasonCount++;
      }
    }

    if (seasonCount > 1) {
      filtered = filtered.filter((it) => it.headingSeason === reqSeason);
    } else if (seasonCount === 1) {
      const onlySeason = filtered.find((it) => it.headingSeason !== null).headingSeason;
      if (onlySeason !== reqSeason && !isSingleSeasonPostMatching(postTitle, reqSeason)) {
        filtered = [];
      }
    }
  }

  if (!filtered.length) return [];

  // Deduplicate by mdiskId or url (keeping highest priority / best quality label)
  filtered.sort((a, b) => {
    if (a.isHuge !== b.isHuge) return (a.isHuge ? 1 : 0) - (b.isHuge ? 1 : 0);
    const qa = QUALITY_RANK[a.quality] || 0;
    const qb = QUALITY_RANK[b.quality] || 0;
    if (qb !== qa) return qb - qa;
    if (a.hevc !== b.hevc) return (a.hevc ? 1 : 0) - (b.hevc ? 1 : 0);
    return b.prio - a.prio;
  });

  const unique = [];
  const seenKey = {};
  for (const it of filtered) {
    const key = it.mdiskId ? "md:" + it.mdiskId : it.url;
    if (seenKey[key]) continue;
    seenKey[key] = true;
    unique.push(it);
  }

  // Prefer diverse qualities first, then fill up to 8 unique vaults (fetched in one batch request)
  const picked = [];
  const seenQ = {};
  const overflow = [];
  for (const it of unique) {
    const qKey = it.quality + (it.hevc ? "-hevc" : "");
    if (!seenQ[qKey] && picked.length < 8) {
      seenQ[qKey] = true;
      picked.push(it);
    } else {
      overflow.push(it);
    }
  }
  for (const it of overflow) {
    if (picked.length >= 8) break;
    picked.push(it);
  }
  return picked;
}

async function fetchMdriveVaults(vaultItems, postUrl) {
  const results = [];
  const mdiskItems = vaultItems.filter((it) => it.mdiskId);
  const directItems = vaultItems.filter((it) => !it.mdiskId);

  const byId = {};
  if (mdiskItems.length) {
    const ids = mdiskItems.map((it) => it.mdiskId);
    try {
      const list = await getJson(
        `${MDRIVE_BASE}/wp-json/wp/v2/posts?include=${ids.join(",")}&per_page=15&_fields=id,title,content`,
        { Referer: MDRIVE_BASE + "/" },
        8000
      );
      if (Array.isArray(list)) {
        for (const p of list) {
          if (p && p.id) byId[String(p.id)] = p;
        }
      }
    } catch (e) {}
  }

  let htmlFallbacks = 0;
  for (const item of mdiskItems) {
    const p = byId[item.mdiskId];
    if (p && p.content && p.content.rendered) {
      results.push({
        item,
        title: decodeEntities((p.title && p.title.rendered) || "").replace(/\s+/g, " ").trim(),
        html: p.content.rendered,
        url: item.url,
        isDirectHost: false,
      });
    } else {
      if (htmlFallbacks >= 4) continue;
      htmlFallbacks++;
      try {
        const page = await getText(item.url, { Referer: postUrl }, 7000);
        const tM = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        results.push({
          item,
          title: tM ? stripTags(tM[1]) : "",
          html: page.text,
          url: page.url,
          isDirectHost: false,
        });
      } catch (e) {}
    }
  }

  for (const item of directItems) {
    results.push({
      item,
      title: item.heading,
      html: "",
      url: item.url,
      isDirectHost: true,
    });
  }

  return results;
}

function classifyMirror(url) {
  if (/gdflix\.|gdlink\./i.test(url)) return { host: "gdflix", rank: 5 };
  if (/hubcloud\./i.test(url)) return { host: "hubcloud", rank: 5 };
  if (/oxxfile\./i.test(url)) return { host: "oxxfile", rank: 4 };
  if (/hubdrive\./i.test(url)) return { host: "hubdrive", rank: 3 };
  if (/fastdl\./i.test(url)) return { host: "fastdl", rank: 2 };
  if (/vcloud\./i.test(url)) return { host: "vcloud", rank: 1 };
  return null;
}

function parseVaultMirrors(vault, isSeries, season, episode) {
  const parent = vault.item;
  if (vault.isDirectHost) {
    const cls = classifyMirror(vault.url);
    if (!cls) return [];
    return [{
      url: vault.url,
      host: cls.host,
      rank: cls.rank,
      quality: parent.quality,
      size: parent.size,
      hevc: parent.hevc,
      label: parent.heading,
      audioHint: parent.heading || "",
      referer: vault.url,
    }];
  }

  // Skip vault if its title explicitly specifies a different single season
  if (isSeries && season && vault.title) {
    if (!/(?:season|s)\s*0?\d+\s*(?:[-–]|to)+\s*0?\d+/i.test(vault.title)) {
      const sm = vault.title.match(/\b(?:season|s)\s*0?(\d+)\b/i);
      if (sm && Number(sm[1]) !== Number(season)) return [];
    }
  }

  const jobs = [];
  const tokenRe = /<(h[2-6])\b[^>]*>([\s\S]*?)<\/\1>|<a\b[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let currentHeading = "";
  let currentEp = null;
  let hasMultipleQualHeadings = false;

  if (!isSeries) {
    const qSet = {};
    let qCount = 0;
    const hRe = /<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/gi;
    let hm;
    while ((hm = hRe.exec(vault.html))) {
      const txt = stripTags(hm[1]);
      const q = extractQuality(txt);
      if (q !== "HD" && !qSet[q]) {
        qSet[q] = true;
        qCount++;
      }
    }
    hasMultipleQualHeadings = qCount > 1;
  }

  let m;
  while ((m = tokenRe.exec(vault.html))) {
    if (m[1]) {
      const hText = stripTags(m[2]);
      if (!hText) continue;
      if (isSeries) {
        const isRange = /(?:episodes?|ep)\s*[:\-–]*\s*0*\d+\s*[-–to]+\s*0*\d+/i.test(hText);
        if (!isRange) {
          const epM = hText.match(/(?:episodes?|ep)\s*[:\-–]*\s*0*(\d+)\b|\bs\d+\s*e0*(\d+)\b/i);
          if (epM) {
            currentEp = Number(epM[1] || epM[2]);
            continue;
          }
        }
      }
      currentHeading = hText;
      continue;
    }

    const rawUrl = decodeEntities(m[3]).trim();
    if (!rawUrl || SKIP_BTN_RE.test(rawUrl)) continue;
    if (/mdrive\.[^/]+\/file\/|dgdrive|1fichier|gofile|vikingfile|megaup/i.test(rawUrl)) continue;

    if (isSeries && episode) {
      if (currentEp === null || currentEp !== Number(episode)) continue;
    }

    const cls = classifyMirror(rawUrl);
    if (!cls) continue;

    const labelSource = (!isSeries && hasMultipleQualHeadings && currentHeading)
      ? currentHeading
      : `${vault.title || ""} ${currentHeading || ""} ${parent.heading || ""}`;
    const qFromHeading = (!isSeries && hasMultipleQualHeadings) ? extractQuality(currentHeading) : "HD";
    const quality = qFromHeading !== "HD"
      ? qFromHeading
      : (parent.quality !== "HD" ? parent.quality : extractQuality(labelSource));
    const size = (!isSeries && hasMultipleQualHeadings)
      ? (extractSize(currentHeading) || parent.size)
      : (parent.size || extractSize(vault.title));
    const hevc = /\b(hevc|x265|h\.?265)\b/i.test((!isSeries && hasMultipleQualHeadings ? currentHeading : labelSource));

    jobs.push({
      url: rawUrl,
      host: cls.host,
      rank: cls.rank,
      quality,
      size,
      hevc,
      label: labelSource.trim(),
      audioHint: [currentHeading, vault.title, parent.heading].filter(Boolean).join(" "),
      referer: vault.url,
    });
  }

  return jobs;
}

// ── Mirror Extractors & Magic-Byte Verification ──────────────────────────────

async function verifyVideoUrl(url, minBytes) {
  const min = minBytes || MIN_VIDEO_BYTES;
  try {
    const r = await fetchT(url, {
      headers: Object.assign({}, HEADERS, { Range: "bytes=0-15" }),
      redirect: "follow",
    }, 4000);
    if (r.status !== 200 && r.status !== 206) return null;
    const ct = String(r.headers.get("content-type") || "").toLowerCase();
    if (BAD_CT_RE.test(ct)) return null;
    const cr = r.headers.get("content-range") || "";
    const totalM = cr.match(/\/(\d+)$/);
    const sizeBytes = totalM ? parseInt(totalM[1], 10) : parseInt(r.headers.get("content-length") || "0", 10);
    if (sizeBytes > 0 && sizeBytes < min) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    const isMkv = b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    const mp4Box = b.length >= 8 ? String.fromCharCode(b[4], b[5], b[6], b[7]) : "";
    const isMp4 = mp4Box === "ftyp" || mp4Box === "moov" || mp4Box === "moof" || mp4Box === "styp" || mp4Box === "sidx";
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

async function resolveHubCloud(hcUrl, referer, isVCloud) {
  try {
    const startUrl = isVCloud ? normalizeVCloud(hcUrl) : normalizeHubCloud(hcUrl);
    const hcPage = await getText(startUrl, { Referer: referer || MDRIVE_BASE + "/" }, 7000);
    const titleM = hcPage.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const headerM = hcPage.text.match(/class="[^"]*card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const filename = stripTags((headerM && headerM[1]) || (titleM && titleM[1]) || "");

    const genM =
      hcPage.text.match(/["'](https?:\/\/[^"']*(?:hubcloud|vcloud)\.php[^"']*)["']/i) ||
      hcPage.text.match(/id="download"[^>]*href=["'](https?:\/\/[^"']+)["']/i) ||
      hcPage.text.match(/href=["'](https?:\/\/[^"']*gamerxyt\.[^"']+)["']/i) ||
      hcPage.text.match(/(https?:\/\/hubcloud\.[^"'\s<>]+\/box\/[^"'\s<>]+\?t=[^"'\s<>]+)/i);
    if (!genM) return [];

    const genUrl = decodeEntities(genM[1]).trim();
    const gPage = await getText(genUrl, { Referer: hcPage.url }, 7000);

    const candidates = [];
    const seen = {};
    const aRe = /<a\b[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]{0,180}?)<\/a>/gi;
    let am;
    while ((am = aRe.exec(gPage.text))) {
      let url = decodeEntities(am[1]).trim();
      const text = stripTags(am[2]);
      if (!url || SKIP_BTN_RE.test(url) || SKIP_BTN_RE.test(text)) continue;

      const pdM = url.match(/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
      if (pdM) {
        if (pdM[1] === "negn6f") continue;
        url = "https://pixeldrain.com/api/file/" + pdM[1];
      }
      if (seen[url]) continue;

      if (
        pdM ||
        /r2\.cloudflarestorage\.com|\.r2\.dev|fsl|gpdl|workers\.dev|googleusercontent|pub-/i.test(url) ||
        /fsl|10gbps|direct\s*download|download\s*file|pixelserver/i.test(text)
      ) {
        seen[url] = true;
        const baseName = isVCloud ? "VCloud" : "HubCloud";
        const srv = pdM
          ? "PixelDrain"
          : /fslv2/i.test(text)
            ? "FSLv2 R2"
            : /fsl/i.test(text)
              ? "FSL R2"
              : /10gbps/i.test(text)
                ? "10Gbps"
                : baseName;
        const rank = /fsl/i.test(srv) ? 4 : pdM ? 3 : /10gbps/i.test(srv) ? 2 : 1;
        candidates.push({ url, server: srv, rank });
      }
    }

    candidates.sort((a, b) => b.rank - a.rank);

    const checked = await Promise.all(
      candidates.slice(0, 2).map(async (c) => {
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
    return checked.filter(Boolean);
  } catch (e) {
    return [];
  }
}

async function resolveGdFlix(gdUrl, referer) {
  try {
    const page = await getText(gdUrl, { Referer: referer || MDRIVE_BASE + "/" }, 8000);
    const h5M = page.text.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
    const titleM = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const filename = stripTags((h5M && h5M[1]) || (titleM && titleM[1]) || "")
      .replace(/^\s*GDFlix\s*\|\s*/i, "")
      .trim();

    const verified = [];
    const seen = {};

    // 1. Check inline pub-*.r2.dev and PixelDrain on /file/ page in parallel
    let r2Url = "";
    const r2Re = /https?:\/\/pub-[^"'\s<>]+\.r2\.dev\/[^"'\s<>]+/gi;
    let rm;
    while ((rm = r2Re.exec(page.text))) {
      const u = decodeEntities(rm[0]).trim();
      if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
      seen[u] = true;
      r2Url = u;
      break;
    }

    let pdUrl = "";
    const pdM = page.text.match(/https?:\/\/pixeldrain\.(?:com|dev)\/u\/([A-Za-z0-9]{7,12})/i);
    if (pdM && pdM[1] !== "negn6f") {
      const candPd = "https://pixeldrain.com/api/file/" + pdM[1];
      if (!seen[candPd]) {
        seen[candPd] = true;
        pdUrl = candPd;
      }
    }

    const [r2Ok, pdOk] = await Promise.all([
      r2Url ? verifyVideoUrl(r2Url, MIN_VIDEO_BYTES) : Promise.resolve(null),
      pdUrl ? verifyVideoUrl(pdUrl, MIN_VIDEO_BYTES) : Promise.resolve(null),
    ]);

    const pdVerified = pdOk ? {
      url: pdOk.url,
      server: "PixelDrain",
      filename,
      detectedSize: pdOk.detectedSize,
    } : null;

    if (r2Ok) {
      verified.push({
        url: r2Ok.url,
        server: "GDFlix R2",
        filename,
        detectedSize: r2Ok.detectedSize,
      });
      if (pdVerified) verified.push(pdVerified);
      return verified;
    }

    // 2. Follow /cloud/ page only when no direct R2 link was verified on /file/
    const cloudM = page.text.match(/href=["']((?:https?:\/\/[^"']*)?\/cloud\/[^"']+)["']/i);
    if (cloudM) {
      const cloudUrl = resolveAbs(page.url, decodeEntities(cloudM[1]).trim());
      try {
        const cPage = await getText(cloudUrl, { Referer: page.url }, 5500);
        const cloudCands = [];
        const aRe = /href=["'](https?:\/\/[^"']+)["']/gi;
        let am;
        while ((am = aRe.exec(cPage.text))) {
          const u = decodeEntities(am[1]).trim();
          if (!u || seen[u] || SKIP_BTN_RE.test(u)) continue;
          if (/workers\.dev/i.test(u)) {
            seen[u] = true;
            cloudCands.push({ url: u, server: "GDFlix Cloud", rank: 3 });
          } else if (/cloudpaglu\.|\.r2\.dev/i.test(u)) {
            seen[u] = true;
            cloudCands.push({ url: u, server: "GDFlix Quick", rank: 2 });
          } else if (/googleusercontent\.com/i.test(u)) {
            seen[u] = true;
            cloudCands.push({ url: u, server: "GDFlix GUC", rank: 1 });
          }
        }
        cloudCands.sort((a, b) => b.rank - a.rank);
        const cloudChecked = await Promise.all(
          cloudCands.slice(0, 2).map(async (c) => {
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
        for (const item of cloudChecked) {
          if (item) verified.push(item);
        }
      } catch (e) {}
    }

    if (pdVerified) verified.push(pdVerified);
    return verified.slice(0, 2);
  } catch (e) {
    return [];
  }
}

async function resolveHubDrive(hdUrl, referer) {
  try {
    const page = await getText(hdUrl, { Referer: referer || MDRIVE_BASE + "/" }, 5500);
    const re = /https?:\/\/[^"'\s<>]*hubcloud\.[^"'\s<>]+/gi;
    let m;
    while ((m = re.exec(page.text))) {
      const hcUrl = decodeEntities(m[0]).trim();
      if (!hcUrl || /\/tg\/go/i.test(hcUrl) || SKIP_BTN_RE.test(hcUrl)) continue;
      const out = await resolveHubCloud(hcUrl, page.url, false);
      if (out.length) return out;
    }
    return [];
  } catch (e) {
    return [];
  }
}

async function resolveOxxFile(oxxUrl, referer) {
  try {
    const codeM = String(oxxUrl || "").match(/\/s\/([A-Za-z0-9_-]+)/);
    if (!codeM) return [];
    const code = codeM[1];
    const r0 = await fetchT(oxxUrl, { headers: Object.assign({}, HEADERS, { Referer: referer || MDRIVE_BASE + "/" }), redirect: "follow" }, 5500);
    if (!r0.ok) return [];
    const origin = originOf(r0.url || oxxUrl);
    if (!origin) return [];

    const meta = await getJson(`${origin}/api/s/${code}`, { Referer: r0.url || oxxUrl }, 5500);
    if (!meta || !meta.hasHubcloud) return [];

    const rh = await fetchT(`${origin}/api/s/${code}/hubcloud/`, {
      headers: Object.assign({}, HEADERS, { Referer: r0.url || oxxUrl }),
      redirect: "manual",
    }, 5500);
    const loc = rh.headers.get("location") || "";
    const rawTarget = loc ? resolveAbs(origin + "/", loc) : (rh.url || "");
    if (!rawTarget || !/hubcloud\./i.test(rawTarget)) return [];
    return await resolveHubCloud(normalizeHubCloud(rawTarget), r0.url || oxxUrl, false);
  } catch (e) {
    return [];
  }
}

async function resolveFastDl(fdlUrl, referer) {
  try {
    const page = await getText(fdlUrl, { Referer: referer || MDRIVE_BASE + "/" }, 5500);
    const gucM = page.text.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^"'\s<>]+/i);
    if (!gucM) return [];
    const u = decodeEntities(gucM[0]).trim();
    const ok = await verifyVideoUrl(u, MIN_VIDEO_BYTES);
    if (!ok) return [];
    return [{
      url: ok.url,
      server: "FastDL",
      filename: "",
      detectedSize: ok.detectedSize,
    }];
  } catch (e) {
    return [];
  }
}

async function resolveMirrorJob(job) {
  if (job.host === "gdflix") return await resolveGdFlix(job.url, job.referer);
  if (job.host === "hubcloud") return await resolveHubCloud(job.url, job.referer, false);
  if (job.host === "oxxfile") return await resolveOxxFile(job.url, job.referer);
  if (job.host === "hubdrive") return await resolveHubDrive(job.url, job.referer);
  if (job.host === "fastdl") return await resolveFastDl(job.url, job.referer);
  if (job.host === "vcloud") return await resolveHubCloud(job.url, job.referer, true);
  return [];
}

// ── Stream Formatting & Main Flow ────────────────────────────────────────────

function qRankOf(q) {
  const tok = String(q || "").toUpperCase();
  if (tok === "4K" || tok === "2160P") return QUALITY_RANK["2160p"];
  return QUALITY_RANK[String(q || "").toLowerCase()] || QUALITY_RANK[q] || 0;
}

function formatStream(entry, job, displayTitle, postAudioCtx, origLang) {
  const metaText = `${entry.filename || ""} ${job.label || ""}`;
  const quality = job.quality !== "HD" ? job.quality : extractQuality(entry.filename);
  const size = job.size || extractSize(entry.filename) || entry.detectedSize || "";
  const codec = /hevc|x265|h\.?265/i.test(metaText) ? "HEVC" : "x264";
  const fmt = /\.mp4(\?|$)/i.test(entry.url) || /\.mp4$/i.test(entry.filename || "") ? "mp4" : "mkv";
  const qLabel = quality === "2160p" ? "4K" : quality;
  const audioInfo = resolveStreamAudio(entry, job, postAudioCtx, origLang);

  return {
    name: `Movies4u [${entry.server}] (${qLabel})`,
    title: displayTitle,
    description: [
      displayTitle,
      `${qLabel} • ${codec} • ${fmt.toUpperCase()}`,
      `Source: Movies4u • ${entry.server}`,
      size ? `💾 ${size}` : "",
      `🎧 Audio: ${audioInfo}`,
    ].filter(Boolean).join("\n"),
    url: entry.url,
    quality: qLabel,
    size: size || undefined,
    headers: {},
    subtitles: [],
    provider: "movies4u",
    type: fmt,
  };
}

function dedupeAndSort(list) {
  const seen = {};
  const out = [];
  for (const s of list) {
    if (!s || !s.url || seen[s.url]) continue;
    seen[s.url] = true;
    out.push(s);
  }
  out.sort((a, b) => qRankOf(b.quality) - qRankOf(a.quality));
  return out;
}

async function getStreamsInner(tmdbId, mediaType, season, episode, partial, emitStream) {
  const startedAt = Date.now();
  try {
    const isSeries = mediaType === "tv" || mediaType === "series";
    const info = await fetchTmdbInfo(tmdbId, isSeries);
    if (!info) return [];

    const candidates = await searchMovies4u(info, isSeries, season);
    if (!candidates.length) return [];

    const displayTitle =
      info.titles[0] +
      (info.year ? ` (${info.year})` : "") +
      (isSeries && season && episode ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "");

    for (const cand of candidates) {
      if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 2500) break;

      const vaultItems = parsePostVaults(cand.content, isSeries, season, cand.title);
      if (!vaultItems.length) continue;

      const vaults = await fetchMdriveVaults(vaultItems, cand.link);
      if (!vaults.length) continue;

      const allJobs = [];
      for (const v of vaults) {
        const jobs = parseVaultMirrors(v, isSeries, season, episode);
        for (const j of jobs) allJobs.push(j);
      }
      if (!allJobs.length) continue;

      // Group mirror jobs by quality tier (prefer non-HEVC, highest quality first, max 3 tiers)
      const tierMap = {};
      const tierList = [];
      for (const j of allJobs) {
        const qKey = j.quality || "HD";
        if (!tierMap[qKey]) {
          tierMap[qKey] = { quality: qKey, rank: QUALITY_RANK[qKey] || 0, jobs: [] };
          tierList.push(tierMap[qKey]);
        }
        tierMap[qKey].jobs.push(j);
      }
      tierList.sort((a, b) => b.rank - a.rank);

      const postAudioCtx = extractPostAudioContext(cand.title, cand.content);
      const pickedTiers = tierList.slice(0, 3);

      await Promise.all(
        pickedTiers.map(async (tier) => {
          if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 1500) return;

          // Deduplicate mirror URLs within the tier & skip HubDrive if HubCloud is present
          const hasHubCloud = tier.jobs.some((j) => j.host === "hubcloud");
          const seenMirror = {};
          const jobs = [];
          for (const j of tier.jobs) {
            if (hasHubCloud && j.host === "hubdrive") continue;
            if (seenMirror[j.url]) continue;
            seenMirror[j.url] = true;
            jobs.push(j);
          }
          jobs.sort((a, b) => {
            if (a.hevc !== b.hevc) return (a.hevc ? 1 : 0) - (b.hevc ? 1 : 0);
            return b.rank - a.rank;
          });

          // Try mirrors sequentially within this quality tier; stop once a verified stream succeeds
          for (const job of jobs) {
            if (Date.now() - startedAt > OVERALL_DEADLINE_MS - 1500) break;
            const entries = await resolveMirrorJob(job);
            if (entries.length) {
              for (const entry of entries) {
                emitStream(formatStream(entry, job, displayTitle, postAudioCtx, info.origLang));
              }
              break;
            }
          }
        })
      );

      if (partial.length) {
        return dedupeAndSort(partial);
      }
    }

    return dedupeAndSort(partial);
  } catch (e) {
    return dedupeAndSort(partial);
  }
}

function getStreams(tmdbId, mediaType, season, episode, onStream) {
  const partial = [];
  const emitStream = (s) => {
    if (!s) return;
    partial.push(s);
    if (typeof onStream === "function") {
      try { onStream(s); } catch (e) {}
    }
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(dedupeAndSort(partial));
    }, OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode, partial, emitStream).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve(dedupeAndSort(partial)); }
    );
  });
}

module.exports = { name: "movies4u", getStreams };
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}
