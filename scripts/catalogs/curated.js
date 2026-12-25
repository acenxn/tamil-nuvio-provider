/**
 * Curated custom catalogs for Tamil Nuvio.
 *
 * Builds 8 clean, focused Stremio/Nuvio catalog rows:
 *   1. latest-tamil-releases (movie)  - Latest Tamil Releases
 *   2. popular-tamil-movies  (movie)  - Popular Tamil Movies
 *   3. popular-tamil-series  (series) - Popular Tamil Series
 *   4. tamil-dubbed          (movie)  - Tamil Dubbed
 *   5. popular-anime         (series) - Popular Anime
 *   6. popular-cartoons      (series) - Popular Cartoons
 *   7. tamil-anime           (series) - Tamil Anime
 *   8. tamil-cartoons        (series) - Tamil Cartoons
 */

"use strict";

const {
  tmdbGet,
  getTmdbById,
  searchTmdb,
  tmdbToMeta,
  getMetaOriginalLanguage,
  mapPool,
  dedupeMetas,
} = require("./tmdb");
const {
  enrichByTmdbIds,
  scrapeAnimeSalt,
  scrapeAnimeWorld,
  scrapeAnimeSky,
  scrapePirateXPlay,
  scrapeLs2allAnimes,
  scrapeThengaMoodi,
  scrapeTamilGun,
  scrapeTamilGunDubbed,
  scrapeTamilYogi,
  scrapeTamilYogiDubbed,
  scrapeMovieRulz,
  scrapeTamilCrow,
  scrapeIndia4Movies,
  scrapeMoviesda,
  scrape4KHDHub,
  scrapeHDHub4u,
  scrapeEinthusan,
} = require("./providers");

const CURATED_CATALOG_DEFS = [
  { id: "latest-tamil-releases", type: "movie",  name: "Latest Tamil Releases" },
  { id: "popular-tamil-movies",  type: "movie",  name: "Popular Tamil Movies" },
  { id: "popular-tamil-series",  type: "series", name: "Popular Tamil Series" },
  { id: "tamil-dubbed",          type: "movie",  name: "Tamil Dubbed" },
  { id: "popular-anime",         type: "series", name: "Popular Anime" },
  { id: "popular-cartoons",      type: "series", name: "Popular Cartoons" },
  { id: "tamil-anime",           type: "series", name: "Tamil Anime" },
  { id: "tamil-cartoons",        type: "series", name: "Tamil Cartoons" },
];

// Iconic Tamil-dubbed TV cartoons (Chutti TV, CN Tamil, Hungama Tamil, Disney XD Tamil, Nick Tamil, Pogo Tamil)
const TAMIL_CARTOON_TITLES = [
  { title: "Ben 10", year: 2005, tmdbId: 4686 },
  { title: "Ben 10: Alien Force", year: 2008, tmdbId: 6594 },
  { title: "Ben 10: Ultimate Alien", year: 2010, tmdbId: 33134 },
  { title: "Ben 10: Omniverse", year: 2012, tmdbId: 44374 },
  { title: "Jackie Chan Adventures", year: 2000, tmdbId: 240 },
  { title: "Avatar: The Last Airbender", year: 2005, tmdbId: 246 },
  { title: "The Legend of Korra", year: 2012, tmdbId: 33880 },
  { title: "Doraemon", year: 2005 },
  { title: "Crayon Shin-chan", year: 1992 },
  { title: "Pokémon", year: 1997, tmdbId: 60572 },
  { title: "Ninja Hattori-kun", year: 1981 },
  { title: "Oggy and the Cockroaches", year: 1998 },
  { title: "Tom and Jerry", year: 1940 },
  { title: "Mr. Bean: The Animated Series", year: 2002 },
  { title: "Kick Buttowski: Suburban Daredevil", year: 2010 },
  { title: "Phineas and Ferb", year: 2007 },
  { title: "Ultimate Spider-Man", year: 2012 },
  { title: "The Avengers: Earth's Mightiest Heroes", year: 2010 },
  { title: "Miraculous: Tales of Ladybug & Cat Noir", year: 2015 },
  { title: "Shaun the Sheep", year: 2007 },
  { title: "Courage the Cowardly Dog", year: 1999 },
  { title: "Chhota Bheem", year: 2008 },
  { title: "Motu Patlu", year: 2012 },
  { title: "SpongeBob SquarePants", year: 1999 },
  { title: "We Bare Bears", year: 2015 },
  { title: "Adventure Time", year: 2010 },
  { title: "Gravity Falls", year: 2012 },
  { title: "Teen Titans", year: 2003 },
  { title: "Slugterra", year: 2012 },
  { title: "Johnny Test", year: 2005 },
  { title: "Dexter's Laboratory", year: 1996 },
  { title: "The Powerpuff Girls", year: 1998 },
  { title: "Scooby-Doo, Where Are You!", year: 1969 },
  { title: "Transformers: Prime", year: 2010 },
  { title: "Beyblade", year: 2001 },
  { title: "Beyblade: Metal Fusion", year: 2009 },
  { title: "Perman", year: 1983 },
  { title: "Heidi, Girl of the Alps", year: 1974 },
  { title: "Zig & Sharko", year: 2010 },
  { title: "The Pink Panther Show", year: 1969 },
  { title: "Ed, Edd n Eddy", year: 1999 },
  { title: "Samurai Jack", year: 2001 },
  { title: "Danny Phantom", year: 2004 },
  { title: "Kim Possible", year: 2002 },
  { title: "Kung Fu Panda: Legends of Awesomeness", year: 2011 },
  { title: "DreamWorks Dragons", year: 2012 },
  { title: "Masha and the Bear", year: 2009 },
  { title: "Dragon Booster", year: 2004, tmdbId: 2158 },
  { title: "Timon & Pumbaa", year: 1995, tmdbId: 3918 },
  { title: "Power Rangers", year: 1993, tmdbId: 2328 },
  { title: "The Jungle Book", year: 2010 },
  { title: "Horrid Henry", year: 2006 },
  { title: "Bluey", year: 2018 },
  { title: "Supa Strikas", year: 2009 },
];

