/**
 * Live Cinemeta-style TMDB/IMDb Catalog & Meta Engine for Tamil Nuvio.
 *
 * 100% TMDB/IMDb powered (zero provider/site scraping):
 *   - 8 curated catalogs with infinite pagination (skip), genre filtering, and search
 *   - Full Stremio Cinemeta-compatible /meta/<type>/<id>.json with logos, backdrops,
 *     cast, director, trailers, ratings, and full TV episode lists (videos)
 *   - In-memory LRU TTL caching for instant repeat responses
 */

"use strict";

const TMDB_KEY = process.env.TMDB_API_KEY || "1865f43a0549ca50d341dd9ab8b29f49";
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];
const IMG_POSTER = "https://image.tmdb.org/t/p/w500";
const IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";
const IMG_LOGO = "https://image.tmdb.org/t/p/w500";
const IMG_STILL = "https://image.tmdb.org/t/p/w500";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CATALOG_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const META_CACHE_TTL_MS = 6 * 60 * 60 * 1000;    // 6 hours
const ID_CACHE_TTL_MS = 24 * 60 * 60 * 1000;     // 24 hours

// ── Genre tables (Cinemeta-compatible dropdown options) ──────────────────────

const MOVIE_GENRE_TO_ID = {
  Action: 28,
  Adventure: 12,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Drama: 18,
  Family: 10751,
  Fantasy: 14,
  History: 36,
  Horror: 27,
  Mystery: 9648,
  Romance: 10749,
  "Sci-Fi": 878,
  Thriller: 53,
};

const TV_GENRE_TO_ID = {
  "Action & Adventure": 10759,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Drama: 18,
  Family: 10751,
  Kids: 10762,
  Mystery: 9648,
  "Sci-Fi & Fantasy": 10765,
};

const ANIME_GENRE_TO_ID = {
  "Action & Adventure": 10759,
  Comedy: 35,
  Drama: 18,
  Mystery: 9648,
  "Sci-Fi & Fantasy": 10765,
  Kids: 10762,
};

const CARTOON_GENRE_TO_ID = {
  "Action & Adventure": 10759,
  Comedy: 35,
  Family: 10751,
  Kids: 10762,
  Mystery: 9648,
  "Sci-Fi & Fantasy": 10765,
};

const GENRE_ID_TO_NAME = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
  27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-Fi",
  10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western",
  10759: "Action & Adventure", 10762: "Kids", 10763: "News", 10764: "Reality",
  10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics",
};

const MOVIE_GENRES = Object.keys(MOVIE_GENRE_TO_ID);
const TV_GENRES = Object.keys(TV_GENRE_TO_ID);
const ANIME_GENRES = Object.keys(ANIME_GENRE_TO_ID);
const CARTOON_GENRES = Object.keys(CARTOON_GENRE_TO_ID);

// Official Tamil-dubbed anime TMDB IDs (Crunchyroll IN, Sony YAY, Netflix IN, Cartoon Network Tamil)
const TAMIL_ANIME_TMDB_IDS = [
  127532, // Solo Leveling
  31910,  // Naruto Shippuden
  46260,  // Naruto
  85937,  // Demon Slayer: Kimetsu no Yaiba
  95479,  // JUJUTSU KAISEN
  37854,  // One Piece
  12971,  // Dragon Ball Z
  62715,  // Dragon Ball Super
  1429,   // Attack on Titan
  13916,  // Death Note
  240411, // Dan Da Dan
  207468, // Kaiju No. 8
  88803,  // Vinland Saga
  120089, // SPY x FAMILY
  65930,  // My Hero Academia
  46298,  // Hunter x Hunter
  114410, // Chainsaw Man
  30984,  // Bleach
  73223,  // Black Clover
  86031,  // Dr. STONE
  131041, // BLUE LOCK
  88046,  // Fire Force
  105009, // Tokyo Revengers
  204832, // MASHLE: MAGIC AND MUSCLES
  112613, // Ranking of Kings
  205050, // Shangri-La Frontier
  223500, // WIND BREAKER
  97860,  // Tower of God
  209867, // Frieren: Beyond Journey's End
  207332, // SAKAMOTO DAYS
  220542, // The Apothecary Diaries
  67075,  // Mob Psycho 100
  63926,  // One-Punch Man
  60863,  // Haikyu!!
  31911,  // Fullmetal Alchemist: Brotherhood
  61459,  // Parasyte -the maxim-
  46261,  // Fairy Tail
  42912,  // Inazuma Eleven
  25707,  // Captain Tsubasa
  226688, // Beyblade X
];

