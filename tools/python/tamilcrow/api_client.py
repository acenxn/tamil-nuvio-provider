#!/usr/bin/env python3
"""
1tamilcrow.net Movie Stream Extractor
======================================
Searches 1tamilcrow.net for a Tamil movie by title, opens the movie page,
extracts embedded video-player iframe sources, then resolves those iframes
to actual HLS (.m3u8) or MP4 stream URLs — including every quality variant
present in the HLS master playlist.

Supported players (in order of preference):
  - VOE / caseyseemavoid.com  (JWPlayer + signed HLS)
  - dood.to                   (slow-token MP4 extraction)
  - ok.ru                     (okru embedded player)

Stream notes
  HLS streams: include  Referer: https://caseyseemavoid.com/  when playing.
  Time-limited: VOE signed URLs expire ~4 hours after page load.
  IP-locked:    VOE URLs embed the requesting IP; use on the same machine.

Requirements
  pip install curl_cffi beautifulsoup4 playwright
  playwright install chromium

  curl_cffi is used for all HTTP requests because 1tamilcrow.net rejects
  Python's default TLS fingerprint; curl_cffi mimics Chrome's TLS/HTTP2 stack.
"""

from __future__ import annotations

import json
import re
import sys
import time
from typing import Dict, List, Optional
from urllib.parse import quote_plus, urljoin

# curl_cffi provides a requests-compatible API with Chrome TLS fingerprinting
from curl_cffi import requests
from bs4 import BeautifulSoup

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

TAMILCROW_BASE = "https://www.1tamilcrow.net"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
}


# ---------------------------------------------------------------------------
# Helper: requests session factory
# ---------------------------------------------------------------------------

def _make_session(referer: str = "") -> requests.Session:
    # impersonate="chrome120" clones Chrome's TLS fingerprint so the server
    # cannot distinguish this client from a real browser.
    s = requests.Session(impersonate="chrome120")
    s.headers.update(HEADERS)
    if referer:
        s.headers["Referer"] = referer
    return s


# ---------------------------------------------------------------------------
# 1. Search
# ---------------------------------------------------------------------------

def search_movies(title: str, max_results: int = 10) -> List[Dict[str, str]]:
    """
    Search 1tamilcrow.net for *title* using the WordPress ?s= parameter.

    Returns a list of dicts:
        {"title": str, "url": str, "thumbnail": str | None}
    """
    url = f"{TAMILCROW_BASE}/?s={quote_plus(title)}"
    session = _make_session(referer=TAMILCROW_BASE)
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            resp = session.get(url, timeout=20)
            resp.raise_for_status()
            break
        except Exception as exc:
            last_exc = exc
            time.sleep(1.5 * (attempt + 1))
    else:
        raise last_exc  # type: ignore[misc]

    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[Dict[str, str]] = []
    seen_urls: set = set()

    main = soup.find("main") or soup.find("div", id="main") or soup.body

    for a in main.find_all("a", href=True):  # type: ignore[union-attr]
        href: str = a["href"]
        text = a.get_text(strip=True)

        # Skip nav / category / tag links
        if not href.startswith(TAMILCROW_BASE + "/"):
            continue
        if any(x in href for x in ["/?", "/tag/", "/category/", "/page/", "/trending/"]):
            continue
        # Prefer longer, descriptive anchor texts (title links)
        if len(text) < 5:
            continue
        if href in seen_urls:
            continue

        # Try to grab the thumbnail from a sibling <img>
        thumb = None
        parent = a.parent
        img = parent.find("img") if parent else None  # type: ignore[union-attr]
        if img and img.get("src"):
            thumb = img["src"]

        seen_urls.add(href)
        results.append({"title": text, "url": href, "thumbnail": thumb})

        if len(results) >= max_results:
            break

    return results


# ---------------------------------------------------------------------------
# 2. Movie page → iframe sources
# ---------------------------------------------------------------------------