// Popular Hollywood & Pan-Indian Tamil-dubbed hits (appended after live-scraped dubbed releases)
const TAMIL_DUBBED_CLASSICS = [
  { title: "Pushpa: The Rule - Part 2", year: 2024 },
  { title: "Pushpa: The Rise", year: 2021 },
  { title: "Kalki 2898 AD", year: 2024 },
  { title: "Salaar: Part 1 - Ceasefire", year: 2023 },
  { title: "K.G.F: Chapter 2", year: 2022 },
  { title: "K.G.F: Chapter 1", year: 2018 },
  { title: "RRR", year: 2022 },
  { title: "Baahubali 2: The Conclusion", year: 2017 },
  { title: "Baahubali: The Beginning", year: 2015 },
  { title: "Devara: Part 1", year: 2024 },
  { title: "Hanu-Man", year: 2024 },
  { title: "Manjummel Boys", year: 2024 },
  { title: "Aavesham", year: 2024 },
  { title: "Premalu", year: 2024 },
  { title: "Marco", year: 2024 },
  { title: "Kantara", year: 2022 },
  { title: "Jawan", year: 2023 },
  { title: "Animal", year: 2023 },
  { title: "Deadpool & Wolverine", year: 2024 },
  { title: "Avengers: Endgame", year: 2019 },
  { title: "Avengers: Infinity War", year: 2018 },
  { title: "Spider-Man: No Way Home", year: 2021 },
  { title: "Avatar: The Way of Water", year: 2022 },
  { title: "Avatar", year: 2009 },
  { title: "Godzilla x Kong: The New Empire", year: 2024 },
  { title: "Venom: The Last Dance", year: 2024 },
  { title: "Fast X", year: 2023 },
  { title: "John Wick: Chapter 4", year: 2023 },
  { title: "Mission: Impossible - Dead Reckoning Part One", year: 2023 },
  { title: "Jurassic World Dominion", year: 2022 },
  { title: "Transformers: Rise of the Beasts", year: 2023 },
  { title: "The Batman", year: 2022 },
  { title: "Doctor Strange in the Multiverse of Madness", year: 2022 },
  { title: "Thor: Love and Thunder", year: 2022 },
  { title: "Black Panther: Wakanda Forever", year: 2022 },
  { title: "Dune: Part Two", year: 2024 },
  { title: "Oppenheimer", year: 2023 },
  { title: "Interstellar", year: 2014 },
  { title: "Inception", year: 2010 },
  { title: "The Dark Knight", year: 2008 },
];

