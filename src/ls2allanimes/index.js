// Ls2allAnimes (ls2allanimes.fun) provider.
//
// The site is a React SPA over a JSON API hosted on a Hugging Face Space. Titles
// are keyed by TMDB id, and each movie (or each episode) lists its Telegram-backed
// files per quality (480p / 720p / 1080p ...). The API serves every file at
//   <API>/stream/<file id>/<file name>
// as a plain, range-capable MKV/MP4, so each quality becomes one Nuvio stream.
//
// Flow: TMDB title -> /api/search -> entries whose tmdb_id + media_type match
// (one TMDB id can have several entries, e.g. a fan dub) -> /api/id/<tmdb>?doc_id=
// -> movie.telegram[] or seasons[s].episodes[e].telegram[].

const { parseMediaSpecs } = require("../_shared/media-specs");
const TMDB_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const API = "https://ls2allanimesource-ls2allanimes-api.hf.space";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = {
  "User-Agent": UA,
  Accept: "application/json, text/plain, */*",
  Origin: "https://www.ls2allanimes.fun",
  Referer: "https://www.ls2allanimes.fun/",
};
const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1 };
const LANGS = { ta: "Tamil", te: "Telugu", hi: "Hindi", en: "English", ml: "Malayalam", kn: "Kannada", ja: "Japanese", bn: "Bengali", ko: "Korean" };

function fetchT(url, options, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + url)), ms || 8000);
    fetch(url, options).then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// Hugging Face rate-limits per IP, and VPN exits such as Cloudflare WARP are shared
// by many users, so a 429/5xx or a stalled request is retried before giving up.
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function getJson(url, tries) {
  const n = tries || 3;
  for (let i = 0; i < n; i++) {
    try {
      const res = await fetchT(url, { headers: HEADERS }, 10000);
      if (res.ok) {
        const j = await res.json();
        if (j) return j;
      } else if (res.status < 429 && res.status !== 408) {
        return null; // 404 etc.: retrying will not help
      }
    } catch (e) {}
    if (i < n - 1) await sleep(1200 * (i + 1));
  }
  return null;
}

async function tmdbFetch(pathAndQuery) {
  for (const base of TMDB_HOSTS) {
    const j = await getJson(base + pathAndQuery, 1);
    if (j) return j;
  }
  return null;
}

function normQuality(q, name) {
  const m = String(q || "").match(/(\d{3,4})p/i) || String(name || "").match(/\b(2160|1440|1080|720|480|360|240)p\b/i);
  if (m) return m[1] + "p";
  if (/4k|2160/i.test(String(q) + name)) return "2160p";
  return "Unknown";
}

async function findEntries(tmdbId, type, titles) {
  const docs = new Map();
  const queries = Array.from(new Set(titles.filter(Boolean)));
  const pages = await Promise.all(queries.map((q) => getJson(`${API}/api/search/?query=${encodeURIComponent(q)}&page=1`)));
  for (const page of pages) {
    for (const r of (page && page.results) || []) {
      if (String(r.tmdb_id) === String(tmdbId) && r.media_type === type && r._id) docs.set(r._id, r);
    }
  }
  return Array.from(docs.keys());
}

// Long anime often number episodes absolutely on the site (Naruto S2 = episodes
// 27-52) while TMDB restarts each season at 1. Try, in order: the exact episode,
// the Nth episode of that season, then the absolute number worked out from TMDB's
// per-season episode counts, searched across every season.
function filesOf(detail, type, season, episode, tmdbSeasons) {
  if (!detail) return [];
  if (type === "movie") return detail.telegram || [];
  const seasons = detail.seasons || [];
  const has = (e) => e && e.telegram && e.telegram.length;
  const s = seasons.find((x) => Number(x.season_number) === Number(season));
  const eps = (s && s.episodes) || [];
  let e = eps.find((x) => Number(x.episode_number) === Number(episode));
  if (has(e)) return e.telegram;
  if (eps.length) {
    const first = Math.min.apply(null, eps.map((x) => Number(x.episode_number) || Infinity));
    if (first > 1 && isFinite(first)) {
      e = eps.find((x) => Number(x.episode_number) === first + Number(episode) - 1);
      if (has(e)) return e.telegram;
    }
  }
  if (tmdbSeasons && tmdbSeasons.length) {
    let abs = Number(episode);
    for (const ts of tmdbSeasons) {
      if (ts.season_number > 0 && ts.season_number < Number(season)) abs += ts.episode_count || 0;
    }
    for (const x of seasons) {
      e = (x.episodes || []).find((y) => Number(y.episode_number) === abs);
      if (has(e)) return e.telegram;
    }
  }
  return [];
}

