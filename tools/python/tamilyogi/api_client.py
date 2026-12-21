#!/usr/bin/env python3
"""
1TamilYogi Stream Extractor
============================
Searches 1tamilyogi.ro for movies and extracts HLS stream URLs for every
quality offered.  No manual configuration needed — just run:

    python api_client.py "Jana Nayagan"
    python api_client.py "Jailer 2"

Supported embed providers
--------------------------
* **morencius.com** – Dean-Edwards-packed page; signed HLS token baked in JS.
* **vidara.so / oafsuwb.com** – JSON API at ``/api/stream``; returns
  ``streaming_url`` directly.

Stream tokens are fetched fresh on every call so the URLs never go stale.
"""

import re
import sys
import json
import requests
from bs4 import BeautifulSoup
from urllib.parse import quote_plus, urljoin, urlparse
from typing import Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

BASE_URL   = "https://1tamilyogi.ro"
EMBED_HOST_MORENCIUS = "https://morencius.com"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate",   # no brotli – requests can't decode it
}


# ---------------------------------------------------------------------------
# Utility: Dean-Edwards p,a,c,k,e,r unpacker (pure Python)
# ---------------------------------------------------------------------------

def _to_base(n: int, base: int) -> str:
    """Convert integer to string in the given base (2–36)."""
    if n == 0:
        return "0"
    chars = "0123456789abcdefghijklmnopqrstuvwxyz"
    s = ""
    while n:
        s = chars[n % base] + s
        n //= base
    return s


def _unpack_js(source: str) -> str:
    """
    Decode a Dean-Edwards p,a,c,k,e,r packed script block.

    Packed format inside HTML:
        eval(function(p,a,c,k,e,d){...return p}('PACKED',BASE,COUNT,'K0|K1|...'.split('|')))

    Returns the decoded string, or the original *source* on failure.
    """
    start = source.find("eval(function(p,a,c,k,e")
    if start == -1:
        return source

    sub = source[start:]

    # Extract base, count, keyword string from the closing argument list.
    kw_match = re.search(
        r",(\d+),(\d+),'(.*?)'\.split\('\|'\)\)\)",
        sub,
        re.DOTALL,
    )
    if not kw_match:
        return source

    base     = int(kw_match.group(1))
    count    = int(kw_match.group(2))
    keywords = kw_match.group(3).split("|")

    # Packed code lives between }(' and the leading ',' before the numbers.
    func_end = sub.find("}('")
    if func_end == -1:
        return source

    packed_code = sub[func_end + 3 : kw_match.start() - 1]  # strip trailing '

    # Substitute each base-encoded word with its keyword.
    for i in range(count - 1, -1, -1):
        word        = _to_base(i, base)
        replacement = keywords[i] if i < len(keywords) and keywords[i] else word
        packed_code = re.sub(r"\b" + re.escape(word) + r"\b", replacement, packed_code)

    return packed_code


# ---------------------------------------------------------------------------
# Step 1 — search
# ---------------------------------------------------------------------------

def search_movie(title: str) -> List[Tuple[str, str]]:
    """
    Search 1tamilyogi.ro for *title*.

    Returns ``[(display_title, movie_url), ...]`` ordered by site ranking.
    """
    session = requests.Session()
    session.headers.update(HEADERS)

    resp = session.get(
        f"{BASE_URL}/?s={quote_plus(title)}",
        timeout=20,
    )
    resp.raise_for_status()

    soup    = BeautifulSoup(resp.text, "html.parser")
    results: List[Tuple[str, str]] = []
    seen:    set                   = set()

    for a in soup.select("h2 a, .entry-title a, .post-title a, h3.entry-title a"):
        href = a.get("href", "")
        text = a.get_text(strip=True)
        if (
            href.startswith(BASE_URL + "/")
            and href not in seen
            and text
            and not any(x in href for x in ["/category/", "/page/", "/feed", "/?s="])
        ):
            seen.add(href)
            results.append((text, href))

    return results


# ---------------------------------------------------------------------------
# Step 2 — collect embed URLs from the movie page
# ---------------------------------------------------------------------------

