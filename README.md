# Tamil Nuvio Provider

Custom local scrapers for [Nuvio](https://github.com/tapframe/NuvioStreaming), structured like the All-in-One-Nuvio repository: a `manifest.json` index plus one self-contained JS file per provider.

## Install

1. Open **Nuvio** → **Settings → Local Scrapers**.
2. Add this repository URL:

   ```
   https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/manifest.json
   ```

3. Enable the scrapers you want.

### Catalogs (Home / Discover Rows)

Nuvio local scrapers (`providers/*.js`) provide streams only, so provider catalogues are published as a static Stremio-protocol addon under `addon/` (auto-refreshed every 6 hours via GitHub Actions):

1. Open **Nuvio** → **Settings → Addons → Add Addon**.
2. Paste the catalog manifest URL:

   ```
   https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/addon/manifest.json
   ```

3. Adds combined **Latest Movies** & **Latest Series** rows plus dedicated per-provider rows for all 9 providers (`AnimeSalt`, `AnimeWorld`, `PirateXPlay`, `Ls2allAnimes`, `ThengaMoodi`, `TamilGun`, `TamilYogi`, `TamilCrow`, `Einthusan`).

## Providers

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| **AnimeSalt** | animesalt.cx | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |
| **ThengaMoodi** | thengamoodi.blogspot.com | tv | MP4 (360p) | Tamil |
| **PirateXPlay** | piratexplay.cc | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |
| **TamilGun** | tamilgun.now | movie | HLS (m3u8) | Tamil |
| **TamilYogi** | 1tamilyogi.ro | movie, tv | HLS (m3u8), 480p/720p/1080p | Tamil |
| **TamilCrow** | 1tamilcrow.net | movie | MP4 480p/720p/1080p (OK.ru), HLS (VidHide, VOE) | Tamil |
| **Ls2allAnimes** | ls2allanimes.fun | movie, tv | MKV 480p/720p/1080p (some 2160p) | Tamil, Telugu, Hindi, English, Malayalam, Japanese |
| **Einthusan** | einthusan.tv (via einthusan.asaddon.com) | movie | MP4 720p/1080p | Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, Punjabi |
| **AnimeWorld** | watchanimeworld.one | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |

### Notes
- TMDB lookups go to `api.tmdb.org` first and fall back to `api.themoviedb.org`, because some ISPs (e.g. Jio) block the latter.
- **TamilGun**: `tamilgun.now` is blocked on some Indian ISPs; it returns nothing there unless you use a VPN/DNS change.
- **PirateXPlay**: matches titles by TMDB id. Returns Ravok and Vidmoly HLS streams. Abyss/Hydrax servers are skipped because their links only play inside Abyss's own web player. Handles shows that keep absolute episode numbers inside seasons (e.g. Naruto Shippuden).
- **TamilGun**: movies only; resolves the spirituallifewell (Next.js) and playallu (AES-signed API) players to HLS URLs. Needs the stream's `Referer`/`Origin` headers.
- **TamilYogi**: movies and web-series episodes. Resolves Vidara, Vidmoly, VidHide and Uqload embeds and lists each rendition (1080p/720p/480p) as its own stream. Abyss, player4me and dintezuvio uploads are skipped. Vidara links are tied to the IP that requested them.
- **TamilCrow**: movies only. Each film has OK.ru, VidHide and VOE players; OK.ru gives separate 1080p/720p/480p MP4s, VidHide and VOE give HLS. OK.ru and VOE links are tied to the IP that requested them and expire after a few hours.
- **Ls2allAnimes**: anime movies and series. The site's API (a Hugging Face Space) is keyed by TMDB id and lists one Telegram-backed file per quality; each is served as a plain range-capable MKV, so every quality is its own stream. Fan dubs that share a TMDB id show up tagged `[Fan Dub]`. Series that number episodes straight through on the site (Naruto S2 = episodes 27-52) are mapped from TMDB season/episode. All files come from one shared Telegram-backed server: when it is busy it can drop below the bitrate even 480p needs, and playback buffers; 480p/720p start most reliably.
- **AnimeSalt**: streams only play when the player sends the `Referer` / `Origin` headers included on each stream object (`ravok.buzz`). Not every title is available.
- **Ravok CDN fix (AnimeSalt, PirateXPlay)**: Ravok spreads video segments over several `as-cdnNN.top` hosts, and some ISPs block one of them (e.g. `as-cdn28.top`), which stops playback seconds in or with a connection reset / HTTP 403. Both providers test each host from the device; if any is unreachable they return `CDN fix` streams (1080p/720p/480p, all audio tracks) whose playlists are rewritten to use only reachable hosts, delivered as `data:` URLs (~270 KB per episode, ~1 MB per movie). The original link is kept as `(HLS, direct)`. On unblocked networks (or with WARP) only the direct link is returned.
- **ThengaMoodi**: classic Tamil-dubbed cartoons. Only titles with a matching Blogspot mirror return streams (e.g. Pokémon, Avatar work; Ben 10 may not). Links are googlevideo URLs that expire after roughly 8 hours.
- **Einthusan**: movies only, looked up by IMDb id through the public EinthusanTV Stremio addon, one stream per available dub (original language first). Links are signed `cdn1.einthusan.io` MP4s that expire after a while; they must be used unchanged.
- **AnimeWorld**: same site theme and Zephyrix player as AnimeSalt, so it shares AnimeSalt's extractors and the Ravok/as-cdn CDN fix. The Zephyrix embed only answers when the site is sent as `Referer`. Shows the site numbers straight through (Naruto: site S1 = eps 1-57, TMDB S1 = 1-52) are mapped by absolute episode number. The per-language Abyss "dub player" is skipped (Abyss links only play in its own web player).

## Repository layout

```
tamil-nuvio-provider/
├── manifest.json              # provider index read by Nuvio
├── providers/                 # built ES2016 bundles loaded by Nuvio
│   ├── animesalt.js
│   ├── animeworld.js
│   ├── einthusan.js
│   ├── ls2allanimes.js
│   ├── piratexplay.js
│   ├── tamilcrow.js
│   ├── tamilgun.js
│   ├── tamilyogi.js
│   └── thengamoodi.js
├── addon/                     # static Stremio-protocol catalog addon
│   ├── manifest.json
│   ├── health.json
│   └── catalog/
│       ├── movie/
│       └── series/
├── src/
│   └── providers/             # provider source files (transpiled to providers/)
├── scripts/
│   ├── build/
│   │   ├── build.js           # transpile src/providers -> providers
│   │   └── validate-manifest.js # check manifest, providers, and catalogs
│   ├── test/
│   │   ├── test-provider.js   # run one provider from the CLI
│   │   └── nuvio-sandbox.js   # emulate the Nuvio plugin runtime
│   └── catalogs/
│       ├── sync-catalogs.js   # refresh addon/ catalogs for all providers
│       ├── providers.js       # per-provider catalog definitions
│       └── tmdb.js            # TMDB lookup and deduplication helpers
├── tools/
│   └── python/                # standalone Python API clients (not loaded by Nuvio)
│       ├── animesalt/
│       ├── piratexplay/
│       ├── tamilcrow/
│       └── tamilyogi/
├── .github/
│   └── workflows/
│       └── sync-catalogs.yml  # scheduled 6-hour catalog refresh
├── .agents/
│   └── environment.json       # automatic environment setup
├── package.json
└── README.md
```

## Provider contract

Each file in `providers/` exports:

```js
getStreams(tmdbId, mediaType, season, episode) // → Promise<Stream[]>
```

`mediaType` is `"movie"` or `"tv"`; `season`/`episode` are used for `tv`. Each stream is an object like:

```js
{ name, title, url, quality, headers?, provider }
```

Providers may use `cheerio-without-node-native` and `crypto-js`, which Nuvio supplies at runtime.

## Development

```powershell
npm install
npm run build                                   # src/providers -> providers (what Nuvio loads)
npm run sync-catalogs                           # refresh addon/ catalogs for all 9 providers
npm run validate
npm run sandbox -- piratexplay 31910 tv 1 1     # run a provider the way Nuvio does (QuickJS rules, 60 s limit)
```

## Adding a provider

1. Add `src/providers/<id>.js` exporting `getStreams`, then `npm run build`.
2. Add an entry to `manifest.json` (`id`, `name`, `description`, `version`, `supportedTypes`, `filename`, `enabled`, `formats`, `logo`, `contentLanguage`).
3. Run `npm run validate`, commit and push. Bump the entry's `version` when you change a provider so Nuvio refreshes it.

## Disclaimer

For educational use. These scrapers only read publicly reachable pages; no content is hosted here.