function interleaveMetas(lists) {
  const out = [];
  const maxLen = lists.reduce((m, l) => Math.max(m, (l && l.length) || 0), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const l of lists) {
      if (l && i < l.length) out.push(l[i]);
    }
  }
  return dedupeMetas(out);
}

/**
 * Query TMDB /discover/<ep> across multiple pages and enrich with IMDb IDs + full details.
 */
async function discoverTmdbMetas(stremioType, query, pages = 4, { requirePoster = true } = {}) {
  const ep = stremioType === "series" || stremioType === "tv" ? "tv" : "movie";
  const pageNums = Array.from({ length: pages }, (_, i) => i + 1);
  const pageResults = await Promise.all(
    pageNums.map((p) => tmdbGet(`/discover/${ep}?${query}&page=${p}`).catch(() => null))
  );

  const raw = [];
  const seen = new Set();
  for (const data of pageResults) {
    const list = (data && Array.isArray(data.results)) ? data.results : [];
    for (const item of list) {
      if (!item || !item.id || seen.has(item.id)) continue;
      if (requirePoster && !item.poster_path) continue;
      seen.add(item.id);
      raw.push(item);
    }
  }

  const enriched = await mapPool(raw, 10, async (item) => {
    const d = await getTmdbById(item.id, ep);
    return tmdbToMeta(d || item, stremioType);
  });

  return dedupeMetas(enriched);
}

/**
 * Enrich a curated title list (using known tmdbId when present, else searchTmdb).
 */
async function enrichCuratedList(entries, stremioType, concurrency = 8) {
  const metas = await mapPool(entries, concurrency, async (e) => {
    if (!e || (!e.tmdbId && !e.title)) return null;
    const d = e.tmdbId
      ? await getTmdbById(e.tmdbId, stremioType)
      : await searchTmdb(e.title, stremioType, e.year || null);
    if (!d) return null;
    return tmdbToMeta(d, stremioType, {
      name: e.title,
      releaseInfo: e.year ? String(e.year) : "",
    });
  });
  return dedupeMetas(metas);
}

async function safeScrape(name, fn) {
  const t0 = Date.now();
  try {
    const res = await fn();
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const count = Array.isArray(res)
      ? res.length
      : ((res && res.movie ? res.movie.length : 0) + (res && res.series ? res.series.length : 0));
    console.log(`  [src] ${name.padEnd(16)} ${count} items (${sec}s)`);
    return { ok: true, data: res, error: null };
  } catch (err) {
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const msg = err && err.message ? err.message : String(err);
    console.warn(`  [src] ${name.padEnd(16)} FAILED (${sec}s): ${msg}`);
    return { ok: false, data: null, error: msg };
  }
}

/**
 * Build all 8 curated catalogs in one coordinated run (reusing shared scrapes).
 * Returns { catalogs: { [id]: MetaPreview[] }, sources: { [name]: { ok, error } } }.
 */