def get_movie_page(movie_url: str) -> Dict:
    """
    Fetch a movie page from 1tamilcrow.net and extract video player iframes.

    Returns:
        {
            "title": str,
            "url": str,
            "description": str,
            "iframes": [{"label": str, "src": str}, ...]
        }
    """
    session = _make_session(referer=TAMILCROW_BASE)
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            resp = session.get(movie_url, timeout=20)
            resp.raise_for_status()
            break
        except Exception as exc:
            last_exc = exc
            time.sleep(1.5 * (attempt + 1))
    else:
        raise last_exc  # type: ignore[misc]

    soup = BeautifulSoup(resp.text, "html.parser")

    title_tag = soup.find("h1") or soup.title
    title = title_tag.get_text(strip=True) if title_tag else movie_url

    desc_tag = soup.find("p")
    description = desc_tag.get_text(strip=True) if desc_tag else ""

    # Extract all iframes from the article/entry-content area
    content = (
        soup.find("div", class_="entry-content")
        or soup.find("article")
        or soup.find("main")
        or soup.body
    )

    iframes = []
    if content:
        raw_iframes = content.find_all("iframe")
        label_map: Dict[str, int] = {}

        for iframe in raw_iframes:
            src: str = iframe.get("src", "").strip()
            if not src or src == "javascript:false":
                continue
            # Normalise protocol-relative URLs
            if src.startswith("//"):
                src = "https:" + src

            # Try to find a human-readable label from the nearest text
            parent_text = ""
            p = iframe.parent
            if p:
                parent_text = p.get_text(separator=" ", strip=True)

            # Guess source number / label
            source_match = re.search(r"[Ss]ource\s*(\d+)", parent_text)
            if source_match:
                label = f"Source {source_match.group(1)}"
            else:
                # Determine from domain
                for kw in ("voe", "dood", "ok.ru", "morencius", "vidbem", "ninjastream"):
                    if kw in src:
                        label = kw
                        break
                else:
                    label_map["n"] = label_map.get("n", 0) + 1
                    label = f"Source {label_map['n']}"

            iframes.append({"label": label, "src": src})

    return {
        "title": title,
        "url": movie_url,
        "description": description,
        "iframes": iframes,
    }


# ---------------------------------------------------------------------------
# 3. Stream extraction — VOE / caseyseemavoid.com
# ---------------------------------------------------------------------------

def _extract_voe_stream(embed_url: str) -> Dict:
    """
    Resolve a VOE (voe.sx → caseyseemavoid.com) embed URL to signed streams.

    Uses Playwright (Chromium headless) because the stream config is generated
    client-side by obfuscated JavaScript; there is no plain REST API.

    Returns:
        {
            "player": "VOE",
            "embed_url": str,
            "file_code": str,
            "title": str,
            "hls_master": str,          # HLS master playlist URL
            "mp4_direct": str | None,   # Direct MP4 download URL (if allowed)
            "qualities": {              # from HLS master manifest
                "720p": str,
                "1080p": str,
                ...
            },
            "referer": "https://caseyseemavoid.com/",
            "expires_in_seconds": int,
        }
    """
    from playwright.sync_api import sync_playwright, TimeoutError as PWTimeoutError  # noqa

    # Normalise voe.sx → caseyseemavoid.com
    if "voe.sx/e/" in embed_url:
        file_code = embed_url.split("/e/")[-1].split("?")[0]
        canonical = f"https://caseyseemavoid.com/e/{file_code}"
    elif "caseyseemavoid.com/e/" in embed_url:
        canonical = embed_url
        file_code = embed_url.split("/e/")[-1].split("?")[0]
    else:
        raise ValueError(f"Not a VOE embed URL: {embed_url}")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(
                user_agent=HEADERS["User-Agent"],
                extra_http_headers={"Referer": "https://voe.sx/"},
            )
            page = context.new_page()

            # Navigate and wait for the JWPlayer to initialise.
            # Use "load" (not "networkidle") because the player embeds many
            # ad-sync iframes that keep the network busy indefinitely.
            page.goto(canonical, wait_until="load", timeout=35_000)

            # Poll until JWPlayer has initialised (up to 15 s)
            page.wait_for_function(
                "() => { try { return !!window.jwplayer && !!window.jwplayer().getConfig().plugins; } catch(e) { return false; } }",
                timeout=15_000,
            )

            # Pull the signed config out of JWPlayer
            config: Dict = page.evaluate("""() => {
                try {
                    const jw = window.jwplayer();
                    const cfg = jw.getConfig();
                    const core = (cfg.plugins || {}).core || {};
                    return {
                        hls_master: core.source || null,
                        mp4_direct: core.direct_access_url || null,
                        file_code: core.file_code || null,
                        title: core.title || null,
                        direct_access_allowed: !!core.direct_access_allowed,
                        request: core.request || null,
                    };
                } catch (e) {
                    return { error: String(e) };
                }
            }""")

            if config.get("error") or not config.get("hls_master"):
                return {"player": "VOE", "embed_url": embed_url, "error": config.get("error", "No HLS source found")}

            # Fetch the HLS master manifest to enumerate quality levels
            hls_text: str = page.evaluate("""async (url) => {
                const r = await fetch(url);
                return await r.text();
            }""", config["hls_master"])

            qualities = _parse_hls_qualities(config["hls_master"], hls_text)

            return {
                "player": "VOE",
                "embed_url": embed_url,
                "file_code": config.get("file_code"),
                "title": config.get("title"),
                "hls_master": config["hls_master"],
                "mp4_direct": config.get("mp4_direct") if config.get("direct_access_allowed") else None,
                "qualities": qualities,
                "referer": "https://caseyseemavoid.com/",
                "expires_in_seconds": 14400,  # 4-hour signed URLs
            }
        finally:
            browser.close()


