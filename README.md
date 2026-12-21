# Tamil Nuvio Provider

Custom local scrapers for [Nuvio](https://github.com/tapframe/NuvioStreaming), structured like [cb-providers](https://github.com/SA7ANI/cb-providers): a `manifest.json` registry, provider sources in `src/<id>/`, and one self-contained bundle per provider in `providers/`.

## Install

1. Open **Nuvio** → **Settings → Local Scrapers**.
2. Add this repository URL:

   ```
   https://raw.githubusercontent.com/mr-robot-archive/tamil-nuvio-provider/refs/heads/main/manifest.json
   ```

3. Enable the scrapers you want.

### Catalogs (Home / Discover Rows)

Nuvio local scrapers (`providers/*.js`) provide streams only, so provider catalogues are published as a static Stremio-protocol addon under `addon/` (auto-refreshed every 6 hours via GitHub Actions):

1. Open **Nuvio** → **Settings → Addons → Add Addon**.
2. Paste the catalog manifest URL:

   ```
   https://raw.githubusercontent.com/mr-robot-archive/tamil-nuvio-provider/refs/heads/main/addon/manifest.json
   ```

3. Adds combined **Latest Movies** & **Latest Series** rows plus dedicated per-provider rows for all 9 providers (`AnimeSalt`, `AnimeWorld`, `PirateXPlay`, `Ls2allAnimes`, `ThengaMoodi`, `TamilGun`, `TamilYogi`, `MovieRulz`, `Einthusan`).

## Providers

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| **AnimeSalt** | animesalt.cx | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |
| **ThengaMoodi** | thengamoodi.blogspot.com | tv | MP4 (360p) | Tamil |
| **PirateXPlay** | piratexplay.cc | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |
| **TamilGun** | tamilgun.now | movie | HLS (m3u8) | Tamil |
| **TamilYogi** | 1tamilyogi.ro | movie, tv | HLS (m3u8), 480p/720p/1080p | Tamil |
| **MovieRulz** | 5movierulz.boutique | movie | HLS (m3u8) (StreamVin multi-audio, Streamlare, Filelions) | Tamil, Telugu, Malayalam, Hindi, English |
| **Ls2allAnimes** | ls2allanimes.fun | movie, tv | MKV 480p/720p/1080p (some 2160p) | Tamil, Telugu, Hindi, English, Malayalam, Japanese |
| **Einthusan** | einthusan.tv (via einthusan.asaddon.com) | movie | MP4 720p/1080p | Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, Punjabi |
| **AnimeWorld** | watchanimeworld.one | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |

### Notes
- TMDB lookups go to `api.tmdb.org` first and fall back to `api.themoviedb.org`, because some ISPs (e.g. Jio) block the latter.
- **TamilGun**: `tamilgun.now` is blocked on some Indian ISPs; it returns nothing there unless you use a VPN/DNS change.
- **PirateXPlay**: matches titles by TMDB id. Returns Ravok and Vidmoly HLS streams. Abyss/Hydrax servers are skipped because their links only play inside Abyss's own web player. Handles shows that keep absolute episode numbers inside seasons (e.g. Naruto Shippuden).
- **TamilGun**: movies only; resolves the spirituallifewell (Next.js) and playallu (AES-signed API) players to HLS URLs. Needs the stream's `Referer`/`Origin` headers.
- **TamilYogi**: movies and web-series episodes. Resolves Vidara, Vidmoly, VidHide and Uqload embeds and lists each rendition (1080p/720p/480p) as its own stream. Abyss, player4me and dintezuvio uploads are skipped. Vidara links are tied to the IP that requested them.
- **MovieRulz**: movies only (Tamil, Telugu, Malayalam, Hindi, English). Because the site's search endpoint is behind a Cloudflare challenge, it discovers titles via the open category listing pages (`/category/<lang>-featured` and `/category/<lang>-movies-<year>`) selected from TMDB's language and release year. Resolves StreamVin (FirePlayer multi-audio HLS), Streamlare (`vcdnlare`), and Filelions/VidHide embeds. Magnet links, EasySyncr, Uperbox and HGLink are skipped.
- **Ls2allAnimes**: anime movies and series. The site's API (a Hugging Face Space) is keyed by TMDB id and lists one Telegram-backed file per quality; each is served as a plain range-capable MKV, so every quality is its own stream. Fan dubs that share a TMDB id show up tagged `[Fan Dub]`. Series that number episodes straight through on the site (Naruto S2 = episodes 27-52) are mapped from TMDB season/episode. All files come from one shared Telegram-backed server: when it is busy it can drop below the bitrate even 480p needs, and playback buffers; 480p/720p start most reliably.
- **AnimeSalt**: streams only play when the player sends the `Referer` / `Origin` headers included on each stream object (`ravok.buzz`). Uses a direct episode/movie URL fast path (verified via `<h1>`) before falling back to search, skips unplayable Abyss embeds, and sends cookie-less Ravok `POST` requests with a GET+cookie fallback. Not every title is available.
- **Ravok CDN fix (AnimeSalt, PirateXPlay, AnimeWorld)**: Ravok spreads video segments over several `as-cdnNN.top` hosts, and some ISPs block `as-cdn28.top`, which stops playback seconds in or with a connection reset / HTTP 403. Without slow live host probes, these providers rewrite playlists to route `as-cdn28.top` segments onto the other `as-cdnNN.top` hosts and return self-contained `data:` playlists (AnimeSalt returns the top quality CDN fix plus the original `(HLS, direct)` link).
- **ThengaMoodi**: classic Tamil-dubbed cartoons. Only titles with a matching Blogspot mirror return streams (e.g. Pokémon, Avatar work; Ben 10 may not). Links are googlevideo URLs that expire after roughly 8 hours.
- **Einthusan**: movies only, looked up by IMDb id through the public EinthusanTV Stremio addon, one stream per available dub (original language first). Links are signed `cdn1.einthusan.io` MP4s that expire after a while; they must be used unchanged.
- **AnimeWorld**: same site theme and Zephyrix player as AnimeSalt, so it shares AnimeSalt's extractors and the Ravok/as-cdn CDN fix. The Zephyrix embed only answers when the site is sent as `Referer`. Shows the site numbers straight through (Naruto: site S1 = eps 1-57, TMDB S1 = 1-52) are mapped by absolute episode number. The per-language Abyss "dub player" is skipped (Abyss links only play in its own web player).

## 🛠️ Project Structure

```text
tamil-nuvio-provider/
├── providers/                 # Production-ready, standalone provider bundles (what Nuvio loads)
│   ├── animesalt.js
│   ├── tamilgun.js
│   ├── tamilyogi.js
│   └── ... (9 modules)
├── src/                       # Provider source, one folder per provider
│   ├── _template/             # Starter provider (index.js, extractor.js, http.js)
│   ├── animesalt/index.js
│   ├── tamilgun/index.js
│   └── ... (9 providers)
├── addon/                     # Static Stremio-protocol catalog addon (Home / Discover rows)
├── scripts/
│   ├── validate-manifest.js   # Check manifest ↔ providers ↔ catalogs
│   ├── test/                  # test-provider.js, nuvio-sandbox.js (Nuvio runtime emulator)
│   └── catalogs/              # sync-catalogs.js + catalog definitions / TMDB helpers
├── tools/python/              # Standalone Python API clients (not loaded by Nuvio)
├── Assets/                    # Logos and images
├── manifest.json              # Provider plugin registry (Nuvio standard)
├── build.js                   # esbuild bundler & ES2016 transpiler for Hermes
├── server.js                  # Local static server for testing in Nuvio over LAN
├── DOCUMENTATION.md           # Provider development guide
├── CHANGELOG.md
├── LICENSE
└── package.json
```

---

## 💻 Provider Development

```bash
npm install
npm run build                                   # src/<id>/ -> providers/<id>.js (what Nuvio loads)
npm run build:provider -- tamilgun              # build a single provider
npm run build:watch                             # rebuild on every change in src/
npm run validate                                # check manifest, providers, and catalogs
npm run sandbox -- piratexplay 31910 tv 1 1     # run a provider the way Nuvio does (QuickJS rules, 60 s limit)
npm run sync-catalogs                           # refresh addon/ catalogs for all 9 providers
npm start                                       # serve manifest.json on your LAN for testing in Nuvio
```

Each provider exports `getStreams(tmdbId, mediaType, season, episode)` and resolves to a list of `{ name, title, url, quality, headers?, provider }` objects. Providers may use `cheerio-without-node-native` and `crypto-js`, which Nuvio supplies at runtime.

### Adding a provider

1. Copy `src/_template/` to `src/<id>/` and implement `extractor.js`, then run `npm run build:provider -- <id>`.
2. Register it in `manifest.json` (`id`, `name`, `description`, `version`, `author`, `supportedTypes`, `filename`, `enabled`, `formats`, `logo`, `contentLanguage`, `category`, `maxResolution`, `tags`).
3. Run `npm run validate`, commit and push. Bump the entry's `version` when you change a provider so Nuvio refreshes it.

See [DOCUMENTATION.md](DOCUMENTATION.md) for the full guide.

---

## ⚖️ License & Disclaimer

- **License**: Licensed under the **GNU General Public License v3.0** (see [LICENSE](LICENSE)).
- **Disclaimer**: For educational use. These scrapers only read publicly reachable pages; no content is hosted here.