def _get_embed_urls(movie_url: str) -> List[str]:
    """
    Open *movie_url* and return every embed iframe src found.
    Currently detects: morencius.com, vidara.so.
    """
    session = requests.Session()
    session.headers.update({**HEADERS, "Referer": BASE_URL + "/"})

    resp = session.get(movie_url, timeout=20)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    urls: List[str] = []

    for iframe in soup.find_all("iframe", src=True):
        src = iframe["src"].strip()
        if any(h in src for h in ["morencius.com/embed/", "vidara.so/e/"]):
            if src not in urls:
                urls.append(src)

    # Also find embed IDs via regex (sometimes iframes are injected by JS)
    for m in re.finditer(r'(?:morencius\.com/embed/|vidara\.so/e/)([A-Za-z0-9]+)', resp.text):
        full = m.group(0)
        if not full.startswith("http"):
            full = "https://" + full
        if full not in urls:
            urls.append(full)

    return urls


# ---------------------------------------------------------------------------
# Provider: morencius.com
# ---------------------------------------------------------------------------

def _stream_morencius(embed_id: str) -> Optional[Dict]:
    """
    Fetch ``morencius.com/embed/{embed_id}``, unpack the Dean-Edwards JS,
    and return stream info dict.

    Token is freshly generated per request (no caching needed).
    """
    embed_url = f"{EMBED_HOST_MORENCIUS}/embed/{embed_id}"

    session = requests.Session()
    session.headers.update(
        {
            **HEADERS,
            "Referer":        BASE_URL + "/",
            "sec-fetch-dest": "iframe",
            "sec-fetch-mode": "navigate",
            "sec-fetch-site": "cross-site",
        }
    )

    resp = session.get(embed_url, timeout=20)
    resp.raise_for_status()

    decoded    = _unpack_js(resp.text)
    to_search  = decoded if decoded != resp.text else resp.text

    # Stream path: /stream/TOKEN1/TOKEN2/EXPIRY/FILEID/master.m3u8
    m = re.search(
        r'["\']?(/stream/[A-Za-z0-9_\-]+/[A-Za-z0-9_\-]+/\d+/\d+/master\.m3u8)["\']?',
        to_search,
    )
    if not m:
        return None

    path       = m.group(1)
    master_url = EMBED_HOST_MORENCIUS + path

    return {
        "provider":    "morencius",
        "embed_id":    embed_id,
        "embed_url":   embed_url,
        "master_url":  master_url,
        "referer":     embed_url,
        "origin":      EMBED_HOST_MORENCIUS,
    }


# ---------------------------------------------------------------------------
# Provider: vidara.so / oafsuwb.com
# ---------------------------------------------------------------------------

def _stream_vidara(embed_src: str) -> Optional[Dict]:
    """
    Call the ``/api/stream`` JSON endpoint exposed by vidara.so / oafsuwb.com
    and return stream info dict.

    vidara.so redirects to oafsuwb.com; both share the same API shape:
        POST /api/stream
        {"filecode":"…","device":"web","codecs":["av1","h265"]}
    Response → {"streaming_url": "https://…/master.m3u8?token=…", …}
    """
    # Follow the redirect to discover the actual host (vidara.so → oafsuwb.com)
    session = requests.Session()
    session.headers.update(
        {
            **HEADERS,
            "Referer":        BASE_URL + "/",
            "sec-fetch-dest": "iframe",
            "sec-fetch-mode": "navigate",
            "sec-fetch-site": "cross-site",
        }
    )

    head_resp = session.get(embed_src, timeout=20)
    actual_base = f"{head_resp.url.split('/e/')[0]}"   # e.g. https://oafsuwb.com
    # extract filecode from the final URL
    filecode_match = re.search(r"/e/([A-Za-z0-9]+)", head_resp.url)
    if not filecode_match:
        filecode_match = re.search(r"/e/([A-Za-z0-9]+)", embed_src)
    if not filecode_match:
        return None
    filecode = filecode_match.group(1)

    # POST to /api/stream — the session already has any cookies set by the page
    api_url = actual_base + "/api/stream"
    api_resp = session.post(
        api_url,
        json={"filecode": filecode, "device": "web", "codecs": ["av1", "h265"]},
        headers={
            "Content-Type": "application/json",
            "Origin":       actual_base,
            "Referer":      f"{actual_base}/e/{filecode}",
            "Accept":       "*/*",
            "Accept-Encoding": "gzip, deflate",
        },
        timeout=20,
    )
    api_resp.raise_for_status()

    data        = api_resp.json()
    master_url  = data.get("streaming_url")
    if not master_url:
        return None

    return {
        "provider":   "vidara",
        "embed_id":   filecode,
        "embed_url":  f"{actual_base}/e/{filecode}",
        "master_url": master_url,
        "referer":    actual_base + "/",
        "origin":     actual_base,
        "title":      data.get("title", ""),
    }


