# Nuvio Provider Development Guide

How to build, test, and publish providers in **tamil-nuvio-provider**.

## Table of Contents

1. [Introduction](#1-introduction)
2. [Getting Started](#2-getting-started)
3. [The Provider Template](#3-the-provider-template)
4. [Development Workflows](#4-development-workflows)
5. [The Build System](#5-the-build-system)
6. [API Reference](#6-api-reference)
7. [Testing & Debugging](#7-testing--debugging)
8. [Catalog Addon](#8-catalog-addon)
9. [Publishing](#9-publishing)
10. [FAQ & Troubleshooting](#10-faq--troubleshooting)

---

## 1. Introduction

A **Nuvio provider** is a JavaScript module that finds video streams. When a user opens a movie or episode, Nuvio calls the provider's `getStreams()` with the TMDB id, and the provider returns playable URLs.

Providers run on the user's device inside Nuvio's plugin runtime (React Native + Hermes / QuickJS rules):

- **No Node built-ins**: `fs`, `http`, `Buffer`, `process`, native `crypto` are unavailable.
- **Only two modules can be required**: `cheerio-without-node-native` (also `cheerio` / `react-native-cheerio`) and `crypto-js`. Nuvio supplies them.
- **ES2016 output**: this repo transpiles to ES2016 because the runtime can't parse optional chaining or async/await in every Nuvio build. `build.js` handles this, so write modern JS in `src/`.
- **Serialized fetch**: Nuvio's fetch bridge runs requests one at a time, so `Promise.all` over fetches does not run in parallel.
- **60 second limit**: the whole `getStreams()` call is killed after 60 s. The Tamil providers cap themselves at 25 s and return whatever they found.

A provider can pass in Node and still fail in the app, so always run it through `npm run sandbox` (see [Testing](#7-testing--debugging)).

---

## 2. Getting Started

```bash
git clone https://github.com/mr-robot-archive/tamil-nuvio-provider.git
cd tamil-nuvio-provider
npm install          # Node 22+
npm run build
npm run validate
```

### Architecture

```text
src/<id>/index.js  ──(node build.js)──►  providers/<id>.js  ◄── listed in manifest.json ◄── Nuvio
```

- `src/<id>/`: the source you edit. Either a single `index.js` or several modules (`index.js`, `extractor.js`, `http.js`, ...).
- `providers/<id>.js`: the generated, self-contained file Nuvio downloads. **Do not edit by hand.** Rebuild instead.
- `manifest.json`: the registry Nuvio reads (`scrapers` array).

---

## 3. The Provider Template

`src/_template/` is a working multi-file skeleton:

| File | Purpose |
|---|---|
| `index.js` | Exports `getStreams()`, logs, and catches errors so a failure returns `[]` instead of crashing |
| `extractor.js` | Site-specific logic: search, parse, resolve embeds, return stream objects |
| `http.js` | Shared headers, `fetchText` / `fetchJson`, and a TMDB lookup that falls back from `api.tmdb.org` to `api.themoviedb.org` |

Folders starting with `_` are skipped by `node build.js`.

---

## 4. Development Workflows

### Workflow A: Multi-file (recommended for new providers)

```bash
cp -r src/_template src/myprovider
# edit src/myprovider/extractor.js and http.js
npm run build:provider -- myprovider
```

`build.js` sees more than one `.js` file in the folder and bundles them into `providers/myprovider.js`, keeping `cheerio-without-node-native` and `crypto-js` as runtime `require()` calls.

### Workflow B: Single file

Put everything in `src/myprovider/index.js` (CommonJS `require` + `module.exports = { getStreams }`). The existing nine providers use this layout. `build.js` transpiles it without bundling, so the output stays a straight ES2016 copy of the source.

---

## 5. The Build System

```bash
node build.js                 # build every src/<id>/ (skips _template)
node build.js tamilgun        # build one provider
node build.js --minify        # minified output
npm run build:watch           # rebuild on changes in src/ (node --watch-path)
```

Settings: `format: cjs`, `platform: neutral`, `target: es2016`, externals `cheerio-without-node-native`, `react-native-cheerio`, `cheerio`, `crypto-js`.

Always commit the rebuilt `providers/*.js` together with the `src/` change.

---

## 6. API Reference

### `getStreams(tmdbId, mediaType, season, episode)`

| Param | Type | Notes |
|---|---|---|
| `tmdbId` | `string` | TMDB id |
| `mediaType` | `"movie" \| "tv"` | |
| `season` | `number \| undefined` | TV only |
| `episode` | `number \| undefined` | TV only |

Returns `Promise<Stream[]>`. Never throw; return `[]` on failure.

### Stream object

```js
{
  name: "TamilYogi",            // shown as the source label
  title: "Movie (2024) 1080p",  // shown under the label
  url: "https://.../master.m3u8",
  quality: "1080p",
  headers: { Referer: "https://...", Origin: "https://..." }, // optional, sent by the player
  provider: "tamilyogi"
}
```

Return only **direct, playable** URLs (`.m3u8`, `.mp4`, `.mkv`, or `data:` playlists). Never return embed pages or iframe players; they show up as broken streams in the player.

### Manifest entry

```json
{
  "id": "myprovider",
  "name": "MyProvider",
  "description": "Short description",
  "version": "1.0.0",
  "author": "Deepakraj1207",
  "supportedTypes": ["movie", "tv"],
  "filename": "providers/myprovider.js",
  "enabled": true,
  "formats": ["m3u8"],
  "logo": "https://www.google.com/s2/favicons?domain=example.com&sz=128",
  "contentLanguage": ["ta"],
  "category": "tamil",
  "maxResolution": "1080p",
  "tags": ["Tamil", "Movies", "M3U8"]
}
```

`category` values used here: `tamil`, `anime`, `cartoons`, `indian`.

---

## 7. Testing & Debugging

```bash
# Run in plain Node (quick check)
npm test -- tamilyogi 1003596 movie

# Run under Nuvio's runtime rules, then probe each stream for playability
npm run sandbox -- piratexplay 31910 tv 1 1
DUMP=out.json npm run sandbox -- animesalt 31910 tv 1 1   # save full stream objects
HANG_HOSTS="vidara|1tamilyogi" npm run sandbox -- tamilyogi 1003596 movie   # simulate ISP-blocked hosts

# Check manifest ↔ files ↔ catalogs
npm run validate
```

### Testing on a phone

```bash
npm start            # or PORT=8080 npm start
```

Add the printed `http://<LAN-IP>:3000/manifest.json` in **Nuvio → Settings → Local Scrapers**. The server only exposes `manifest.json`, `providers/`, `addon/`, and `Assets/`.

---

## 8. Catalog Addon

Local scrapers only return streams. Home/Discover rows come from the static Stremio-protocol addon in `addon/`, generated by `npm run sync-catalogs` (`scripts/catalogs/`). The **Sync Catalogs** GitHub Action runs it every 6 hours and commits changes.

To add a catalog for a new provider, add its definition to `scripts/catalogs/providers.js` and run `npm run sync-catalogs && npm run validate`.

---

## 9. Publishing

1. `npm run build && npm run validate`
2. Bump the provider's `version` in `manifest.json` (Nuvio caches providers by version).
3. Add an entry to `CHANGELOG.md`.
4. Commit `src/`, `providers/`, and `manifest.json` together, then push to `main`.

---

## 10. FAQ & Troubleshooting

**Works in Node, returns nothing in Nuvio.** Run `npm run sandbox`. Common causes: a Node built-in (`Buffer`, `URL` edge cases), a module other than cheerio/crypto-js, or reduced cheerio API (`parent()` is always empty and `filter(selector)` is a no-op in Nuvio's wrapper).

**Stream shows but won't play.** The host probably needs `Referer`/`Origin` headers. Add them to the stream's `headers`. Some links (Vidara, OK.ru, VOE) are tied to the requesting IP and expire.

**Timeouts.** Keep the total under 25 s; fetches are serialized, so avoid long chains of sequential requests.

**Changes don't appear in the app.** Bump the provider `version` in `manifest.json` and refresh the repository in Nuvio.