def _parse_hls_qualities(master_url: str, m3u8_content: str) -> Dict[str, str]:
    """Parse HLS master playlist → {quality_label: stream_url}."""
    base = master_url.rsplit("/", 1)[0] + "/"
    qualities: Dict[str, str] = {}
    lines = m3u8_content.strip().splitlines()

    for i, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF"):
            continue
        res_m = re.search(r"RESOLUTION=(\d+)x(\d+)", line)
        height = int(res_m.group(2)) if res_m else 0
        label = f"{height}p" if height else "unknown"

        # Next non-comment, non-empty line is the stream URI
        for j in range(i + 1, len(lines)):
            uri = lines[j].strip()
            if uri and not uri.startswith("#"):
                if not uri.startswith("http"):
                    uri = base + uri
                qualities[label] = uri
                break

    return qualities


# ---------------------------------------------------------------------------
# 4. Stream extraction — dood.to
# ---------------------------------------------------------------------------

_DOOD_PASS = re.compile(r"pass_md5/([^?\"']+)")
_DOOD_TOKEN = re.compile(r"\?token=([^&\"'\s]+)")
_DOOD_SUBSTR = re.compile(r"\$\.get\('/pass_md5/[^']+',function\(doodStream\)\s*\{.*?'(https?://[^']+)'", re.DOTALL)


def _extract_dood_stream(embed_url: str) -> Dict:
    """Extract a time-limited direct video URL from dood.to."""
    session = _make_session(referer="https://dood.to/")

    # Follow redirects to get the actual dood.to player page
    resp = session.get(embed_url, timeout=20)
    resp.raise_for_status()
    html = resp.text

    # Find the pass_md5 token path
    pass_m = _DOOD_PASS.search(html)
    if not pass_m:
        return {"player": "dood.to", "embed_url": embed_url, "error": "pass_md5 token not found"}

    pass_path = pass_m.group(1)
    token_m = _DOOD_TOKEN.search(html)
    token = token_m.group(1) if token_m else ""

    # Build the md5 URL that contains the CDN base
    md5_url = f"https://dood.to/pass_md5/{pass_path}"
    r2 = session.get(md5_url, headers={"Referer": embed_url}, timeout=15)
    r2.raise_for_status()
    cdn_base = r2.text.strip()

    if not cdn_base.startswith("http"):
        return {"player": "dood.to", "embed_url": embed_url, "error": f"Unexpected cdn_base: {cdn_base[:60]}"}

    # Compose final URL: cdn_base + random_chars + ?token=TOKEN&expiry=...
    rand = "".join(["a"] * 10)  # dood appends 10 chars from JS Math.random
    mp4_url = f"{cdn_base}{rand}?token={token}&expiry={int(time.time() * 1000)}"

    return {
        "player": "dood.to",
        "embed_url": embed_url,
        "mp4_direct": mp4_url,
        "qualities": {"direct": mp4_url},
        "referer": "https://dood.to/",
        "note": "Dood URLs require Referer: https://dood.to/",
    }


# ---------------------------------------------------------------------------
# 5. Stream extraction — ok.ru
# ---------------------------------------------------------------------------

def _extract_okru_stream(embed_url: str) -> Dict:
    """Extract video URLs from an ok.ru video embed."""
    session = _make_session(referer="https://ok.ru/")
    resp = session.get(embed_url, timeout=20)
    resp.raise_for_status()
    html = resp.text

    # ok.ru embeds metadata as JSON inside a <div data-module="OKVideo">
    meta_m = re.search(r'data-options="([^"]+)"', html)
    if not meta_m:
        return {"player": "ok.ru", "embed_url": embed_url, "error": "data-options not found"}

    raw = meta_m.group(1).replace("&quot;", '"').replace("&amp;", "&")
    try:
        meta = json.loads(raw)
    except json.JSONDecodeError:
        return {"player": "ok.ru", "embed_url": embed_url, "error": "Failed to parse ok.ru metadata"}

    # Navigate nested structure: flashvars → metadata → videos
    flashvars = meta.get("flashvars") or {}
    metadata_raw = flashvars.get("metadata") or "{}"
    if isinstance(metadata_raw, str):
        try:
            metadata = json.loads(metadata_raw)
        except Exception:
            metadata = {}
    else:
        metadata = metadata_raw

    videos = metadata.get("videos") or []
    qualities: Dict[str, str] = {}
    for v in videos:
        name = v.get("name", "").replace("mobile", "360p").replace("lowest", "240p")
        url = v.get("url", "")
        if url:
            qualities[name] = url

    return {
        "player": "ok.ru",
        "embed_url": embed_url,
        "qualities": qualities,
        "referer": "https://ok.ru/",
    }


