<p align="center">
  <img src="assets/logo.png" alt="Tamil Nuvio Logo" width="110" />
</p>

# 🎬 Tamil Nuvio Provider

Fast Tamil, Indian, 4K Multi-Audio, and anime/cartoon streams & curated catalogs for [Nuvio](https://github.com/tapframe/NuvioStreaming) and Stremio.

---

## 🚀 Install (Single Manifest Link)

**Nuvio → Settings → Addons → Add Addon** *(or Stremio)* → paste:
```text
https://tamil-nuvio-addon.onrender.com/manifest.json
```
Includes **all 17 active providers** + **all 8 curated catalogs** in one link — and shows a **⚙️ Settings (`Configurable`)** button in Nuvio/Stremio so you can pick only the websites & catalogs you want anytime:
- ⚙️ **Configure Website:** https://tamil-nuvio-addon.onrender.com/configure
- 🎥 **Movies & Series**: 🆕 Latest Tamil Releases · 🔥 Popular Tamil Movies · 📺 Popular Tamil Series · 🎙️ Tamil Dubbed
- 🍥 **Anime & Cartoons**: ⭐ Popular Anime · 🎨 Popular Cartoons · 🍥 Tamil Anime · 🧸 Tamil Cartoons

### 📱 Local Scrapers (On-Device Streams Only)
**Nuvio → Settings → Local Scrapers** → add:
```text
https://raw.githubusercontent.com/acenxn/tamil-nuvio-provider/refs/heads/main/manifest.json
```

> 🔄 *Catalogs & pre-built sitemap indexes auto-refresh every 6 hours via GitHub Actions.*

---

## 🧩 Providers (17)

### 🎥 Tamil & Indian Movies

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| ☁️ **India4Movies** | `go.india4movies.cloud` | movie | MKV (up to 4K) | Tamil, Hindi, Telugu, Malayalam, English |
| 🎯 **MoviesHunt** | `movieshunt.cam` | movie, tv | MKV, MP4 (up to 4K) | Tamil, Hindi, Telugu, Malayalam, Kannada, English |
| 💾 **Moviesda** | `moviesda38.com` | movie | MP4 / MKV (Proxied R2) | Tamil |
| 🎞️ **MovieRulz** | `5movierulz.equipment` | movie | HLS | Tamil, Telugu, Malayalam, Hindi, English |
| 🔥 **TamilGun** | `tamilgun.now` | movie | HLS | Tamil |
| 🎬 **TamilYogi** | `1tamilyogi.ro` | movie, tv | HLS | Tamil |
| 🐦‍⬛ **TamilCrow** | `tamilcrow1.com` | movie | MP4, HLS | Tamil |
| 🍿 **Einthusan** | `einthusan.tv` | movie | MP4 | Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, Marathi, Punjabi |

### 🌐 Multi-Audio & 4K

| Provider | Types | Format | Languages |
|---|---|---|---|
| 💎 **4KHDHub** *(Tamil filtered)* | movie, tv | MKV, MP4 (up to 4K) | Tamil Multi-Audio |
| 🚀 **HDHub4u** *(Tamil filtered)* | movie, tv | MKV, MP4 (up to 4K) | Tamil Dual/Multi-Audio |
| 📀 **MoviesDrive** | movie, tv | MKV, MP4 (up to 4K) | Multi-Audio (Tamil, Hindi, Telugu, English) |

### 🍥 Anime & Cartoons

| Provider | Source | Types | Format | Languages |
|---|---|---|---|---|
| ⚡ **AnimeSalt** | `animesalt.cx` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 🌏 **AnimeWorld** | `watchanimeworld.one` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 🌌 **AnimeSky** | `animesky.app` | movie, tv | HLS, MP4 | Hindi, Tamil, Telugu, Malayalam, English, Japanese |
| 🏴‍☠️ **PirateXPlay** | `piratexplay.cc` | movie, tv | HLS | Hindi, Tamil, Telugu, English, Japanese |
| 💎 **Ls2allAnimes** | `ls2allanimes.fun` | movie, tv | MKV (up to 4K) | Tamil, Telugu, Hindi, English, Malayalam, Japanese |
| 🧸 **ThengaMoodi** | `thengamoodi.blogspot.com` | tv | MP4 (360p) | Tamil |

> 💡 **Notes:** The hosted addon includes a built-in signed HLS/MP4/MKV proxy for IP-locked hosts & container-type fixes (`Moviesda`, `MovieRulz`, `AnimeWorld`, `TamilYogi`, `TamilCrow`), pre-built sitemap indexes for `<1ms` discovery, and Ravok CDN fixes for anime providers. Multi-Audio & AnimeSky scrapers include upstream GPL-3.0 code credited to `SA7ANI/cb-providers` (Chole Bhature).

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
