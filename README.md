# 🎬 Tamil Nuvio Provider

Fast Tamil, Indian, 4K Multi-Audio, and anime scrapers & catalogs for [Nuvio](https://github.com/tapframe/NuvioStreaming) and Stremio.

---

## 🚀 Install

### ⚡ Progressive Split Addons (Recommended — Fastest + All Streams)
Install these 4 URLs in **Nuvio → Settings → Addons → Add Addon** *(or Stremio)* so fast sites appear in 2–4s while other sites load progressively without timing out:
```text
https://tamil-nuvio-addon.onrender.com/group/movies-fast/manifest.json
https://tamil-nuvio-addon.onrender.com/group/movies-more/manifest.json
https://tamil-nuvio-addon.onrender.com/group/multi-4k/manifest.json
https://tamil-nuvio-addon.onrender.com/group/anime/manifest.json
```

### 📦 All-in-One Addon (Single URL — 20 Providers + 16 Catalogs)
```text
https://tamil-nuvio-addon.onrender.com/manifest.json
```
*(Or pick any single website at `https://tamil-nuvio-addon.onrender.com/p/<provider>/manifest.json`.)*

### 📱 Local Scrapers (On-Device Streams)
**Nuvio → Settings → Local Scrapers** → add:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/manifest.json
```

### 📚 Static Catalogs Only (Home / Discover Rows)
**Nuvio → Settings → Addons → Add Addon** → paste:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/addon/manifest.json
```

> 🔄 *Catalogs & pre-built sitemap indexes auto-refresh every 6 hours via GitHub Actions.*

---

## 🧩 Providers (20)

### 🎥 Tamil & Indian Movies

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| ☁️ **India4Movies** | `go.india4movies.cloud` | movie | MKV (up to 4K) | Tamil, Hindi, Telugu, Malayalam, English |
| 💾 **Moviesda** | `moviesda38.com` | movie | MP4 (Direct R2) | Tamil |
| 🎞️ **MovieRulz** | `5movierulz.equipment` | movie | HLS | Tamil, Telugu, Malayalam, Hindi, English |
| 🔥 **TamilGun** | `tamilgun.now` | movie | HLS | Tamil |
| 🎬 **TamilYogi** | `1tamilyogi.ro` | movie, tv | HLS | Tamil |
| 🐦‍⬛ **TamilCrow** | `tamilcrow1.com` | movie | MP4, HLS | Tamil |
| 🍿 **Einthusan** | `einthusan.tv` | movie | MP4 | Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, Punjabi |

### 🌐 Multi-Audio, 4K & Series

| Provider | Types | Format | Languages |
|---|---|---|---|
| ⚡ **Castle** | movie, tv | HLS, MP4 | Multi-Audio (Hindi, Tamil, Telugu, English) |
| 🎬 **MovieBox** | movie, tv | MP4, DASH | Multi-Audio (English, Hindi, Tamil, Telugu) |
| 💎 **4KHDHub** | movie, tv | MKV, MP4 (up to 4K) | Multi-Audio (English, Hindi, Tamil, Telugu) |
| 🚀 **HDHub4u** | movie, tv | MKV, MP4 (up to 4K) | Multi-Audio (Hindi, Tamil, Telugu, English) |
| 📀 **MoviesDrive** | movie, tv | MKV, MP4 (up to 4K) | Multi-Audio (Hindi, Tamil, Telugu, English) |
| 🎥 **VegaMovies** | movie, tv | MKV, MP4 (up to 4K) | Dual-Audio (Hindi, English, Tamil) |
| 🌶️ **DesiFlix** | movie, tv | MKV, MP4 | Dual-Audio (Hindi, Tamil, English) |

### 🍥 Anime & Cartoons

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| ⚡ **AnimeSalt** | `animesalt.cx` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 🌏 **AnimeWorld** | `watchanimeworld.one` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 🌌 **AnimeSky** | `animesky.app` | movie, tv | HLS, MP4 | Hindi, Tamil, Telugu, Malayalam, English, Japanese |
| 🏴‍☠️ **PirateXPlay** | `piratexplay.cc` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 💎 **Ls2allAnimes** | `ls2allanimes.fun` | movie, tv | MKV (up to 4K) | Tamil, Telugu, Hindi, English, Malayalam, Japanese |
| 🧸 **ThengaMoodi** | `thengamoodi.blogspot.com` | tv | MP4 (360p) | Tamil |

> 💡 **Notes:** The hosted addon includes a built-in signed HLS/MP4 proxy for IP-locked hosts (`MovieRulz`, `AnimeWorld`, `TamilYogi`, `TamilCrow`), pre-built sitemap indexes for `<1ms` discovery, and Ravok CDN fixes for anime providers. Multi-Audio & AnimeSky scrapers include upstream GPL-3.0 code credited to `SA7ANI/cb-providers` (Chole Bhature).

---

## 🛠️ Development & Self-Hosting

```bash
npm install
npm run build                               # src/<id>/ → providers/<id>.js
npm run validate                            # verify manifest, providers, and catalogs
npm run sandbox -- piratexplay 31910 tv 1 1 # test under Nuvio runtime rules
npm run sync-catalogs                       # refresh addon/ catalogs & sitemap indexes
npm start                                   # serve locally over LAN for testing
npm run start:addon                         # run cached Stremio/Nuvio HTTP addon (port 7000)
```

- 📂 Sources live in `src/<id>/`, built bundles in `providers/`, catalogs & indexes in `addon/`.
- ☁️ **Self-host on Render (Free Tier):** Connect this repo on [render.com](https://render.com) as a **Blueprint** (`render.yaml`) or **Web Service** (`node stremio-server.js`).
- 📖 Full guide: [DOCUMENTATION.md](DOCUMENTATION.md) · 📝 Changes: [CHANGELOG.md](CHANGELOG.md)

---

## ⚖️ License & Disclaimer

[GPL-3.0](LICENSE) · For educational use only. No content is hosted here.