# ---------------------------------------------------------------------------
# Step 3 — parse master.m3u8 for per-quality sub-playlists
# ---------------------------------------------------------------------------

def _get_quality_streams(master_url: str, referer: str, origin: str) -> Dict[str, str]:
    """
    Fetch *master_url* and return ``{quality_label: sub_playlist_url}``.

    Quality labels: ``"480p"``, ``"720p"``, ``"1080p"``, ``"Np"`` (fallback).
    """
    session = requests.Session()
    session.headers.update(
        {
            **HEADERS,
            "Referer": referer,
            "Origin":  origin,
            "Accept":  "*/*",
        }
    )

    resp = session.get(master_url, timeout=20)
    resp.raise_for_status()

    # Base URL for relative paths (keep the query string on the master URL as
    # the token is passed per-segment on some providers)
    base = master_url.rsplit("/", 1)[0] + "/"

    streams: Dict[str, str] = {}
    lines   = resp.text.splitlines()

    for i, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF"):
            continue

        res_m = re.search(r"RESOLUTION=(\d+)x(\d+)", line)
        if res_m:
            h = int(res_m.group(2))
            label = "480p" if h <= 480 else "720p" if h <= 720 else "1080p" if h <= 1080 else f"{h}p"
        else:
            bw_m  = re.search(r"BANDWIDTH=(\d+)", line)
            bw    = int(bw_m.group(1)) if bw_m else 0
            label = "480p" if bw < 1_000_000 else "720p" if bw < 3_000_000 else "1080p"

        if i + 1 < len(lines) and not lines[i + 1].startswith("#"):
            uri = lines[i + 1].strip()
            if not uri.startswith("http"):
                uri = base + uri
            streams[label] = uri

    return streams


# ---------------------------------------------------------------------------
# High-level entry point
# ---------------------------------------------------------------------------

def get_movie_streams(title: str) -> Dict:
    """
    Search for *title* on 1tamilyogi.ro and return all available HLS streams.

    Return schema::

        {
          "title":   "...",
          "url":     "https://1tamilyogi.ro/...",
          "players": [
            {
              "provider":    "morencius" | "vidara",
              "embed_id":    "...",
              "embed_url":   "https://...",
              "master_url":  "https://.../master.m3u8",
              "required_headers": {"Referer": "...", "Origin": "..."},
              "qualities": {
                "480p": "https://.../index_480p.m3u8",
                "720p": "https://.../index_720p.m3u8",
                ...
              }
            },
            ...
          ]
        }

    Returns ``{"error": "..."}`` if nothing can be found.
    """
    print(f"[*] Searching for: {title!r}")
    results = search_movie(title)
    if not results:
        return {"error": f'No search results for "{title}"'}

    print(f"[*] {len(results)} result(s)")

    for movie_title, movie_url in results[:5]:
        print(f"[*] Trying: {movie_title}")
        print(f"    {movie_url}")

        embed_urls = _get_embed_urls(movie_url)
        if not embed_urls:
            print("    no embeds found, skipping")
            continue

        print(f"    embed URLs: {embed_urls}")

        players = []

        for embed_src in embed_urls:
            # ---- dispatch to the right provider ----------------------------
            if "morencius.com/embed/" in embed_src:
                embed_id = embed_src.split("/embed/")[-1].split("?")[0]
                info = _stream_morencius(embed_id)
            elif "vidara.so/e/" in embed_src:
                info = _stream_vidara(embed_src)
            else:
                info = None

            if not info:
                print(f"    could not extract stream for {embed_src}")
                continue

            print(f"    master: {info['master_url']}")

            qualities = _get_quality_streams(
                info["master_url"],
                info["referer"],
                info["origin"],
            )
            print(f"    qualities: {list(qualities.keys())}")

            players.append(
                {
                    "provider":  info["provider"],
                    "embed_id":  info["embed_id"],
                    "embed_url": info["embed_url"],
                    "master_url": info["master_url"],
                    "required_headers": {
                        "Referer": info["referer"],
                        "Origin":  info["origin"],
                    },
                    "qualities": qualities,
                }
            )

        if players:
            return {"title": movie_title, "url": movie_url, "players": players}

        print("    no playable streams, trying next result")

    return {"error": "No playable streams found for any search result"}


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    query  = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else "Jana Nayagan"
    result = get_movie_streams(query)
    print(json.dumps(result, indent=2))
