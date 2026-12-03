# piratexplay.cc — Python Stream Extraction Client

Reverse-engineered on **2026-12-03** from live Chrome DevTools traffic.

## Overview

| Item | Value |
|------|-------|
| Site | https://piratexplay.cc |
| Type | Custom PHP anime streaming site (Indian dub focus) |
| Auth | Cloudflare `cf_clearance` cookie + `fireplayer_player` for ravok.buzz |
| Stream format | HLS M3U8 (multi-language audio + multiple video qualities) |
| Servers per episode | 15 (Ravok, Rubystm, Multi Audio, Vidstreaming, GDMirrorbot, Vidmoly, AbyssPlayer, etc.) |

---

## Quick Start

```bash
pip install requests beautifulsoup4 curl_cffi
python api_client.py
```

> `curl_cffi` is needed for the ravok.buzz stream extraction (Chrome TLS impersonation).  
> If unavailable, the script automatically falls back to Playwright Chromium:
> ```bash
> pip install playwright && python -m playwright install chromium
> ```

---

## APIs

### 1. `search(query)` → `list[SearchResult]`

Search for anime/cartoon series and movies via `GET /?s={query}`.

```python
from api_client import search
results = search("naruto")
# → [SearchResult(title="Naruto", slug="naruto-season-5-46260", tmdb_id="46260", ...)]
```

### 2. `get_series(series_slug, season=1)` → `SeriesDetails`

Get metadata + episode list for a series season.

```python
from api_client import get_series
details = get_series("naruto-season-5-46260", season=1)
# Automatically converts slug to naruto-season-1-46260 for season 1
# → SeriesDetails(title="Naruto", tmdb_id="46260", seasons=[1..9], episodes=[...])
```

### 3. `get_episode_servers(slug, season, episode)` → `EpisodeServers`

Extract all server URLs from an episode page.

```python
from api_client import get_episode_servers
servers = get_episode_servers("naruto-season-1-46260", season=1, episode=1)
# → EpisodeServers(
#     ravok_hash="36660e59856b4de58a219bcf4e27eba3",
#     rubystm_codes=["1ar22v23frcs"],    # NEW: StreamRuby embed codes
#     multi_b64="W3si...",
#     abyss_url="https://abyssplayer.com/pftecBptl",
#     servers={0: "...", 1: "...", ...}
#   )

# Note: Ravok is NOT present on all series (e.g. Pokemon has no Ravok).
# In that case rubystm_codes will be non-empty — use get_rubystm_stream() instead.
```

### 3b. `get_rubystm_stream(embed_code)` → `dict` _(new)_

Extract HLS M3U8 from a StreamRuby (Rubystm) embed. Works with **plain requests** — no curl_cffi needed.

```python
from api_client import get_rubystm_stream

# From servers.rubystm_codes[0] (e.g. "bzngcazkrso4" for Pokemon S1E1)
rb = get_rubystm_stream("bzngcazkrso4")
# → {
#     "hls_m3u8": "https://{cdn}.streamruby.net/hls2/.../master.m3u8?t=...&e=32400",
#     "embed_code": "bzngcazkrso4",
#   }
# Expires ~9 hours; multi-quality (l=low, n=normal, h=high)
```

### 4. `get_ravok_streams(hash, referer?)` → `RavokStreams`

Get HLS M3U8 stream URL from the ravok.buzz Zephyrix API.

```python
from api_client import get_ravok_streams
streams = get_ravok_streams("36660e59856b4de58a219bcf4e27eba3")
# → RavokStreams(
#     hls_source="https://ravok.buzz/cdn/hls/{token}/master.m3u8?md5=...&expires=...",
#     secured_link="<same>",
#     thumbnail="https://..."
#   )
```

The M3U8 contains multiple audio tracks (Hindi, Tamil, Telugu, English, Japanese)
and video qualities (240p → 1080p). It is **time-limited** (~1 hour from extraction).

### 5. `decode_multi_server(multi_b64)` → `dict[lang, url]`

Decode the base64 JSON from Server 3 (Multi Audio) into language → URL.

```python
from api_client import decode_multi_server
lang_links = decode_multi_server(servers.multi_b64)
# → {"Hindi": "https://short.icu/6q7BvdjlN", "Tamil": "https://short.icu/f-bzOAkpZ", ...}
```

> `short.icu` URLs are redirect shortlinks. Open them in a browser or follow the redirect chain to reach the final video URL.

### 6. `get_all_streams(slug, season, episode)` → `dict` _(recommended)_

