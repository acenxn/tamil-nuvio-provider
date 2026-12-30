# 📜 Changelog: Tamil Nuvio Provider

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Provider versions follow the `version` fields in `manifest.json`.

---

## [1.0.63] - 2026-12-30

### 🔧 Fixed
* **Moviesda (`1.0.32`)**: updated `resolveDownloadPage` to support `view.kollyview.xyz/open/file/<id>` (and legacy `/download/file/<id>`), added `download.kollydown.xyz` ahead of `movies.downloadpage.xyz`, expanded `kollybytes`/`fileraja`/`skyvault`/`kollydown` host matching, added Roman-numeral direct-slug fast path and rejected `/movies.php` 404 redirects in `findMoviePage`, enriched streams with file size / filename / `src/_shared/media-specs.js` details, and wired the progressive `onStream` callback.

---

## [1.0.62] - 2026-12-30

### 🔧 Fixed
* **`/configure` (`lib/config-page.js`)**: fixed TV-only providers (`ThengaMoodi`) displaying `Movies & Series` instead of `Series`.
* **`server.js`**: added lowercase `/assets/` to the public static allowlist alongside `/Assets/`.

### ✨ Changed
* Aligned anime & cartoons provider ordering (`animedubhindi` before `thengamoodi`) across `lib/config-page.js`, `stremio-server.js`, and `README.md` (plus `TamilGun` before `MovieRulz`).
* Updated `/configure` subtitle and `README.md` tagline to highlight 4K, DV/HDR & Dolby Atmos stream details, and added a GitHub link to the `/configure` footer.
* Updated `CHANGELOG.md`, `DOCUMENTATION.md`, and `Assets/README.md` to reflect the 26 active providers and current HTTP addon architecture.

---

## [1.0.61] - 2026-12-30

### 🔧 Fixed
* **MovieRulz**: filtered strictly to Tamil audio streams only (Tamil categories, post filter, and playlist audio verification), and added `movierulz` to `INDIAN_MOVIE_PROVIDERS`.

---

## [1.0.60] - 2026-12-29

### ✨ Added
* Rich video, audio, and subtitle stream specifications (`DV`, `HDR10+`, `HDR`, `SDR`, `10-bit`, `HEVC`/`AVC`/`AV1`, `Dolby Atmos`, `DTS:X`, `TrueHD`, `DTS-HD MA`, `DDP 5.1`, `DD 5.1`, `AAC`, audio bitrate, `ESub`/`MSub`, and `behaviorHints.filename`) via shared ES2016-safe `src/_shared/media-specs.js` across `lib/stream-formatter.js`, `stremio-server.js`, and 17 providers.

### 🔧 Fixed
* **Einthusan**: filtered strictly to Tamil streams only (`/tamil/stream/movie/{imdbId}.json`).

---

## [1.0.59] - 2026-12-29

### 🔧 Fixed
* **Movies4u**: resolved per-stream Tamil & multi-audio tracks from filenames, URLs, job hints, and post `Language:` metadata.
* **`lib/stream-formatter.js`**: preserved `Multi-Audio` (when `< 3` specific languages) and `Dual Audio` (when `< 2` specific languages) tags.

---

## [1.0.58] - 2026-12-29

### 🔧 Fixed
* Prevented cold first-load missing 4K & newly added streams: raised `PROVIDER_TIMEOUT_MS` floor to `15 s` (`render.yaml` & `stremio-server.js`), added deduplicated 10-min shared `fetch` caching for TMDB `/3/` and `domains.json`, added live `onStream` partial harvesting on timeout, returned `Cache-Control: no-store` for incomplete responses, and parallelized tier/mirror extraction.

---

## [1.0.57] - 2026-12-28

### ✨ Added
* **MalluMV** (`mallumv.study`) Tamil & Tamil-dubbed 4K/1080p movie provider via HubCloud, GDFlix, and DriveNext.

---

## [1.0.56] - 2026-12-28

### ✨ Added
* **Movies4u** (`movies4u.fan`) Tamil & multi-audio 4K movie and series provider via HubCloud and GDFlix.

---

## [1.0.53 – 1.0.55] - 2026-12-27 to 2026-12-28

### ✨ Added
* **4Movie** (`4movie.in`, `v1.0.55`) fast Tamil & Tamil-dubbed multi-audio HLS movie/series provider.
* **DesireMovies**, **SSRMovies**, **BollyMod**, and **AnimeDubHindi** (`v1.0.54`) 4K/1080p MKV providers.
* **TamilBulb** and **MyFlixBD** (`v1.0.53`) Tamil & Tamil-filtered multi-audio HLS providers.

---

## [1.0.20 – 1.0.52] - 2026-12-22 to 2026-12-26