async function buildAllCuratedCatalogs() {
  const today = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getUTCFullYear();

  console.log("[1/2] Fetching live provider feeds & TMDB discover pages in parallel...");

  const [
    // Live Tamil movie sites
    moviesda,
    tamilgun,
    tamilyogi,
    tamilcrow,
    india4movies,
    einthusan,
    // Live Tamil dubbed sites
    tamilgunDubbed,
    tamilyogiDubbed,
    hub4k,
    hdhub4u,
    movierulz,
    // Live Tamil anime & cartoon sites
    animesalt,
    animeworld,
    animesky,
    piratexplay,
    ls2allanimes,
    thengamoodi,
    // TMDB Discover feeds
    tmdbLatestTamil,
    tmdbPopTamilMovies1,
    tmdbPopTamilMovies2,
    tmdbPopTamilSeries1,
    tmdbPopTamilSeries2,
    tmdbPopAnime1,
    tmdbPopAnime2,
    tmdbPopCartoons1,
    tmdbPopCartoons2,
    // Curated fallback/supplement lists
    curatedTamilCartoons,
    curatedTamilDubbed,
  ] = await Promise.all([
    safeScrape("moviesda", scrapeMoviesda),
    safeScrape("tamilgun", scrapeTamilGun),
    safeScrape("tamilyogi", scrapeTamilYogi),
    safeScrape("tamilcrow", scrapeTamilCrow),
    safeScrape("india4movies", scrapeIndia4Movies),
    safeScrape("einthusan", scrapeEinthusan),
    safeScrape("tamilgun-dub", scrapeTamilGunDubbed),
    safeScrape("tamilyogi-dub", scrapeTamilYogiDubbed),
    safeScrape("4khdhub", scrape4KHDHub),
    safeScrape("hdhub4u", scrapeHDHub4u),
    safeScrape("movierulz", scrapeMovieRulz),
    safeScrape("animesalt", scrapeAnimeSalt),
    safeScrape("animeworld", scrapeAnimeWorld),
    safeScrape("animesky", scrapeAnimeSky),
    safeScrape("piratexplay", scrapePirateXPlay),
    safeScrape("ls2allanimes", scrapeLs2allAnimes),
    safeScrape("thengamoodi", scrapeThengaMoodi),
    discoverTmdbMetas(
      "movie",
      `with_original_language=ta&sort_by=primary_release_date.desc&primary_release_date.lte=${today}&vote_count.gte=1`,
      4
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=ta&sort_by=popularity.desc&vote_count.gte=25",
      4
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=ta&sort_by=vote_count.desc&vote_count.gte=50",
      3
    ),
    discoverTmdbMetas(
      "series",
      "with_original_language=ta&without_genres=10763,10764,10766,10767&sort_by=popularity.desc&vote_count.gte=2",
      4
    ),
    discoverTmdbMetas(
      "series",
      "with_original_language=ta&without_genres=10763,10764,10766,10767&sort_by=vote_count.desc",
      3
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=ja&sort_by=popularity.desc&vote_count.gte=50",
      4
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=ja&sort_by=vote_count.desc",
      2
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=en&sort_by=popularity.desc&vote_count.gte=50",
      4
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=en&sort_by=vote_count.desc",
      2
    ),
    enrichCuratedList(TAMIL_CARTOON_TITLES, "series", 8),
    enrichCuratedList(TAMIL_DUBBED_CLASSICS, "movie", 8),
  ]);

  console.log("[2/2] Assembling 8 curated catalogs...");

  const getMovies = (r) => (r && r.ok && r.data && Array.isArray(r.data.movie) ? r.data.movie : []);
  const getSeries = (r) => (r && r.ok && r.data && Array.isArray(r.data.series) ? r.data.series : []);
  const getArr = (r) => (r && r.ok && Array.isArray(r.data) ? r.data : []);

  const isNativeTamil = (m) => {
    const lang = getMetaOriginalLanguage(m.id);
    return !lang || lang === "ta";
  };
  const isNotTamil = (m) => {
    const lang = getMetaOriginalLanguage(m.id);
    return lang && lang !== "ta";
  };
  const isRecent = (m) => {
    const y = Number(m.releaseInfo || 0);
    return y >= currentYear - 1;
  };

  // 1. Latest Tamil Releases (freshly scraped streamable Tamil releases + TMDB latest Tamil)
  const tamilSiteMovieLists = [
    getMovies(moviesda).filter(isNativeTamil),
    getMovies(tamilgun).filter(isNativeTamil),
    getMovies(tamilyogi).filter(isNativeTamil),
    getMovies(tamilcrow).filter(isNativeTamil),
    getMovies(india4movies).filter(isNativeTamil),
    getMovies(einthusan).filter(isNativeTamil),
  ];
  const recentScrapedTamil = interleaveMetas(tamilSiteMovieLists.map((l) => l.filter(isRecent)));
  const olderScrapedTamil = interleaveMetas(tamilSiteMovieLists.map((l) => l.filter((m) => !isRecent(m))));
  const latestTamilReleases = dedupeMetas([
    ...recentScrapedTamil,
    ...tmdbLatestTamil,
    ...olderScrapedTamil,
  ]).slice(0, 150);

  // 2. Popular Tamil Movies
  const popularTamilMovies = dedupeMetas([
    ...tmdbPopTamilMovies1,
    ...tmdbPopTamilMovies2,
  ]).slice(0, 150);

  // 3. Popular Tamil Series
  const popularTamilSeries = dedupeMetas([
    ...tmdbPopTamilSeries1,
    ...tmdbPopTamilSeries2,
  ]).slice(0, 150);

  // 4. Tamil Dubbed (non-Tamil movies dubbed in Tamil from live sites + curated dubbed hits)
  const liveDubbed = interleaveMetas([
    getArr(tamilgunDubbed).filter(isNotTamil),
    getArr(tamilyogiDubbed).filter(isNotTamil),
    getMovies(hub4k).filter(isNotTamil),
    getMovies(hdhub4u).filter(isNotTamil),
    getMovies(india4movies).filter(isNotTamil),
    getMovies(movierulz).filter(isNotTamil),
  ]);
  const tamilDubbed = dedupeMetas([
    ...liveDubbed,
    ...curatedTamilDubbed,
  ]).slice(0, 150);

  // 5. Popular Anime
  const popularAnime = dedupeMetas([
    ...tmdbPopAnime1,
    ...tmdbPopAnime2,
  ]).slice(0, 150);

  // 6. Popular Cartoons
  const popularCartoons = dedupeMetas([
    ...tmdbPopCartoons1,
    ...tmdbPopCartoons2,
  ]).slice(0, 150);

  // 7. Tamil Anime (live Tamil-dubbed anime series from our 5 anime providers; exclude Western cartoons)
  const animeSeriesLists = [
    getSeries(animesalt),
    getSeries(animeworld),
    getSeries(animesky),
    getSeries(piratexplay),
    getSeries(ls2allanimes),
  ];
  const isAsianAnime = (m) => {
    const lang = getMetaOriginalLanguage(m.id);
    const genres = Array.isArray(m.genres) ? m.genres : [];
    const isAnim = !genres.length || genres.includes("Animation");
    return Boolean(isAnim && (!lang || lang === "ja" || lang === "zh" || lang === "ko"));
  };
  const isWesternCartoon = (m) => {
    const lang = getMetaOriginalLanguage(m.id);
    const genres = Array.isArray(m.genres) ? m.genres : [];
    const isAnim = genres.includes("Animation");
    return Boolean(isAnim && lang && lang !== "ja" && lang !== "zh" && lang !== "ko");
  };
  const tamilAnime = interleaveMetas(
    animeSeriesLists.map((l) => l.filter(isAsianAnime))
  ).slice(0, 150);

  // 8. Tamil Cartoons (ThengaMoodi + Western cartoons from anime/cartoon providers + curated Tamil TV cartoons)
  const scrapedCartoons = interleaveMetas([
    getSeries(thengamoodi),
    ...animeSeriesLists.map((l) => l.filter(isWesternCartoon)),
  ]);
  const tamilCartoons = dedupeMetas([
    ...scrapedCartoons,
    ...curatedTamilCartoons,
  ]).slice(0, 120);

  const catalogs = {
    "latest-tamil-releases": latestTamilReleases,
    "popular-tamil-movies":  popularTamilMovies,
    "popular-tamil-series":  popularTamilSeries,
    "tamil-dubbed":          tamilDubbed,
    "popular-anime":         popularAnime,
    "popular-cartoons":      popularCartoons,
    "tamil-anime":           tamilAnime,
    "tamil-cartoons":        tamilCartoons,
  };

  const sources = {
    moviesda:        { ok: moviesda.ok, error: moviesda.error },
    tamilgun:        { ok: tamilgun.ok, error: tamilgun.error },
    tamilyogi:       { ok: tamilyogi.ok, error: tamilyogi.error },
    tamilcrow:       { ok: tamilcrow.ok, error: tamilcrow.error },
    india4movies:    { ok: india4movies.ok, error: india4movies.error },
    einthusan:       { ok: einthusan.ok, error: einthusan.error },
    "tamilgun-dub":  { ok: tamilgunDubbed.ok, error: tamilgunDubbed.error },
    "tamilyogi-dub": { ok: tamilyogiDubbed.ok, error: tamilyogiDubbed.error },
    "4khdhub":       { ok: hub4k.ok, error: hub4k.error },
    hdhub4u:         { ok: hdhub4u.ok, error: hdhub4u.error },
    movierulz:       { ok: movierulz.ok, error: movierulz.error },
    animesalt:       { ok: animesalt.ok, error: animesalt.error },
    animeworld:      { ok: animeworld.ok, error: animeworld.error },
    animesky:        { ok: animesky.ok, error: animesky.error },
    piratexplay:     { ok: piratexplay.ok, error: piratexplay.error },
    ls2allanimes:    { ok: ls2allanimes.ok, error: ls2allanimes.error },
    thengamoodi:     { ok: thengamoodi.ok, error: thengamoodi.error },
  };

  return { catalogs, sources };
}

module.exports = {
  CURATED_CATALOG_DEFS,
  buildAllCuratedCatalogs,
};
