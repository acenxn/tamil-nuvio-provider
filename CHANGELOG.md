# 📜 Changelog: Tamil Nuvio Provider

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Provider versions follow the `version` fields in `manifest.json`.

---

## [Unreleased]

### ✨ Added
* **MovieRulz** (`5movierulz.boutique`) movie provider (StreamVin multi-audio HLS, Streamlare `vcdnlare`, Filelions/VidHide) and catalog scraper.

### 🗑️ Removed
* **TamilCrow** (`1tamilcrow.net`) provider, catalog, and Python client (domain is unreachable/down).

### ⚡ Changed
* **AnimeSalt** (`1.0.20`): cut serialized fetch time from **47.9 s → 5.3 s** (3.12 s parallel) by skipping slow/unplayable Abyss `enc-dec.app` calls, adding a direct episode/movie URL fast path with `<h1>` verification, cookie-less Ravok `POST` with fallback, dropping unused TMDB `external_ids`, and optimizing `expandRavokStream` (keeps CDN fix intact).
* Restructured the repo to match the [cb-providers](https://github.com/SA7ANI/cb-providers) layout:
  * Provider sources moved from `src/providers/<id>.js` to `src/<id>/index.js`.
  * `build.js` moved to the repo root. It now builds `src/<id>/` folders, bundles multi-file providers, and supports `node build.js <id>` and `--minify`. The built `providers/*.js` output is unchanged.
  * `scripts/build/validate-manifest.js` moved to `scripts/validate-manifest.js`.
* Added `category`, `maxResolution`, and `tags` to every `manifest.json` entry (the `scrapers` key is unchanged, so existing installs keep working).
* New npm scripts: `build:watch`, `build:provider`, and `start`.

### ✨ Added
* `src/_template/`: a multi-file starter provider (`index.js`, `extractor.js`, `http.js`).
* `server.js`: a local static server for testing `manifest.json` and the catalog addon on a phone over LAN.
* `DOCUMENTATION.md`, `CHANGELOG.md`, `LICENSE` (GPL-3.0), and `Assets/`.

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
