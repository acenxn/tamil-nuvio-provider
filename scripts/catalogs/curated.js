/**
 * Curated custom catalogs for Tamil Nuvio.
 *
 * All 8 catalogs are built purely from TMDB with strict IMDb (tt...) IDs only —
 * zero provider-site scraping — so every catalog item resolves across all
 * installed addons (Cinemeta, Torrentio, Moviesda, Tamil Nuvio, etc.):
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
  isImdbId,
  mapPool,
  dedupeMetas,
} = require("./tmdb");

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
  { title: "Ben 10: Alien Force", year: 2008, tmdbId: 6040 },
  { title: "Ben 10: Ultimate Alien", year: 2010 },
  { title: "Ben 10: Omniverse", year: 2012 },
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
  { title: "Dragon Booster", year: 2004, tmdbId: 2826 },
  { title: "Timon & Pumbaa", year: 1995, tmdbId: 4429 },
  { title: "Power Rangers", year: 1993, tmdbId: 2328 },
  { title: "The Jungle Book", year: 2010 },
  { title: "Horrid Henry", year: 2006 },
  { title: "Bluey", year: 2018 },
  { title: "Supa Strikas", year: 2009 },
];

// Iconic anime series popular with Tamil-dubbed releases
const TAMIL_ANIME_TITLES = [
  { title: "Naruto", year: 2002 },
  { title: "Naruto Shippuden", year: 2007 },
  { title: "One Piece", year: 1999 },
  { title: "Dragon Ball Z", year: 1989 },
  { title: "Dragon Ball Super", year: 2015 },
  { title: "Dragon Ball", year: 1986 },
  { title: "Attack on Titan", year: 2013 },
  { title: "Demon Slayer: Kimetsu no Yaiba", year: 2019 },
  { title: "Jujutsu Kaisen", year: 2020 },
  { title: "Solo Leveling", year: 2024 },
  { title: "Death Note", year: 2006 },
  { title: "One-Punch Man", year: 2015 },
  { title: "My Hero Academia", year: 2016 },
  { title: "Bleach", year: 2004 },
  { title: "Hunter x Hunter", year: 2011 },
  { title: "Chainsaw Man", year: 2022 },
  { title: "SPY x FAMILY", year: 2022 },
  { title: "Fullmetal Alchemist: Brotherhood", year: 2009 },
  { title: "Tokyo Revengers", year: 2021 },
  { title: "BLUELOCK", year: 2022 },
  { title: "Black Clover", year: 2017 },
  { title: "Boruto: Naruto Next Generations", year: 2017 },
  { title: "Vinland Saga", year: 2019 },
  { title: "Dr. STONE", year: 2019 },
  { title: "Kaiju No. 8", year: 2024 },
  { title: "DAN DA DAN", year: 2024 },
  { title: "Sakamoto Days", year: 2025 },
  { title: "Wind Breaker", year: 2024 },
  { title: "Mashle: Magic and Muscles", year: 2023 },
  { title: "Haikyu!!", year: 2014 },
  { title: "Inazuma Eleven", year: 2008 },
  { title: "Beyblade", year: 2001 },
  { title: "Pokémon", year: 1997, tmdbId: 60572 },
  { title: "Doraemon", year: 2005 },
  { title: "Crayon Shin-chan", year: 1992 },
  { title: "Digimon Adventure", year: 1999 },
  { title: "Yu-Gi-Oh!", year: 2000 },
  { title: "Fairy Tail", year: 2009 },
  { title: "Sword Art Online", year: 2012 },
  { title: "Tokyo Ghoul", year: 2014 },
  { title: "Mob Psycho 100", year: 2016 },
  { title: "Fire Force", year: 2019 },
  { title: "The Seven Deadly Sins", year: 2014 },
  { title: "Steins;Gate", year: 2011 },
  { title: "Code Geass: Lelouch of the Rebellion", year: 2006 },
  { title: "Cowboy Bebop", year: 1998 },
  { title: "Re:ZERO -Starting Life in Another World-", year: 2016 },
  { title: "That Time I Got Reincarnated as a Slime", year: 2018 },
  { title: "The Rising of the Shield Hero", year: 2019 },
  { title: "Overlord", year: 2015 },
  { title: "Frieren: Beyond Journey's End", year: 2023 },
  { title: "Oshi no Ko", year: 2023 },
  { title: "Baki", year: 2018 },
  { title: "Hajime no Ippo", year: 2000 },
  { title: "Captain Tsubasa", year: 2018 },
  { title: "Gintama", year: 2006 },
  { title: "JoJo's Bizarre Adventure", year: 2012 },
];

// Popular Hollywood & Pan-Indian Tamil-dubbed hits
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
 * Query TMDB /discover/<ep> across multiple pages and keep only items with IMDb tt... IDs.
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
    return tmdbToMeta(d || item, stremioType, {}, { requireImdb: true });
  });

  return dedupeMetas(enriched.filter((m) => m && isImdbId(m.id)));
}

/**
 * Enrich a curated title list via TMDB and keep only items with IMDb tt... IDs.
 */