async function getStreamsInner(tmdbId, mediaType, season, episode) {
  const type = mediaType === "tv" ? "tv" : "movie";
  if (type === "tv" && (season == null || episode == null)) return [];

  const info = await tmdbFetch(`/${type}/${tmdbId}?api_key=${TMDB_KEY}`);
  const titles = info ? [info.title || info.name, info.original_title || info.original_name] : [];

  // Search hits pin the exact entries; the bare /api/id/<tmdb> lookup is a fallback
  // for when TMDB is unreachable or the site's title differs from TMDB's.
  const docIds = await findEntries(tmdbId, type, titles);
  const lookups = docIds.map((id) => `${API}/api/id/${tmdbId}?doc_id=${encodeURIComponent(id)}`);
  if (!lookups.length) lookups.push(`${API}/api/id/${tmdbId}`);
  const details = await Promise.all(lookups.map(getJson));

  const streams = [];
  const seen = new Set();
  for (const d of details) {
    if (!d || (d.media_type && d.media_type !== type)) continue;
    for (const f of filesOf(d, type, season, episode, info && info.seasons)) {
      if (!f || !f.id || seen.has(f.id)) continue;
      seen.add(f.id);
      const name = f.name || `${d.title || "video"}.mkv`;
      const quality = normQuality(f.quality, name);
      const langs = (f.languages || []).map((l) => LANGS[l] || l).join(", ");
      const extra = /fan ?dub/i.test(d.title || "") ? " [Fan Dub]" : "";
      const cleanName = name.replace(/^\[[^\]]*\]\s*/, "");
      const specs = parseMediaSpecs(name, { container: "MKV", quality });
      const desc = [
        `🎬 ${cleanName}`,
        `🎞️ ${specs.video.join(" • ")}`,
        specs.audio.length ? `🔊 ${specs.audio.join(" • ")}` : "",
        f.size ? `📦 ${f.size}` : "",
        `⚡ Source: Ls2allAnimes${extra}`,
        langs ? `🎧 Audio: ${langs}` : "",
      ].filter(Boolean).join("\n");
      const displayQuality = langs ? `${quality} • MKV\n🎧 ${langs}` : `${quality} • MKV`;
      streams.push({
        name: `Ls2allAnimes ${quality}${extra}`,
        title: [cleanName, [f.size, langs].filter(Boolean).join(" | ")].filter(Boolean).join("\n"),
        description: desc,
        url: `${API}/stream/${f.id}/${encodeURIComponent(name)}`,
        quality: displayQuality,
        size: f.size || undefined,
        filename: name,
        headers: { "User-Agent": UA },
        subtitles: [],
        provider: "ls2allanimes",
        type: "direct",
      });
    }
    if (d.manual_stream_url && /^https?:\/\//.test(d.manual_stream_url) && !seen.has(d.manual_stream_url)) {
      seen.add(d.manual_stream_url);
      const isHls = /m3u8/i.test(d.manual_stream_url);
      const desc = [
        d.title ? `🎬 ${d.title}` : "",
        `🎞️ Auto • ${isHls ? "HLS" : "Direct"}`,
        "⚡ Source: Ls2allAnimes",
      ].filter(Boolean).join("\n");
      streams.push({
        name: "Ls2allAnimes Auto",
        title: d.title || "",
        description: desc,
        url: d.manual_stream_url,
        quality: "Auto",
        headers: { "User-Agent": UA },
        subtitles: [],
        provider: "ls2allanimes",
        type: isHls ? "hls" : "direct",
      });
    }
  }
  const qRank = (q) => QUALITY_RANK[(String(q || "").match(/\b(2160p|1440p|1080p|720p|480p|360p|240p)\b/i) || [])[1]] || 0;
  streams.sort((a, b) => qRank(b.quality) - qRank(a.quality));
  return streams;
}


// Overall deadline: keep the whole call well under Nuvio's 60 s plugin limit,
// even when the Space is cold-starting or a host is silently blocked.
const OVERALL_DEADLINE_MS = 25000;
function getStreams(tmdbId, mediaType, season, episode) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), OVERALL_DEADLINE_MS);
    getStreamsInner(tmdbId, mediaType, season, episode).then(
      (r) => { clearTimeout(timer); resolve(r || []); },
      () => { clearTimeout(timer); resolve([]); });
  });
}

module.exports = { getStreams };