// Official Tamil-dubbed cartoon TMDB IDs (Chutti TV, CN Tamil, Hungama, Disney XD, Nick, Pogo, Sony YAY)
const TAMIL_CARTOON_TMDB_IDS = [
  4686,   // Ben 10 (2005)
  6040,   // Ben 10: Alien Force
  31109,  // Ben 10: Ultimate Alien
  46922,  // Ben 10: Omniverse
  65733,  // Doraemon (2005)
  30623,  // Crayon Shin-chan
  60572,  // Pokémon
  240,    // Jackie Chan Adventures
  80885,  // Ninja Hattori-kun
  2777,   // Oggy and the Cockroaches
  47480,  // The Tom and Jerry Show
  2530,   // Mr. Bean: The Animated Series
  246,    // Avatar: The Last Airbender
  33880,  // The Legend of Korra
  17572,  // Kick Buttowski: Suburban Daredevil
  1877,   // Phineas and Ferb
  34391,  // Marvel's Ultimate Spider-Man
  33623,  // The Avengers: Earth's Mightiest Heroes
  65334,  // Miraculous: Tales of Ladybug & Cat Noir
  3902,   // Shaun the Sheep
  2085,   // Courage the Cowardly Dog
  32035,  // Chhota Bheem
  70058,  // Motu Patlu
  387,    // SpongeBob SquarePants
  63401,  // We Bare Bears
  15260,  // Adventure Time
  40075,  // Gravity Falls
  604,    // Teen Titans (2003)
  46994,  // Slugterra
  1769,   // Johnny Test
  4229,   // Dexter's Laboratory
  607,    // The Powerpuff Girls
  926,    // Scooby-Doo, Where Are You!
  32910,  // Transformers: Prime
  65739,  // Perman
  29452,  // Heidi, Girl of the Alps
  39952,  // Zig and Sharko
  114772, // The All New Pink Panther Show
  606,    // Ed, Edd n Eddy
  2723,   // Samurai Jack
  2309,   // Danny Phantom
  2345,   // Kim Possible
  39898,  // Kung Fu Panda: Legends of Awesomeness
  44305,  // DreamWorks Dragons
  46080,  // Masha and the Bear
  2826,   // Dragon Booster
  4429,   // Timon and Pumbaa
  82728,  // Bluey
  43183,  // Horrid Henry
  74866,  // Supa Strikas
  38693,  // Ninjago: Masters of Spinjitzu
  57532,  // PAW Patrol
];

