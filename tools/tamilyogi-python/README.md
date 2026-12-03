# 1TamilYogi Stream Extractor

A Python client that searches **1tamilyogi.ro** for a movie by title and returns
the HLS stream URLs (and required headers) for every quality offered.

---

## Quick start

```bash
pip install requests beautifulsoup4
python api_client.py "Jana Nayagan"
python api_client.py "Jailer 2"
```

---

## APIs discovered

### 1. Site search  
`GET https://1tamilyogi.ro/?s=<title>`  
WordPress search endpoint. Returns standard HTML; movie links are in `<h2>` tags.

### 2. Embed detection  
Each movie page contains one or more `<iframe>` tags pointing to an embed
provider.  Detected providers:

| Provider | Embed URL pattern |
|---|---|
| morencius.com | `https://morencius.com/embed/<embed_id>` |
| vidara.so | `https://vidara.so/e/<filecode>` |

---

### 3a. Provider — morencius.com

**How it works:**

1. `GET https://morencius.com/embed/<embed_id>`  
   Required header: `Referer: https://1tamilyogi.ro/`

2. The page contains a **Dean-Edwards p,a,c,k,e,r** packed `<script>`.  
   After unpacking with the included pure-Python decoder, the JWPlayer setup
   object is revealed.  The source URL looks like:

   ```
   /stream/<session_token>/<hash>/<expiry_ts>/<file_id>/master.m3u8
   ```

3. The full HLS master playlist URL is:
   ```
   https://morencius.com/stream/<session_token>/<hash>/<expiry_ts>/<file_id>/master.m3u8
   ```

**Required headers for stream requests:**
```
Referer: https://morencius.com/embed/<embed_id>
Origin:  https://morencius.com
```

**Token lifetime:** The session token (first path segment) is generated fresh
per embed page load.  Expiry is encoded in the third path segment (Unix
timestamp, typically ~1 month).

---

### 3b. Provider — vidara.so

**How it works:**

1. `GET https://vidara.so/e/<filecode>` (may redirect to `oafsuwb.com`)  
   The session sets a date-stamped cookie.

2. `POST https://vidara.so/api/stream` (or the redirected host)  
   ```json
   {"filecode": "<filecode>", "device": "web", "codecs": ["av1", "h265"]}
   ```
   Required headers: `Content-Type: application/json`, `Origin: https://vidara.so`

3. Response JSON:
   ```json
   {
     "streaming_url": "https://<cdn>/hls/<hash>/master.m3u8?token=<token>",
     "title": "...",
     "thumbnail": "...",
     ...
   }
   ```

4. `streaming_url` is the tokenized HLS master playlist URL.

**Required headers for stream requests:**  
```
Referer: https://vidara.so/
Origin:  https://vidara.so
```
The CDN (`*.97bf1.com`) sends `Access-Control-Allow-Origin: *`, so any
Referer also works.

---

## Auth method

**No login required.**  Both providers return signed URLs that are embedded
in the page or returned from an API, with no user account needed.

Tokens expire server-side:
- **morencius** – token in path, ~1 month validity, but the session segment
  regenerates on every page load.
- **vidara** – token in query string, IP-bound, short validity (hours); the
  client always fetches a fresh token.

---

## Return value

```python
{
  "title":   "Jana Nayagan (2026) HD Tamil Movie Online",
  "url":     "https://1tamilyogi.ro/jana-nayagan-2026-tamil-audio-web-leak-720p-480p-1080p/",
  "players": [
    {
      "provider":    "morencius",
      "embed_id":    "arlcr34bqkef",
      "embed_url":   "https://morencius.com/embed/arlcr34bqkef",
      "master_url":  "https://morencius.com/stream/.../master.m3u8",
      "required_headers": {
        "Referer": "https://morencius.com/embed/arlcr34bqkef",
        "Origin":  "https://morencius.com"
      },
      "qualities": {
        "720p": "https://morencius.com/stream/.../index-v1-a1.m3u8"
      }
    }
  ]
}
```

---

## Caveats

- The site currently delivers at most **720p** quality even when titles
  advertise "480p / 720p / 1080p".  The master.m3u8 is parsed accurately and
  will expose all variants if the server starts offering them.
- Both providers sit behind **Cloudflare**. The script uses a plain requests
  session; Cloudflare's JS-challenge tier (5-second wait) is not bypassed.
  In practice the site is accessible without it.
- `Accept-Encoding` is set to `gzip, deflate` (not `br`) because the standard
  `requests` library cannot decompress Brotli; the server honours this.
- vidara.so / oafsuwb.com tokens are IP-bound. Using the token from a
  different IP than the one that called `/api/stream` will result in 403.