async function enrichCuratedList(entries, stremioType, concurrency = 8) {
  const metas = await mapPool(entries, concurrency, async (e) => {
    if (!e || (!e.tmdbId && !e.title)) return null;
    const d = e.tmdbId
      ? await getTmdbById(e.tmdbId, stremioType)
      : await searchTmdb(e.title, stremioType, e.year || null);
    if (!d) return null;
    return tmdbToMeta(
      d,
      stremioType,
      {
        name: e.title,
        releaseInfo: e.year ? String(e.year) : "",
      },
      { requireImdb: true }
    );
  });
  return dedupeMetas(metas.filter((m) => m && isImdbId(m.id)));
}

/**
 * Build all 8 curated catalogs purely from TMDB with strict IMDb tt... IDs only.
 * Returns { catalogs: { [id]: MetaPreview[] }, sources: { tmdb: { ok, error } } }.
 */
async function buildAllCuratedCatalogs() {
  const today = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getUTCFullYear();

  console.log("[1/2] Fetching pure TMDB discover feeds & curated lists in parallel...");

  const [
    tmdbLatestTamilQuality,
    tmdbLatestTamilMore,
    tmdbPopTamilMovies1,
    tmdbPopTamilMovies2,
    tmdbPopTamilSeries1,
    tmdbPopTamilSeries2,
    tmdbPanIndianHits,
    tmdbHollywoodAction,
    curatedTamilDubbed,
    tmdbPopAnime1,
    tmdbPopAnime2,
    tmdbPopCartoons1,
    tmdbPopCartoons2,
    curatedTamilAnime,
    tmdbTopAnime,
    curatedTamilCartoons,
    tmdbKidsCartoons,
  ] = await Promise.all([
    discoverTmdbMetas(
      "movie",
      `with_original_language=ta&primary_release_date.lte=${today}&primary_release_date.gte=${currentYear - 1}-01-01&sort_by=primary_release_date.desc&vote_count.gte=3`,
      5
    ),
    discoverTmdbMetas(
      "movie",
      `with_original_language=ta&primary_release_date.lte=${today}&sort_by=primary_release_date.desc&vote_count.gte=1`,
      5
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=ta&sort_by=popularity.desc&vote_count.gte=25",
      5
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=ta&sort_by=vote_count.desc&vote_count.gte=50",
      4
    ),
    discoverTmdbMetas(
      "series",
      "with_original_language=ta&without_genres=10763,10764,10766,10767&sort_by=popularity.desc&vote_count.gte=2",
      5
    ),
    discoverTmdbMetas(
      "series",
      "with_original_language=ta&without_genres=10763,10764,10766,10767&sort_by=vote_count.desc",
      4
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=te|ml|kn|hi&sort_by=popularity.desc&vote_count.gte=50",
      5
    ),
    discoverTmdbMetas(
      "movie",
      "with_original_language=en&with_genres=28|12|878&sort_by=popularity.desc&vote_count.gte=500",
      4
    ),
    enrichCuratedList(TAMIL_DUBBED_CLASSICS, "movie", 8),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=ja&sort_by=popularity.desc&vote_count.gte=50",
      5
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=ja&sort_by=vote_count.desc",
      3
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=en&sort_by=popularity.desc&vote_count.gte=50",
      5
    ),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=en&sort_by=vote_count.desc",
      3
    ),
    enrichCuratedList(TAMIL_ANIME_TITLES, "series", 8),
    discoverTmdbMetas(
      "series",
      "with_genres=16&with_original_language=ja&sort_by=vote_count.desc&vote_count.gte=200",
      5
    ),
    enrichCuratedList(TAMIL_CARTOON_TITLES, "series", 8),
    discoverTmdbMetas(
      "series",
      "with_genres=16,10762&sort_by=popularity.desc&vote_count.gte=20",
      4
    ),
  ]);

  console.log("[2/2] Assembling 8 pure TMDB/IMDb catalogs...");

  const latestTamilReleases = dedupeMetas([
    ...tmdbLatestTamilQuality,
    ...tmdbLatestTamilMore,
  ]).slice(0, 150);

  const popularTamilMovies = dedupeMetas([
    ...tmdbPopTamilMovies1,
    ...tmdbPopTamilMovies2,
  ]).slice(0, 150);

  const popularTamilSeries = dedupeMetas([
    ...tmdbPopTamilSeries1,
    ...tmdbPopTamilSeries2,
  ]).slice(0, 150);

  const tamilDubbed = dedupeMetas([
    ...interleaveMetas([tmdbPanIndianHits, tmdbHollywoodAction]),
    ...curatedTamilDubbed,
  ]).slice(0, 150);

  const popularAnime = dedupeMetas([
    ...tmdbPopAnime1,
    ...tmdbPopAnime2,
  ]).slice(0, 150);

  const popularCartoons = dedupeMetas([
    ...tmdbPopCartoons1,
    ...tmdbPopCartoons2,
  ]).slice(0, 150);

  const tamilAnime = dedupeMetas([
    ...curatedTamilAnime,
    ...tmdbTopAnime,
  ]).slice(0, 150);

  const tamilCartoons = dedupeMetas([
    ...curatedTamilCartoons,
    ...tmdbKidsCartoons,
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

  return {
    catalogs,
    sources: {
      tmdb: { ok: true, error: null },
    },
  };
}

module.exports = {
  CURATED_CATALOG_DEFS,
  buildAllCuratedCatalogs,
};