### ✨ Added
* Stremio/Nuvio HTTP Addon server (`stremio-server.js`), interactive `/configure` UI (`lib/config-page.js`), signed HLS/MP4 proxy (`lib/hls-proxy.js`), CNCVerse-style stream formatter (`lib/stream-formatter.js`), pre-built sitemap indexes (`addon/indexes/`), and Render blueprint (`render.yaml`).
* Providers: **India4Movies**, **Moviesda**, **MoviesHunt**, **4KHDHub**, **HDHub4u**, **MoviesDrive**, **AnimeSky**, **MovieRulz**, and restored **TamilCrow** (`tamilcrow1.com`).
* `src/_template/` multi-file starter provider, `server.js` local static server, `DOCUMENTATION.md`, `CHANGELOG.md`, `LICENSE` (GPL-3.0), and `Assets/`.

### ⚡ Changed
* **AnimeSalt**: cut serialized fetch time from **47.9 s → 5.3 s** (3.12 s parallel) by skipping slow/unplayable Abyss `enc-dec.app` calls, adding a direct episode/movie URL fast path with `<h1>` verification, cookie-less Ravok `POST` with fallback, dropping unused TMDB `external_ids`, and optimizing `expandRavokStream`.
* Restructured the repo to match the [cb-providers](https://github.com/SA7ANI/cb-providers) layout: provider sources under `src/<id>/index.js`, root `build.js` with bundling & `--minify`, `scripts/validate-manifest.js`, and `category`/`maxResolution`/`tags` fields in `manifest.json`.
* Added npm scripts: `build:watch`, `build:provider`, `start`, and `start:addon`.

---

## [2026-12-21]

### 🗂️ Changed
* Grouped `scripts/` into `build/`, `test/`, and `catalogs/`, and moved the Python clients to `tools/python/` (#3).
* Added `.agents/environment.json` for automatic environment setup (#2).

## [2026-12-20]

### ✨ Added
* Stremio/Nuvio catalog addon (`addon/`) for all 9 providers, refreshed every 6 hours by GitHub Actions (#1).

## [1.0.19] - 2026-12-05

### 🔧 Fixed
* **AnimeSalt**: finds renamed titles.
* **PirateXPlay**: vidmoly.org mirror, all servers.

## [1.0.18] - 2026-12-05

### 🔧 Fixed
* **AnimeSalt / PirateXPlay / AnimeWorld**: playable CDN-fix links without host probes.

## [1.0.17] - 2026-12-04

### ✨ Added
* **Einthusan** and **AnimeWorld** providers.

### 🔧 Fixed
* **ThengaMoodi**: Power Rangers seasons, full Avatar / Jackie Chan episode lists.

## [1.0.16] - 2026-12-04
* **ThengaMoodi**: match Ben 10 episodes by title.

## [1.0.15] - 2026-12-04
* **AnimeSalt / PirateXPlay**: always route around `as-cdn28`, retry playlists.

## [1.0.14] - 2026-12-04
* **TamilGun / TamilYogi / TamilCrow**: return streams found so far when the 25 s deadline hits.
* **AnimeSalt**: never match a movie for a series (Ben 10, Demon Slayer).

## [1.0.13] - 2026-12-04
* **Ls2allAnimes**: retry rate-limited or stalled API calls (VPN exits).
* **AnimeSalt / PirateXPlay**: route Ravok segments around ISP-blocked CDN hosts.

## [1.0.12] - 2026-12-04
* **Ls2allAnimes**: map TMDB episodes onto absolute numbering.

## [1.0.11] - 2026-12-04

### ✨ Added
* **Ls2allAnimes** provider (480p/720p/1080p MKV).

### 🔧 Fixed
* **TamilYogi / TamilCrow / TamilGun**: request timeouts, parallel search, 25 s cap per call, per-quality TamilGun streams.
* **TamilCrow**: decode VOE embeds.

## 2026-12-03

### ✨ Added
* **TamilCrow** (1tamilcrow.net) and **TamilYogi** (1tamilyogi.ro, per-quality HLS) providers.
* Standalone Python clients for animesalt.cx, piratexplay.cc, 1tamilyogi.ro, and 1tamilcrow.net.

### 🔧 Fixed
* **TamilGun**: new spirituallifewell player; fixed wrong-movie matches.

## [1.0.2] - 2026-11-27

### 🔧 Fixed
* **AnimeSalt**: return nothing instead of guessing the show, season, or episode.
* **PirateXPlay**: return playable Ravok / Vidmoly HLS instead of Abyss links.
* TMDB lookups fall back to `api.tmdb.org`.
* Providers transpiled to ES2016 for the Nuvio runtime.

### ✨ Added
* Nuvio runtime sandbox (`npm run sandbox`).

## [1.0.0] - 2026-11-26

### ✨ Added
* Initial release with **AnimeSalt**, **ThengaMoodi**, **PirateXPlay**, and **TamilGun**.