const CURATED_CATALOG_DEFS = [
  {
    type: "movie",
    id: "latest-tamil-releases",
    name: "Latest Tamil Releases",
    extra: [
      { name: "genre", isRequired: false, options: MOVIE_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
  {
    type: "movie",
    id: "popular-tamil-movies",
    name: "Popular Tamil Movies",
    extra: [
      { name: "genre", isRequired: false, options: MOVIE_GENRES },
      { name: "skip", isRequired: false },
      { name: "search", isRequired: false },
    ],
  },
  {
    type: "series",
    id: "popular-tamil-series",
    name: "Popular Tamil Series",
    extra: [
      { name: "genre", isRequired: false, options: TV_GENRES },
      { name: "skip", isRequired: false },
      { name: "search", isRequired: false },
    ],
  },
  {
    type: "movie",
    id: "tamil-dubbed",
    name: "Tamil Dubbed",
    extra: [
      { name: "genre", isRequired: false, options: MOVIE_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
  {
    type: "series",
    id: "popular-anime",
    name: "Popular Anime",
    extra: [
      { name: "genre", isRequired: false, options: ANIME_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
  {
    type: "series",
    id: "popular-cartoons",
    name: "Popular Cartoons",
    extra: [
      { name: "genre", isRequired: false, options: CARTOON_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
  {
    type: "series",
    id: "tamil-anime",
    name: "Tamil Anime",
    extra: [
      { name: "genre", isRequired: false, options: ANIME_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
  {
    type: "series",
    id: "tamil-cartoons",
    name: "Tamil Cartoons",
    extra: [
      { name: "genre", isRequired: false, options: CARTOON_GENRES },
      { name: "skip", isRequired: false },
    ],
  },
];

// ── Simple bounded LRU TTL cache ─────────────────────────────────────────────

function createCache(defaultTtlMs, maxEntries) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (Date.now() > hit.expiresAt) {
        map.delete(key);
        return undefined;
      }
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key, value, ttlMs = defaultTtlMs) {
      if (map.has(key)) map.delete(key);
      map.set(key, { value, expiresAt: Date.now() + ttlMs });
      while (map.size > maxEntries) {
        map.delete(map.keys().next().value);
      }
    },
  };
}

const catalogCache = createCache(CATALOG_CACHE_TTL_MS, 500);
const metaCache = createCache(META_CACHE_TTL_MS, 1000);
const extIdCache = createCache(ID_CACHE_TTL_MS, 6000);
const itemDetailCache = createCache(META_CACHE_TTL_MS, 1000);

// ── TMDB HTTP helpers ────────────────────────────────────────────────────────

async function tmdbGet(pathAndQuery, timeoutMs = 8000) {
  const sep = pathAndQuery.includes("?") ? "&" : "?";
  for (const host of TMDB_HOSTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${host}${pathAndQuery}${sep}api_key=${TMDB_KEY}`, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) return await res.json();
    } catch (_) {
      clearTimeout(timer);
    }
  }
  return null;
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      try {
        results[cur] = await fn(items[cur], cur);
      } catch (_) {
        results[cur] = null;
      }
    }
  }
  const count = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: count }, () => worker()));
  return results;
}

async function getImdbIdForTmdb(ep, tmdbId) {
  const key = `${ep}:${tmdbId}`;
  const cached = extIdCache.get(key);
  if (cached !== undefined) return cached;
  const data = await tmdbGet(`/${ep}/${tmdbId}/external_ids`, 5000);
  const imdb = data && typeof data.imdb_id === "string" && /^tt\d+$/.test(data.imdb_id)
    ? data.imdb_id
    : null;
  extIdCache.set(key, imdb);
  return imdb;
}

async function getTmdbItemSummary(ep, tmdbId) {
  const key = `sum:${ep}:${tmdbId}`;
  const cached = itemDetailCache.get(key);
  if (cached !== undefined) return cached;
  const d = await tmdbGet(`/${ep}/${tmdbId}?append_to_response=external_ids`, 6000);
  if (d && d.external_ids && /^tt\d+$/.test(d.external_ids.imdb_id || "")) {
    extIdCache.set(`${ep}:${tmdbId}`, d.external_ids.imdb_id);
  }
  itemDetailCache.set(key, d || null);
  return d || null;
}

function toMetaPreview(d, stremioType, imdbId) {
  if (!d || !d.id) return null;
  const name = d.title || d.name || "";
  if (!name) return null;
  const resolvedImdb = imdbId || (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null;
  const id = (resolvedImdb && /^tt\d+$/.test(resolvedImdb)) ? resolvedImdb : `tmdb:${d.id}`;

  const genres = Array.isArray(d.genres) && d.genres.length
    ? d.genres.map((g) => g && g.name).filter(Boolean)
    : Array.isArray(d.genre_ids)
      ? d.genre_ids.map((gid) => GENRE_ID_TO_NAME[gid]).filter(Boolean)
      : [];

  const meta = {
    id,
    type: stremioType,
    name,
    posterShape: "poster",
  };
  if (resolvedImdb && /^tt\d+$/.test(resolvedImdb)) meta.imdb_id = resolvedImdb;
  if (d.poster_path) meta.poster = `${IMG_POSTER}${d.poster_path}`;
  if (d.backdrop_path) meta.background = `${IMG_BACKDROP}${d.backdrop_path}`;
  const year = String(d.release_date || d.first_air_date || "").slice(0, 4);
  if (year) meta.releaseInfo = year;
  if (d.vote_average && Number(d.vote_average) > 0) {
    meta.imdbRating = Number(d.vote_average).toFixed(1);
  }
  if (genres.length) meta.genres = genres;
  if (d.overview) meta.description = String(d.overview).trim();
  return meta;
}

function dedupeMetas(metas) {
  const seen = new Set();
  const out = [];
  for (const m of metas) {
    if (!m || !m.id || !m.name || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

async function enrichTmdbResults(rawList, stremioType) {
  const ep = stremioType === "series" ? "tv" : "movie";
  const withPoster = (rawList || []).filter((x) => x && x.id && x.poster_path);
  const metas = await mapPool(withPoster, 10, async (item) => {
    const imdb = await getImdbIdForTmdb(ep, item.id);
    return toMetaPreview(item, stremioType, imdb);
  });
  return dedupeMetas(metas);
}

// ── Parse Stremio extra string ("genre=Action&skip=20" or "search=Leo") ──────

function parseExtra(extraStr) {
  const out = {};
  if (!extraStr) return out;
  for (const part of String(extraStr).split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch (_) {
      out[k] = v;
    }
  }
  return out;
}

// ── Live Cinemeta Catalog Resolver ───────────────────────────────────────────

async function getCatalog(type, catalogId, extraStr) {
  const extra = parseExtra(extraStr);
  const skip = Math.max(0, parseInt(extra.skip || "0", 10) || 0);
  const genre = extra.genre ? String(extra.genre).trim() : "";
  const search = extra.search ? String(extra.search).trim() : "";

  const cacheKey = `${type}:${catalogId}:${genre}:${search}:${skip}`;
  const cached = catalogCache.get(cacheKey);
  if (cached) return cached;

  const today = new Date().toISOString().slice(0, 10);
  const twelveMonthsAgo = new Date(Date.now() - 365 * 86400e3).toISOString().slice(0, 10);
  const page = Math.floor(skip / 20) + 1;

  let metas = [];

  // Handle Cinemeta-style Search
  if (search) {
    const ep = type === "series" ? "tv" : "movie";
    const data = await tmdbGet(`/search/${ep}?query=${encodeURIComponent(search)}&page=${page}`);
    const list = (data && Array.isArray(data.results)) ? data.results : [];
    // Gently surface Tamil titles first when tied in relevance, while keeping all hits
    list.sort((a, b) => {
      const aTa = a.original_language === "ta" ? 1 : 0;
      const bTa = b.original_language === "ta" ? 1 : 0;
      if (aTa !== bTa) return bTa - aTa;
      return (b.popularity || 0) - (a.popularity || 0);
    });
    metas = await enrichTmdbResults(list, type);
    const res = { metas };
    catalogCache.set(cacheKey, res, 30 * 60 * 1000);
    return res;
  }

  if (catalogId === "latest-tamil-releases" && type === "movie") {
    const gId = genre ? MOVIE_GENRE_TO_ID[genre] : null;
    const gParam = gId ? `&with_genres=${gId}` : "";
    const recent = await tmdbGet(
      `/discover/movie?with_original_language=ta&primary_release_date.gte=${twelveMonthsAgo}&primary_release_date.lte=${today}&vote_count.gte=2&sort_by=popularity.desc${gParam}&page=${page}`
    );
    let results = (recent && Array.isArray(recent.results)) ? recent.results : [];
    // If scrolling past recent 12-month pages, seamlessly continue with older releases by release date
    if (!results.length && recent && page > (recent.total_pages || 0)) {
      const olderPage = page - (recent.total_pages || 0);
      const older = await tmdbGet(
        `/discover/movie?with_original_language=ta&primary_release_date.lte=${twelveMonthsAgo}&vote_count.gte=10&sort_by=primary_release_date.desc${gParam}&page=${olderPage}`
      );
      results = (older && Array.isArray(older.results)) ? older.results : [];
    }
    metas = await enrichTmdbResults(results, "movie");
  } else if (catalogId === "popular-tamil-movies" && type === "movie") {
    const gId = genre ? MOVIE_GENRE_TO_ID[genre] : null;
    const gParam = gId ? `&with_genres=${gId}` : "";
    const data = await tmdbGet(
      `/discover/movie?with_original_language=ta&primary_release_date.lte=${today}&vote_count.gte=${gId ? 10 : 50}&sort_by=popularity.desc${gParam}&page=${page}`
    );
    metas = await enrichTmdbResults((data && data.results) || [], "movie");
  } else if (catalogId === "popular-tamil-series" && type === "series") {
    const gId = genre ? TV_GENRE_TO_ID[genre] : null;
    const gParam = gId ? `&with_genres=${gId}` : "";
    const data = await tmdbGet(
      `/discover/tv?with_original_language=ta&without_genres=10763,10764,10766,10767&first_air_date.lte=${today}&vote_count.gte=${gId ? 1 : 2}&sort_by=popularity.desc${gParam}&page=${page}`
    );
    metas = await enrichTmdbResults((data && data.results) || [], "series");
  } else if (catalogId === "tamil-dubbed" && type === "movie") {
    const gId = genre ? MOVIE_GENRE_TO_ID[genre] : null;
    const gParam = gId ? `&with_genres=${gId}` : "";
    const hwGenreParam = gId ? `&with_genres=${gId}` : "&with_genres=28|12|878|14|53";
    // Blend Pan-Indian (Telugu/Malayalam/Kannada/Hindi) + Hollywood India OTT blockbusters
    const [indian, hollywood] = await Promise.all([
      tmdbGet(
        `/discover/movie?with_original_language=te|ml|kn|hi&watch_region=IN&primary_release_date.lte=${today}&vote_count.gte=${gId ? 15 : 40}&sort_by=popularity.desc${gParam}&page=${page}`
      ),
      tmdbGet(
        `/discover/movie?with_original_language=en&watch_region=IN&with_watch_providers=8|119|122|2336&primary_release_date.lte=${today}&vote_count.gte=${gId ? 300 : 1000}&sort_by=popularity.desc${hwGenreParam}&page=${page}`
      ),
    ]);
    const listA = (indian && Array.isArray(indian.results)) ? indian.results : [];
    const listB = (hollywood && Array.isArray(hollywood.results)) ? hollywood.results : [];
    const blended = [];
    const maxLen = Math.max(listA.length, listB.length);
    for (let i = 0; i < maxLen && blended.length < 20; i++) {
      if (i < listA.length) blended.push(listA[i]);
      if (blended.length < 20 && i < listB.length) blended.push(listB[i]);
    }
    metas = await enrichTmdbResults(blended, "movie");
  } else if (catalogId === "popular-anime" && type === "series") {
    const gId = genre ? ANIME_GENRE_TO_ID[genre] : null;
    const genresParam = gId ? `16,${gId}` : "16";
    const data = await tmdbGet(
      `/discover/tv?with_genres=${genresParam}&with_original_language=ja&first_air_date.lte=${today}&vote_count.gte=${gId ? 30 : 100}&sort_by=popularity.desc&page=${page}`
    );
    metas = await enrichTmdbResults((data && data.results) || [], "series");
  } else if (catalogId === "popular-cartoons" && type === "series") {
    const gId = genre ? CARTOON_GENRE_TO_ID[genre] : null;
    const genresParam = gId ? `16,${gId}` : "16";
    const data = await tmdbGet(
      `/discover/tv?with_genres=${genresParam}&with_original_language=en&first_air_date.lte=${today}&vote_count.gte=${gId ? 30 : 100}&sort_by=popularity.desc&page=${page}`
    );
    metas = await enrichTmdbResults((data && data.results) || [], "series");
  } else if (catalogId === "tamil-anime" && type === "series") {
    const gId = genre ? ANIME_GENRE_TO_ID[genre] : null;
    if (!gId && skip < TAMIL_ANIME_TMDB_IDS.length) {
      const slice = TAMIL_ANIME_TMDB_IDS.slice(skip, skip + 20);
      const raw = await mapPool(slice, 10, (tid) => getTmdbItemSummary("tv", tid));
      metas = dedupeMetas(raw.map((d) => toMetaPreview(d, "series")));
    } else {
      const extraPage = gId ? page : Math.floor((skip - TAMIL_ANIME_TMDB_IDS.length) / 20) + 1;
      const genresParam = gId ? `16,${gId}` : "16";
      const data = await tmdbGet(
        `/discover/tv?with_genres=${genresParam}&with_original_language=ja&watch_region=IN&with_watch_providers=283|8|119&first_air_date.lte=${today}&vote_count.gte=${gId ? 20 : 50}&sort_by=popularity.desc&page=${extraPage}`
      );
      const curatedSet = gId ? new Set() : new Set(TAMIL_ANIME_TMDB_IDS);
      const filtered = ((data && data.results) || []).filter((x) => x && !curatedSet.has(x.id));
      metas = await enrichTmdbResults(filtered, "series");
    }
  } else if (catalogId === "tamil-cartoons" && type === "series") {
    const gId = genre ? CARTOON_GENRE_TO_ID[genre] : null;
    if (!gId && skip < TAMIL_CARTOON_TMDB_IDS.length) {
      const slice = TAMIL_CARTOON_TMDB_IDS.slice(skip, skip + 20);
      const raw = await mapPool(slice, 10, (tid) => getTmdbItemSummary("tv", tid));
      metas = dedupeMetas(raw.map((d) => toMetaPreview(d, "series")));
    } else {
      const extraPage = gId ? page : Math.floor((skip - TAMIL_CARTOON_TMDB_IDS.length) / 20) + 1;
      const genresParam = gId ? `16,10762,${gId}` : "16,10762";
      const data = await tmdbGet(
        `/discover/tv?with_genres=${genresParam}&watch_region=IN&first_air_date.lte=${today}&vote_count.gte=${gId ? 10 : 20}&sort_by=popularity.desc&page=${extraPage}`
      );
      const curatedSet = gId ? new Set() : new Set(TAMIL_CARTOON_TMDB_IDS);
      const filtered = ((data && data.results) || []).filter((x) => x && !curatedSet.has(x.id));
      metas = await enrichTmdbResults(filtered, "series");
    }
  }

  const res = { metas };
  if (metas.length) catalogCache.set(cacheKey, res);
  return res;
}

// ── Full Cinemeta-Style Meta Handler (/meta/<type>/<id>.json) ────────────────

async function resolveTmdbId(type, rawId) {
  const ep = type === "series" ? "tv" : "movie";
  if (/^tmdb:\d+$/i.test(rawId)) return rawId.split(":")[1];
  if (/^\d+$/.test(rawId)) return rawId;
  if (/^tt\d+$/i.test(rawId)) {
    const found = await tmdbGet(`/find/${encodeURIComponent(rawId)}?external_source=imdb_id`, 6000);
    if (!found) return null;
    const list = ep === "tv"
      ? [...(found.tv_results || []), ...(found.movie_results || [])]
      : [...(found.movie_results || []), ...(found.tv_results || [])];
    return list[0] && list[0].id ? String(list[0].id) : null;
  }
  return null;
}

async function getMeta(type, rawId) {
  const cacheKey = `${type}:${rawId}`;
  const cached = metaCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const ep = type === "series" ? "tv" : "movie";
  const tmdbId = await resolveTmdbId(type, rawId);
  if (!tmdbId) {
    metaCache.set(cacheKey, null, 15 * 60 * 1000);
    return null;
  }

  const d = await tmdbGet(
    `/${ep}/${tmdbId}?append_to_response=external_ids,credits,videos,images&include_image_language=en,ta,null`,
    8000
  );
  if (!d || !d.id) return null;

  const imdbId = (d.external_ids && /^tt\d+$/.test(d.external_ids.imdb_id || "") ? d.external_ids.imdb_id : null)
    || (/^tt\d+$/i.test(rawId) ? rawId : null);
  const canonicalId = imdbId || `tmdb:${d.id}`;

  const logos = (d.images && Array.isArray(d.images.logos)) ? d.images.logos : [];
  const logoObj = logos.find((l) => l.iso_639_1 === "en") || logos.find((l) => l.iso_639_1 === "ta") || logos[0];

  const genres = Array.isArray(d.genres) ? d.genres.map((g) => g.name).filter(Boolean) : [];
  const cast = (d.credits && Array.isArray(d.credits.cast))
    ? d.credits.cast.slice(0, 8).map((c) => c.name).filter(Boolean)
    : [];
  const crew = (d.credits && Array.isArray(d.credits.crew)) ? d.credits.crew : [];
  const directors = ep === "movie"
    ? crew.filter((c) => c.job === "Director").map((c) => c.name).filter(Boolean)
    : (Array.isArray(d.created_by) ? d.created_by.map((c) => c.name).filter(Boolean) : []);
  const writers = crew
    .filter((c) => c.job === "Writer" || c.job === "Screenplay" || c.job === "Story")
    .map((c) => c.name)
    .filter((v, i, arr) => v && arr.indexOf(v) === i)
    .slice(0, 4);

  const trailers = (d.videos && Array.isArray(d.videos.results))
    ? d.videos.results
        .filter((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"))
        .slice(0, 3)
        .map((v) => ({ source: v.key, type: v.type }))
    : [];

  const startYear = String(d.release_date || d.first_air_date || "").slice(0, 4);
  const endYear = ep === "tv" && d.status === "Ended" && d.last_air_date
    ? String(d.last_air_date).slice(0, 4)
    : "";
  const releaseInfo = ep === "tv" && startYear
    ? (endYear && endYear !== startYear ? `${startYear}–${endYear}` : `${startYear}–`)
    : startYear;

  const runtimeVal = ep === "movie"
    ? d.runtime
    : (Array.isArray(d.episode_run_time) && d.episode_run_time[0]) || (d.last_episode_to_air && d.last_episode_to_air.runtime);

  const meta = {
    id: canonicalId,
    type,
    name: d.title || d.name || "",
    posterShape: "poster",
    description: (d.overview || "").trim(),
    genres,
    cast,
    director: directors,
    writer: writers,
    releaseInfo,
    trailers,
  };
  if (imdbId) meta.imdb_id = imdbId;
  if (d.poster_path) meta.poster = `${IMG_POSTER}${d.poster_path}`;
  if (d.backdrop_path) meta.background = `${IMG_BACKDROP}${d.backdrop_path}`;
  if (logoObj && logoObj.file_path) meta.logo = `${IMG_LOGO}${logoObj.file_path}`;
  if (d.vote_average && Number(d.vote_average) > 0) meta.imdbRating = Number(d.vote_average).toFixed(1);
  if (runtimeVal) meta.runtime = `${runtimeVal} min`;
  if (d.release_date || d.first_air_date) meta.released = `${d.release_date || d.first_air_date}T00:00:00.000Z`;
  if (Array.isArray(d.production_countries) && d.production_countries[0]) {
    meta.country = d.production_countries.map((c) => c.name).join(", ");
  }

  // Fetch season/episode guide for series (Cinemeta videos[] format)
  if (ep === "tv" && Array.isArray(d.seasons)) {
    const regularSeasons = d.seasons
      .filter((s) => s && s.season_number > 0 && s.episode_count > 0)
      .slice(0, 25);
    const seasonsToFetch = regularSeasons.length
      ? regularSeasons
      : d.seasons.filter((s) => s && s.episode_count > 0).slice(0, 5);

    const seasonDataList = await mapPool(seasonsToFetch, 6, (s) =>
      tmdbGet(`/tv/${tmdbId}/season/${s.season_number}`, 7000)
    );

    const videos = [];
    for (const sd of seasonDataList) {
      if (!sd || !Array.isArray(sd.episodes)) continue;
      for (const e of sd.episodes) {
        if (!e || e.episode_number == null) continue;
        const vid = {
          id: `${canonicalId}:${e.season_number}:${e.episode_number}`,
          title: e.name || `Episode ${e.episode_number}`,
          season: e.season_number,
          episode: e.episode_number,
          overview: (e.overview || "").trim(),
        };
        if (e.still_path) vid.thumbnail = `${IMG_STILL}${e.still_path}`;
        if (e.air_date) vid.released = `${e.air_date}T00:00:00.000Z`;
        videos.push(vid);
      }
    }
    if (videos.length) meta.videos = videos;
  }

  metaCache.set(cacheKey, meta);
  return meta;
}

function buildCatalogsManifest(version) {
  return {
    id: "org.acenxn.tamilnuvio.catalogs",
    version: version || "1.0.0",
    name: "Tamil Cinemeta",
    description: "Cinemeta-style TMDB/IMDb catalogs & metadata for Tamil Movies, Tamil Series, Tamil Dubbed, Anime & Cartoons with genre filters, search, and episode guides.",
    logo: "https://www.google.com/s2/favicons?domain=www.themoviedb.org&sz=128",
    resources: [
      "catalog",
      { name: "meta", types: ["movie", "series"], idPrefixes: ["tt", "tmdb:"] },
    ],
    types: ["movie", "series"],
    idPrefixes: ["tt", "tmdb:"],
    catalogs: CURATED_CATALOG_DEFS,
  };
}

module.exports = {
  CURATED_CATALOG_DEFS,
  buildCatalogsManifest,
  getCatalog,
  getMeta,
};
