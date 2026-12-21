# animesalt.cx — Python Stream Extraction Client

Reverse-engineered on **2026-11-29** from live Chrome DevTools traffic.

## Overview

| Item | Value |
|------|-------|
| Site | https://animesalt.cx |
| Type | WordPress (torofilm theme) anime/cartoon streaming |
| Auth | No Cloudflare clearance needed; ravok.buzz needs `fireplayer_player` cookie |
| Stream format | HLS M3U8 (multi-language audio tracks + multiple video qualities) |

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
# → [SearchResult(title="Naruto Shippuden", slug="naruto-shippuden", ...)]
```

### 2. `get_series(slug)` → `SeriesDetails`
Get metadata + season list for a series.

```python
from api_client import get_series
series = get_series("naruto-shippuden")
# → SeriesDetails(title="Naruto Shippuden", post_id="352", seasons=[...], ...)
```

### 3. `get_episodes(slug, season, post_id?)` → `list[EpisodeItem]`
Get episode list for a season via WordPress AJAX.

```python
from api_client import get_episodes
eps = get_episodes("naruto-shippuden", season=1)
# → [EpisodeItem(number=1, title="Homecoming", url="https://animesalt.cx/episode/..."), ...]
```

### 4. `get_episode_players(slug, season, episode)` → `PlayersInfo`
Parse all three player identifiers from an episode page.

```python
from api_client import get_episode_players
players = get_episode_players("naruto-shippuden", 1, 1)
# → PlayersInfo(
#     ravok_hash="49182f81e6a13cf5eaa496d51fea6406",
#     abyss_b64="W3si...",
#     cybervynx_url="https://cybervynx.com/e/u5ggu0girmst"
#   )
```

### 5. `get_ravok_streams(hash, referer?)` → `RavokStreams`
Get HLS M3U8 stream URL from the ravok.buzz Zephyrix API.

```python
from api_client import get_ravok_streams
streams = get_ravok_streams("49182f81e6a13cf5eaa496d51fea6406")
# → RavokStreams(
#     hls_source="https://ravok.buzz/cdn/hls/{token}/master.m3u8?md5=...&expires=...",
#     secured_link="<same>",
#     thumbnail="https://..."
#   )
```

The M3U8 URL contains multiple audio tracks (Hindi, Tamil, Malayalam, English, Japanese)
and video qualities (240p → 1080p).  It is **time-limited** (~1 hour from extraction).

### 6. `get_abyss_players(abyss_b64)` → `dict[lang, url]`
Decode the base64 Abyss player JSON into language → AbyssPlayer URL.

```python
from api_client import get_abyss_players
players_map = get_abyss_players(players.abyss_b64)
# → {"Hindi": "https://player.abyssplayer.com/JPRG69Zz-", "Tamil": ..., ...}
```

### 7. `get_all_streams(slug, season, episode)` → `dict` _(recommended)_
One-call convenience wrapper that returns everything.

```python
from api_client import get_all_streams
info = get_all_streams("naruto-shippuden", 1, 1)

# info["server1_mystream"]["hls_m3u8"]   → playable M3U8 URL
# info["server2_abyss"]["Hindi"]          → AbyssPlayer embed URL
# info["server3_streamhg"]                → cybervynx.com embed URL
```

---

## Server Architecture (as of 2026-11-29)

| Slot | Server name | Player | Stream type |
|------|-------------|--------|-------------|
| options-0 | **MyStream** | `ravok.buzz/video/{hash}` | HLS M3U8 (multi-lang audio) |
| options-1 | **Abyss** | base64-encoded JSON → AbyssPlayer | embed URL per language |
| options-2 | **StreamHG** | `cybervynx.com/e/{id}` | embed URL (single) |

---

## Credentials

Read from the environment (not stored in the repo):

| Cookie | Domain | TTL |
|--------|--------|-----|
| `fireplayer_player` | `ravok.buzz` | session (~24 h) |

If the M3U8 extraction starts returning 403, the `fireplayer_player` cookie has expired.
Navigate to `https://ravok.buzz/video/{any_hash}` in Chrome, copy the `fireplayer_player`
cookie value from DevTools → Application → Cookies, and set it before running:

```powershell
$env:RAVOK_FIREPLAYER_COOKIE = "<value>"
```

---

## Caveats

- **M3U8 URLs expire** in ~1 hour (token-based). Re-call `get_ravok_streams()` to refresh.
- **AbyssPlayer URLs** (`player.abyssplayer.com`) are embed pages, not direct stream URLs.
  To get the actual stream from AbyssPlayer, additional reverse engineering of that player
  is required.
- `toonstream.us` (a sister site) requires a 24-hour ad-based access gate before episode
  servers become available. Complete one shortener at the site, then copy the browser cookie.