One-call convenience wrapper that returns all streams for an episode.
Now extracts **both** Ravok (when available) and StreamRuby automatically.

```python
from api_client import get_all_streams

# Naruto (has Ravok + Rubystm)
info = get_all_streams("naruto-season-1-46260", season=1, episode=1)
# info["server_ravok"]["hls_m3u8"]    → Ravok M3U8 (multi-lang audio, expires ~1h)
# info["server_rubystm"]["hls_m3u8"]  → StreamRuby M3U8 (multi-quality, expires ~9h)
# info["server_multi"]["Hindi"]        → short.icu shortlink for Hindi dub
# info["server_abyss"]                 → AbyssPlayer embed URL

# Pokemon (Ravok not present — only Rubystm)
info = get_all_streams("pokemon-season-1-60572", season=1, episode=1)
# info["server_ravok"]                 → None
# info["server_rubystm"]["hls_m3u8"]  → StreamRuby M3U8  (works!)
```

---

## Server Architecture (as of 2026-12-03)

| Slot | Server name | URL pattern | Stream type |
|------|-------------|-------------|-------------|
| options-0  | **Ravok** (most series) | `proxy/play.php?url=ravok.buzz/video/{hash}` | HLS M3U8 (multi-lang audio + quality) |
| options-0 or 1 | **Rubystm** (all series) | `rubystm.com/e/{id}` → nuvorel.top → StreamRuby CDN | HLS M3U8 (multi-quality, plain requests) |
| options-2  | **Multi Audio** | `proxy/multi.php?data={b64}` → `short.icu` per lang | redirect per language |
| options-3  | **HQ**          | `public/player/index11.php?id={id}` | custom player (may be expired) |
| options-4  | **Vidstreaming**| `vidstreaming.xyz/v/{id}/` | embed |
| options-5,6,7,14 | **Gdmirrorbot** | `gdmirrorbot.nl/embed/{id}` | embed |
| options-8  | **Short**       | `short.icu/{id}` | redirect |
| options-9  | **Strmup**      | `strmup.to/{id}` | embed |
| options-10 | **Cloudy**      | `cloudy.upns.one/#{id}` | embed |
| options-11 | **Turbonewvid** | `turbonewvid.com/t/{id}` | embed |
| options-12 | **Vidmoly**     | `vidmoly.net/embed-{id}.html` | embed |
| options-13 | **Abyssplayer** | `abyssplayer.com/{id}` | embed |

---

## URL Structure

```
Series page:   /series/{name}-season-{n}-{tmdb_id}/
Episode page:  /episode/{name}-season-{n}-{tmdb_id}-{season}x{episode}/

Example:
  /series/naruto-season-1-46260/
  /episode/naruto-season-1-46260-1x1/   ← Season 1, Episode 1
  /episode/naruto-season-2-46260-2x3/   ← Season 2, Episode 3
```

---

## Credentials

Read from environment variables (`PIRATEXPLAY_CF_CLEARANCE`, `RAVOK_FIREPLAYER_COOKIE`) — not committed:

| Cookie | Domain | TTL | Used for |
|--------|--------|-----|---------|
| `cf_clearance` | `piratexplay.cc` | ~24 h | Cloudflare bypass |
| `fpestid` | `piratexplay.cc` | session | Site analytics |
| `fireplayer_player` | `ravok.buzz` | ~24 h | HLS stream extraction |

### Refreshing credentials

**If search returns 0 results** (`cf_clearance` expired):
1. Open Chrome → navigate to `https://piratexplay.cc`
2. Open DevTools (F12) → Application → Storage → Cookies → piratexplay.cc
3. Copy the value of `cf_clearance`
4. Set `PIRATEXPLAY_CF_CLEARANCE` to that value

**If M3U8 extraction fails** (`fireplayer_player` expired):
1. Open Chrome → navigate to `https://ravok.buzz/video/36660e59856b4de58a219bcf4e27eba3`
2. Open DevTools → Application → Cookies → ravok.buzz
3. Copy `fireplayer_player` value
4. Set `RAVOK_FIREPLAYER_COOKIE` to that value

---

## Caveats

- **M3U8 URLs expire in ~1 hour** (token-based). Re-call `get_ravok_streams()` to refresh.
  The M3U8 contains multiple quality variants (240p → 1080p) and audio tracks. If you see
  only 1080p, switch to a player that supports HLS multi-track (VLC, MPV, ExoPlayer).

