# My Nuvio Providers

Custom local scrapers for [Nuvio](https://github.com/tapframe/NuvioStreaming), structured like the All-in-One-Nuvio repository: a `manifest.json` index plus one self-contained JS file per provider.

## Install

1. Open **Nuvio** → **Settings → Local Scrapers**.
2. Add this repository URL:

   ```
   https://raw.githubusercontent.com/Deepakraj1207/my-nuvio-providers/refs/heads/main/manifest.json
   ```

3. Enable the scrapers you want.

## Providers

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| **AnimeSalt** | animesalt.cx | movie, tv | HLS (m3u8) | Hindi, Tamil, Telugu, English, Japanese |
| **ThengaMoodi** | thengamoodi.blogspot.com | tv | MP4 (360p) | Tamil |

### Notes
- **AnimeSalt**: streams only play when the player sends the `Referer` / `Origin` headers included on each stream object (`ravok.buzz`). Not every title is available.
- **ThengaMoodi**: classic Tamil-dubbed cartoons. Only titles with a matching Blogspot mirror return streams (e.g. Pokémon, Avatar work; Ben 10 may not). Links are googlevideo URLs that expire after roughly 8 hours.

## Repository layout

```
my-nuvio-providers/
├── manifest.json        # provider index read by Nuvio
├── providers/
│   ├── animesalt.js
│   └── thengamoodi.js
├── scripts/
│   ├── test-provider.js       # run one provider from the CLI
│   └── validate-manifest.js   # check manifest ↔ files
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
npm run validate
npm test -- animesalt 31910 tv 1 1
```

## Adding a provider

1. Add `providers/<id>.js` exporting `getStreams`.
2. Add an entry to `manifest.json` (`id`, `name`, `description`, `version`, `supportedTypes`, `filename`, `enabled`, `formats`, `logo`, `contentLanguage`).
3. Run `npm run validate`, commit and push. Bump the entry's `version` when you change a provider so Nuvio refreshes it.

## Disclaimer

For educational use. These scrapers only read publicly reachable pages; no content is hosted here.