# ---------------------------------------------------------------------------
# 6. Dispatch by player domain
# ---------------------------------------------------------------------------

def extract_streams(iframe_src: str) -> Dict:
    """Detect player type and extract stream URLs from an iframe src URL."""
    if "voe.sx" in iframe_src or "caseyseemavoid.com" in iframe_src:
        return _extract_voe_stream(iframe_src)
    if "dood." in iframe_src:
        return _extract_dood_stream(iframe_src)
    if "ok.ru" in iframe_src:
        return _extract_okru_stream(iframe_src)
    return {"player": "unknown", "embed_url": iframe_src, "error": "Unsupported player"}


# ---------------------------------------------------------------------------
# 7. High-level convenience function
# ---------------------------------------------------------------------------

def get_movie_streams(title: str, max_movies: int = 3) -> List[Dict]:
    """
    Search 1tamilcrow.net for *title*, return stream URLs for every found movie.

    Args:
        title:      Movie title to search for.
        max_movies: How many search results to process (default 3).

    Returns:
        List of dicts:
        [
          {
            "movie_title": str,
            "movie_url": str,
            "sources": [
              {
                "label": str,            # e.g. "Source 1"
                "player": str,           # e.g. "VOE"
                "hls_master": str | None,
                "mp4_direct": str | None,
                "qualities": {"720p": "...", "1080p": "..."},
                "referer": str,
                ...
              }
            ]
          },
          ...
        ]
    """
    print(f"[*] Searching 1tamilcrow.net for: {title!r}")
    search_results = search_movies(title)

    if not search_results:
        print("[-] No results found.")
        return []

    all_data: List[Dict] = []

    for idx, result in enumerate(search_results[:max_movies]):
        print(f"\n[{idx+1}] {result['title']}")
        print(f"    URL: {result['url']}")

        try:
            page_data = get_movie_page(result["url"])
        except Exception as exc:
            print(f"    [!] Failed to fetch movie page: {exc}")
            continue

        sources: List[Dict] = []
        for iframe_info in page_data["iframes"]:
            label = iframe_info["label"]
            src = iframe_info["src"]
            print(f"    > {label}: {src}")

            try:
                stream = extract_streams(src)
                stream["label"] = label
                sources.append(stream)
                qual_str = ", ".join(stream.get("qualities", {}).keys()) or "N/A"
                hls_preview = (stream.get("hls_master") or "")[:80]
                print(f"      player={stream.get('player')}  qualities=[{qual_str}]")
                if hls_preview:
                    print(f"      hls={hls_preview}...")
            except Exception as exc:
                print(f"      [!] Error extracting streams: {exc}")
                sources.append({"label": label, "embed_url": src, "error": str(exc)})

        all_data.append({
            "movie_title": page_data["title"],
            "movie_url": page_data["url"],
            "description": page_data.get("description", ""),
            "sources": sources,
        })

    return all_data


# ---------------------------------------------------------------------------
# 8. CLI entrypoint
# ---------------------------------------------------------------------------

def _print_results(data: List[Dict]) -> None:
    print("\n" + "=" * 70)
    for movie in data:
        print(f"\nMOVIE : {movie['movie_title']}")
        print(f"URL   : {movie['movie_url']}")
        for src in movie["sources"]:
            print(f"\n  [{src.get('label', '?')}]  player={src.get('player', '?')}")
            if src.get("error"):
                print(f"    ERROR: {src['error']}")
                continue
            hls = src.get("hls_master")
            if hls:
                print(f"    HLS master  : {hls[:90]}...")
            mp4 = src.get("mp4_direct")
            if mp4:
                print(f"    MP4 direct  : {mp4[:90]}...")
            quals = src.get("qualities", {})
            if quals:
                print(f"    Qualities   :")
                for q, u in quals.items():
                    print(f"      {q:8s}  {u[:80]}...")
            ref = src.get("referer")
            if ref:
                print(f"    Referer     : {ref}")
            ttl = src.get("expires_in_seconds")
            if ttl:
                print(f"    Expires     : ~{ttl//3600}h after page load (IP-locked)")
        print()


if __name__ == "__main__":
    query = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else "Mookuthi Amman 2"
    results = get_movie_streams(query, max_movies=2)
    _print_results(results)