- **15 servers** but only Server 1 (Ravok) gives a direct extractable M3U8. Other servers
  are embed pages that require a browser to play.

- **Server 4 (HQ/index11.php)** may show "file deleted" (410) errors — these are piratexplay's
  own hosted files and are frequently removed for copyright reasons.

- `short.icu` links in Server 3 (Multi Audio) are URL shortlinks. They redirect to the actual
  video host. Follow the redirect chain or open in a browser to access the video.

- The site uses a **custom PHP app** (not WordPress), so there's no AJAX episode list API —
  all episode data is embedded in the series page HTML.

- **cf_clearance is IP-bound** (Cloudflare ties it to your IP). The script must run from the
  same machine/network where the cookie was captured.

---

## Example: Get any anime episode

```python
from api_client import search, get_all_streams

# 1. Find the series
results = search("one piece")
# results[0].slug → "one-piece-season-11-37854"

# 2. Get streams for Season 1, Episode 1
# (the slug will be auto-adjusted from season-11 to season-1)
streams = get_all_streams("one-piece-season-11-37854", season=1, episode=1)

# 3. Play the M3U8
import subprocess
m3u8 = streams["server1_ravok"]["hls_m3u8"]
subprocess.run(["vlc", m3u8])
```

---

# thengamoodi.blogspot.com — Ben 10 Tamil Dub Stream Extraction

**Site**: https://thengamoodibenh.blogspot.com  
**Content**: Ben 10 Classic (2005), Alien Force, Ultimate Alien, Omniverse — all in Tamil dub  
**Player**: Blogger native video (Google-hosted, `blogger.com/video.g`)  
**Stream format**: Direct MP4 on `googlevideo.com` (Google's CDN) — 360p  
**Auth**: None required (public Blogger blog)

## How it works

Each episode page on `thengamooditoons.blogspot.com` contains a Blogger `<iframe>` pointing to `https://www.blogger.com/video.g?token={TOKEN}`. That page's HTML contains a `c-wiz[data-p]` attribute with an encoded JSON structure — inside is the direct `googlevideo.com` stream URL. No login needed.

## Available Series

| Key | Series | Episodes |
|-----|--------|----------|
| `"classic"` | Ben 10 (2005) | 51 |
| `"alien_force"` | Ben 10: Alien Force | 46 |
| `"ultimate_alien"` | Ben 10: Ultimate Alien | 52 |
| `"omniverse"` | Ben 10: Omniverse | 80 |

## APIs

### `get_thengamoodi_episodes(series)` → `list[dict]`

```python
from api_client import get_thengamoodi_episodes

eps = get_thengamoodi_episodes("classic")  # or "alien_force", "ultimate_alien", "omniverse"
# → [{"title": "And then there was 10", "url": "http://thengamooditoons.blogspot.com/...", "series": "classic"}, ...]

print(len(eps))   # 51
```

### `get_blogger_video_url(episode_url)` → `dict`

```python
from api_client import get_blogger_video_url

info = get_blogger_video_url("http://thengamooditoons.blogspot.com/2018/07/and-then-there-was-10.html")
# → {
#     "video_url":    "https://rr1---.googlevideo.com/videoplayback?expire=...&ip=...&itag=18&...",
#     "thumbnail":    "https://i9.ytimg.com/vi_blogger/...",
#     "quality":      "360p",
#     "duration_secs": 1404.157,
#     "expires":      1796318662,  # Unix timestamp
#     "token":        "AD6v5dz...",
#   }

import subprocess
subprocess.run(["vlc", info["video_url"]])
```

## Full Example: Play Ben 10 Episode

```python
from api_client import get_thengamoodi_episodes, get_blogger_video_url
import subprocess

# Get all Ben 10 Classic episodes
episodes = get_thengamoodi_episodes("classic")
print(f"Found {len(episodes)} episodes")

# Play Episode 1
ep1 = episodes[0]
print(f"Extracting: {ep1['title']}")
info = get_blogger_video_url(ep1["url"])

print(f"Quality: {info['quality']}  Duration: {int(info['duration_secs'])//60} min")
subprocess.run(["vlc", info["video_url"]])
```

## Caveats

- **360p only** — Blogger limits uploaded videos to 360p (itag=18 MP4).
- **IP-bound** — the `ip=` parameter in the URL ties it to your machine's public IP.
  The URL works immediately on the same machine; it will fail on a different IP.
- **Expires in ~8 hours** — re-call `get_blogger_video_url()` to get a fresh URL.
- **No Google login needed** — all pages are publicly accessible.
