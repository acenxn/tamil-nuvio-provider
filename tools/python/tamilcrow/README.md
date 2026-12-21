# 1tamilcrow.net Movie Stream Extractor

Reverse-engineered API client for **1tamilcrow.net** — a Tamil movie streaming site powered by WordPress. The client searches by title, parses the movie page, and resolves every embedded video player iframe to its actual HLS / MP4 stream URLs.

---

## Quick start

```bash
pip install curl_cffi beautifulsoup4 playwright
playwright install chromium

# Search and extract streams for a movie title
python api_client.py "Mookuthi Amman 2"
python api_client.py "Varisu"
```

---

## APIs discovered

### 1. Search  
WordPress built-in search endpoint.

```
GET https://www.1tamilcrow.net/?s={title}
```

Returns an HTML page with article links. Parsed with BeautifulSoup to collect movie page URLs.

---

### 2. Movie page  

```
GET https://www.1tamilcrow.net/{movie-slug}/
```

Standard WordPress post page. The article body contains 2–4 `<iframe>` elements, each pointing to a third-party video host.

Typical iframe sources found (varies by movie / upload date):

| Label    | Domain                   | Notes                           |
|----------|--------------------------|---------------------------------|
| Source 1 | `morencius.com`          | Unknown player (not extracted)  |
| Source 2 | `voe.sx` → `caseyseemavoid.com` | JWPlayer + signed HLS   |
| Source 3 | `ok.ru`                  | Multiple MP4 quality levels     |
| Source 1 | `dood.to`                | MP4 slow-token (may be blocked) |

---

### 3. VOE / caseyseemavoid.com player

`voe.sx/e/{filecode}` immediately redirects (HTTP 302) to `caseyseemavoid.com/e/{filecode}`.

The embed page renders with a heavily **obfuscated JWPlayer** setup: stream URLs are decoded client-side from an encoded string in the page JavaScript — there is **no plain REST API**.

The client uses **Playwright (Chromium headless)** to load the page and reads the signed URLs out of `jwplayer().getConfig().plugins.core`:

| Field              | Description                                       |
|--------------------|---------------------------------------------------|
| `source`           | HLS master playlist URL (`*.m3u8`)                |
| `direct_access_url`| Direct MP4 download URL (not always enabled)      |
| `file_code`        | Short alphanumeric ID (`tn8ka8uloduc`)            |

**HLS master playlist** contains one or more `#EXT-X-STREAM-INF` entries. The client fetches it and parses quality labels from the `RESOLUTION=` tag.

**Example** (Mookuthi Amman 2, 2026):

```
HLS master: https://ugc-cdn-caching-*.cloudwindow-route.com/engine/hls2-c/01/18970/
            tn8ka8uloduc_,n,.urlset/master.m3u8?t=TOKEN&s=TS&e=14400&f=FILE_ID&...
Quality    : 720p  →  index-v1-a1.m3u8?t=TOKEN&...
Referer    : https://caseyseemavoid.com/
```

**Caveats:**
- URLs are **IP-locked** (`i=YOUR_IP` embedded in URL).
- URLs **expire in 4 hours** (`e=14400` seconds in the signed token).
- Run the extraction on the machine that will also play the stream.

---

### 4. ok.ru player

```
GET https://ok.ru/videoembed/{video_id}
```

The page contains a `<div data-options="...">` attribute with HTML-entity-encoded JSON. The JSON tree is:

```
flashvars.metadata.videos[*] → { name, url }
```

Quality names: `mobile` (→ 360p), `lowest` (→ 240p), `low`, `sd`, `hd`, `full`.

Streams are signed CDN MP4 URLs (`vd*.okcdn.ru/...?expires=...&srcIp=...`). They include the requesting IP and expire (similar to VOE).

---

## Auth method

**No login required.** All content is publicly accessible.

**TLS fingerprinting:** The server rejects Python's default TLS stack. The client uses `curl_cffi` with `impersonate="chrome120"` to clone Chrome's TLS/HTTP2 fingerprint, which passes through cleanly.

**VOE anti-debug:** caseyseemavoid.com embeds `debugger`-loop anti-DevTools code. This does not affect Playwright headless mode.

---

## Code structure

```
api_client.py
│
├── search_movies(title)             # WordPress ?s= search
├── get_movie_page(url)              # Fetch movie page, extract iframe sources
│
├── extract_streams(iframe_src)      # Dispatcher by domain
│   ├── _extract_voe_stream()        # Playwright → JWPlayer config → HLS
│   ├── _extract_dood_stream()       # pass_md5 token flow
│   └── _extract_okru_stream()       # data-options JSON parse
│
├── _parse_hls_qualities()           # HLS master → {quality: stream_url}
└── get_movie_streams(title)         # High-level: search + extract all sources
```

---

## Programmatic usage

```python
from api_client import get_movie_streams, search_movies, get_movie_page

# Search only
results = search_movies("Varisu")
for r in results:
    print(r["title"], r["url"])

# Full stream extraction
streams = get_movie_streams("Mookuthi Amman 2", max_movies=1)
for movie in streams:
    for src in movie["sources"]:
        if src.get("qualities"):
            for quality, url in src["qualities"].items():
                print(f"{quality}: {url}")
```

---

## Limitations

- **morencius.com** player is not yet reversed (new player type, uncommon).
- **dood.to** may be geo-blocked in some regions (connection reset observed).
- **ninjastream.to / vidbem.com** appear on older posts but the domains are now parked or defunct.
- VOE streams require a Playwright launch (adds ~3–5 s per movie).

---

## Verified

✅ Script tested live against `Mookuthi Amman 2` (2026).  
VOE source returns a valid HLS master playlist with 720p stream.  
ok.ru source returns 6 MP4 quality levels (240p → full HD).
