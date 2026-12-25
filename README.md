# 🎬 Tamil Nuvio Provider

Fast Tamil, Indian, 4K Multi-Audio, and anime scrapers & catalogs for [Nuvio](https://github.com/tapframe/NuvioStreaming) and Stremio.

---

## 🚀 Install

### 🍿 Tamil Cinemeta (8 Live TMDB Catalogs + Meta — Separate Manifest)
100% TMDB/IMDb powered (like Cinemeta — zero provider scraping) with **genre filters**, **infinite scroll**, **search**, and full **metadata & episode guides**.
**Nuvio → Settings → Addons → Add Addon** *(or Stremio)* → paste:
```text
https://tamil-nuvio-addon.onrender.com/catalogs/manifest.json
```
*(Static GitHub fallback: `https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/addon/manifest.json`)*

| Movie Catalogs | Series / Anime / Cartoon Catalogs |
|---|---|
| 🆕 **Latest Tamil Releases** | 📺 **Popular Tamil Series** |
| 🔥 **Popular Tamil Movies** | ⭐ **Popular Anime** |
| 🎙️ **Tamil Dubbed** | 🎨 **Popular Cartoons** |
| | 🍥 **Tamil Anime** |
| | 🧸 **Tamil Cartoons** |

### 🎥 Movies (13 Providers — Streams Only)
```text
https://tamil-nuvio-addon.onrender.com/movies/manifest.json
```

### 🍥 Anime & Cartoons (6 Providers — Streams Only)
```text
https://tamil-nuvio-addon.onrender.com/anime/manifest.json
```

### 📦 All Streams (Single URL)
```text
https://tamil-nuvio-addon.onrender.com/manifest.json
```

### 📱 Local Scrapers (On-Device Streams)
**Nuvio → Settings → Local Scrapers** → add:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/manifest.json
```

> 🔄 *Custom catalogs & pre-built sitemap indexes auto-refresh every 6 hours via GitHub Actions.*

---

## 🧩 Providers (19)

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
| 💎 **4KHDHub** *(Tamil filtered)* | movie, tv | MKV, MP4 (up to 4K) | Tamil Multi-Audio |
| 🚀 **HDHub4u** *(Tamil filtered)* | movie, tv | MKV, MP4 (up to 4K) | Tamil Dual/Multi-Audio |
| 📀 **MoviesDrive** | movie, tv | MKV, MP4 (up to 4K) | Multi-Audio (Tamil, Hindi, Telugu, English) |
| 🌶️ **DesiFlix** | movie, tv | MKV, MP4 | Dual-Audio (Tamil, Hindi, English) |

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
