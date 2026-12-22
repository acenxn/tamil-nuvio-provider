# Tamil Nuvio Provider

Tamil, Indian, and multi-audio anime scrapers for [Nuvio](https://github.com/tapframe/NuvioStreaming).

## Install

### Local Scrapers (Streams)
**Nuvio → Settings → Local Scrapers** → add:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/manifest.json
```

### Catalogs (Home / Discover Rows)
**Nuvio → Settings → Addons → Add Addon** → paste:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/addon/manifest.json
```

*Auto-refreshed every 6 hours via GitHub Actions.*

## Providers

### Movies

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| **MovieRulz** | 5movierulz.boutique | movie | HLS | Tamil, Telugu, Malayalam, Hindi, English |
| **TamilGun** | tamilgun.now | movie | HLS | Tamil |
| **TamilYogi** | 1tamilyogi.ro | movie, tv | HLS | Tamil |
| **Einthusan** | einthusan.tv | movie | MP4 | Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, Punjabi |

### Anime & Cartoons

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| **AnimeSalt** | animesalt.cx | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| **AnimeWorld** | watchanimeworld.one | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| **PirateXPlay** | piratexplay.cc | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| **Ls2allAnimes** | ls2allanimes.fun | movie, tv | MKV (up to 4K) | Tamil, Telugu, Hindi, English, Malayalam, Japanese |
| **ThengaMoodi** | thengamoodi.blogspot.com | tv | MP4 (360p) | Tamil |

> **Notes:** Some hosts (`tamilgun.now`, Ravok `as-cdn28.top`) may be blocked on Indian ISPs — AnimeSalt, AnimeWorld, and PirateXPlay include a built-in CDN fix. Signed links from Vidara, Einthusan, and ThengaMoodi expire after a few hours.

## Development

```bash
npm install
npm run build                               # src/<id>/ → providers/<id>.js
npm run validate                            # verify manifest, providers, and catalogs
npm run sandbox -- piratexplay 31910 tv 1 1 # test under Nuvio runtime rules
npm run sync-catalogs                       # refresh addon/ catalogs
npm start                                   # serve locally over LAN for testing
npm run start:addon                         # run cached Stremio/Nuvio HTTP addon (port 7000)
```

- Sources live in `src/<id>/`, built bundles in `providers/`, and catalogs in `addon/`.
- **Host on Render (Free Tier):** Connect this repo on [render.com](https://render.com) as a **Blueprint** (`render.yaml`) or **Web Service** (`node stremio-server.js`), then paste `https://<your-app>.onrender.com/manifest.json` into **Nuvio → Addons**.
- Full guide: [DOCUMENTATION.md](DOCUMENTATION.md) · Changes: [CHANGELOG.md](CHANGELOG.md)

## License & Disclaimer

[GPL-3.0](LICENSE) · For educational use only. No content is hosted here.
