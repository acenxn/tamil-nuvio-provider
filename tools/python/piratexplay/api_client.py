"""
piratexplay.cc — Python API Client (Stream Extraction)
========================================================
Reverse-engineered from live Chrome DevTools traffic on 2026-12-03.

Site: https://piratexplay.cc/
Type: Custom PHP anime/cartoon streaming site (Hindi / Tamil / Telugu / English / Japanese)

APIs & players discovered
--------------------------
  1.  search(query)                    → list[SearchResult]      HTML search results
  2.  get_series(series_slug)          → SeriesDetails           Series page (all episodes in HTML)
  3.  get_episode_servers(slug,s,e)    → EpisodeServers          15 servers per episode
  4.  get_ravok_streams(hash)          → RavokStreams             Server 1 (Ravok) HLS M3U8
  5.  decode_multi_server(b64)         → dict[lang, url]         Server 3 language links
  6.  get_all_streams(slug,s,e)        → dict                    One-call convenience wrapper

URL structure:
  /series/{name}-season-{n}-{tmdb_id}/         → series page
  /episode/{name}-season-{n}-{tmdb_id}-{s}x{e}/  → episode page (s=season, e=episode num)

Server architecture (observed 2026-12-03):
  options-0  → Server 1  "Ravok"       proxy/play.php?url=ravok.buzz/video/{hash} → HLS M3U8
  options-1  → Server 2  "Rubystm"     rubystm.com/e/{id}
  options-2  → Server 3  "Multi Audio" proxy/multi.php?data={b64} → {language: short.icu link}
  options-3  → Server 4  "HQ"          public/player/index11.php?id={id} (may be expired)
  options-4  → Server 5  "Vidstreaming" vidstreaming.xyz/v/{id}/
  options-5  → Server 6  "Gdmirrorbot" gdmirrorbot.nl/embed/{id}
  options-6  → Server 7  "Gdmirrorbot" gdmirrorbot.nl/embed/{id}
  options-7  → Server 8  "Gdmirrorbot" gdmirrorbot.nl/embed/{id}
  options-8  → Server 9  "Short"       short.icu/{id}
  options-9  → Server 10 "Strmup"      strmup.to/{id}
  options-10 → Server 11 "Cloudy"      cloudy.upns.one/#{id}
  options-11 → Server 12 "Turbonewvid" turbonewvid.com/t/{id}
  options-12 → Server 13 "Vidmoly"     vidmoly.net/embed-{id}.html
  options-13 → Server 14 "Abyssplayer" abyssplayer.com/{id}
  options-14 → Server 15 "Gdmirrorbot" gdmirrorbot.nl/embed/{id}

Authentication:
  - piratexplay.cc: Cloudflare-protected; needs cf_clearance cookie
  - ravok.buzz:     fireplayer_player session cookie (Zephyrix player)
                    curl_cffi Chrome impersonation used for TLS fingerprinting
                    Playwright Chromium fallback if curl_cffi unavailable

Run immediately (zero config):
  pip install requests beautifulsoup4 curl_cffi
  python api_client.py
"""

from __future__ import annotations

import base64
import json
import re
import sys
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urlencode, unquote

import requests
from bs4 import BeautifulSoup

# ---------------------------------------------------------------------------
# Optional TLS impersonation (curl_cffi) and Playwright fallback
# ---------------------------------------------------------------------------
try:
    from curl_cffi import requests as cffi_requests  # type: ignore
    _CFFI_AVAILABLE = True
except ImportError:
    _CFFI_AVAILABLE = False

try:
    from playwright.sync_api import sync_playwright  # type: ignore
    _PLAYWRIGHT_AVAILABLE = True
except ImportError:
    _PLAYWRIGHT_AVAILABLE = False

# ---------------------------------------------------------------------------
# Hard-coded credentials  (captured from live browser session 2026-12-03)
# ---------------------------------------------------------------------------

# piratexplay.cc — Cloudflare-protected site cookies
# If you get 403s, navigate to piratexplay.cc in Chrome, then copy
# cf_clearance from DevTools → Application → Cookies → piratexplay.cc
import os as _os

# Set PIRATEXPLAY_CF_CLEARANCE in your environment (cookies are IP-bound,
# so they are not committed to the repo).
SITE_COOKIES: dict[str, str] = {
    k: v for k, v in {
        "cf_clearance": _os.environ.get("PIRATEXPLAY_CF_CLEARANCE", ""),
    }.items() if v
}

# ravok.buzz Zephyrix player session cookie
# (same infrastructure as play.zephyrix.org used by watchanimeworld.one)
# If M3U8 extraction returns 403, navigate to ravok.buzz/video/{any_hash} in Chrome,
# copy fireplayer_player from DevTools → Application → Cookies → ravok.buzz
RAVOK_COOKIES: dict[str, str] = {
    "fireplayer_player": _os.environ.get("RAVOK_FIREPLAYER_COOKIE", ""),
}

BASE_URL   = "https://piratexplay.cc"
RAVOK_BASE = "https://ravok.buzz"

HEADERS: dict[str, str] = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "image/avif,image/webp,*/*;q=0.8"
    ),
    # Note: do NOT add Accept-Encoding — let the library handle it natively
    # so brotli/zstd responses are decoded automatically.
    "Referer": f"{BASE_URL}/",
}

# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------

@dataclass
class SearchResult:
    title: str
    slug: str           # e.g. "naruto-season-5-46260"
    url: str
    content_type: str   # "series" | "movie" | "unknown"
    tmdb_id: Optional[str] = None
    thumbnail: Optional[str] = None


@dataclass
class EpisodeItem:
    season: int
    number: int
    title: str
    url: str
    thumbnail: Optional[str] = None


@dataclass
class SeriesDetails:
    title: str
    slug: str
    url: str
    description: Optional[str]
    cover_image: Optional[str]
    tmdb_id: Optional[str]
    season_links: list[tuple[int, str]]  # [(season_num, url), ...]
    episodes: list[EpisodeItem]


@dataclass
class EpisodeServers:
    """All server URLs extracted from an episode page."""
    servers: dict[int, str]            # {0: url, 1: url, ...} (options-N → iframe src/data-src)
    server_names: dict[int, str]       # {0: "Ravok", 1: "Rubystm", ...}
    ravok_hash: Optional[str]          # 32-hex hash for ravok.buzz (may be in any slot)
    rubystm_codes: list                # StreamRuby embed codes (may be in multiple slots)
    multi_b64: Optional[str]           # base64 JSON for multi-audio server
    abyss_url: Optional[str]           # AbyssPlayer URL


@dataclass
class RavokStreams:
    """Streams returned by the ravok.buzz Zephyrix API."""
    hls_source: str         # tokenised M3U8 URL (expires ~1 h)
    secured_link: str       # same URL under a different JSON key
    thumbnail: Optional[str]
    raw_response: dict = field(default_factory=dict)


# ---------------------------------------------------------------------------
# Session setup
# ---------------------------------------------------------------------------

def _make_site_session():
    """Create an HTTP session for piratexplay.cc (Cloudflare bypass)."""
    # Always use plain requests with cf_clearance cookie — curl_cffi's TLS
    # fingerprint on Windows can trigger a TCP reset with Cloudflare.
    # The cf_clearance cookie is enough to bypass Cloudflare once obtained.
    s = requests.Session()
    s.headers.update(HEADERS)
    s.cookies.update(SITE_COOKIES)
    return s


def _make_ravok_session():
    """Return a session for ravok.buzz with Chrome TLS impersonation."""
    if _CFFI_AVAILABLE:
        for profile in ("chrome150", "chrome146", "chrome136", "chrome124"):
            try:
                s = cffi_requests.Session(impersonate=profile)
                for k, v in HEADERS.items():
                    s.headers[k] = v
                for k, v in RAVOK_COOKIES.items():
                    s.cookies.set(k, v, domain="ravok.buzz")
                return s
            except Exception:
                continue
    s = requests.Session()
    s.headers.update(HEADERS)
    s.cookies.update(RAVOK_COOKIES)
    return s


_site_session = None
_ravok_session = None


def _sess():
    global _site_session
    if _site_session is None:
        _site_session = _make_site_session()
    return _site_session


def _ravok_sess():
    global _ravok_session
    if _ravok_session is None:
        _ravok_session = _make_ravok_session()
    return _ravok_session


# ---------------------------------------------------------------------------
# 1. Search
# ---------------------------------------------------------------------------

def search(query: str) -> list[SearchResult]:
    """
    Search for anime / cartoon series and movies.

    Uses GET /?s={query} (HTML page, Cloudflare-protected).

    Parameters
    ----------
    query : str
        Search term, e.g. "naruto", "one piece".

    Returns
    -------
    list[SearchResult]
        Each result includes slug (e.g. "naruto-season-5-46260"),
        URL, content_type ("series" | "movie") and tmdb_id.
    """
    s = _sess()
    resp = s.get(BASE_URL, params={"s": query}, timeout=20)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    results: list[SearchResult] = []
    seen_slugs: set[str] = set()

    # Each search result is an <article> containing:
    #   <a href="/series/name-season-N-tmdbid">...</a>  (or /movies/...)
    #   <h2>Title</h2>
    for article in soup.select("article"):
        # Find the first link that goes to /series/ or /movies/
        a = None
        for link in article.find_all("a", href=True):
            href = link.get("href", "")
            if "/series/" in href or "/movies/" in href:
                a = link
                break
        if not a:
            continue

        url: str = a.get("href", "")
        if not url.startswith("http"):
            url = BASE_URL + url

        # Determine content type from URL path
        if "/series/" in url:
            ctype = "series"
        elif "/movies/" in url:
            ctype = "movie"
        else:
            continue

        slug = url.rstrip("/").rsplit("/", 1)[-1]
        if slug in seen_slugs:
            continue
        seen_slugs.add(slug)

        # Title from h2 (sibling of the link, not necessarily in the <a>)
        h2 = article.find(["h2", "h3", "h1"])
        title = h2.get_text(strip=True) if h2 else slug.replace("-", " ").title()

        # Extract TMDB ID from slug (last numeric segment)
        tmdb_m = re.search(r"-(\d+)$", slug)
        tmdb_id = tmdb_m.group(1) if tmdb_m else None

        # Thumbnail from img within article
        img = article.find("img")
        thumbnail: Optional[str] = None
        if img:
            thumbnail = img.get("src") or img.get("data-src")
            if thumbnail and not thumbnail.startswith("http"):
                thumbnail = None

        results.append(SearchResult(
            title=title, slug=slug, url=url,
            content_type=ctype, tmdb_id=tmdb_id, thumbnail=thumbnail
        ))

    return results


# ---------------------------------------------------------------------------
# 2. Series details & episode list
# ---------------------------------------------------------------------------

def get_series(series_slug: str, season: int = 1) -> SeriesDetails:
    """
    Fetch series metadata and episode list.

    GET /series/{series_slug}/

    The episode list for the requested season is fully embedded in the HTML —
    no AJAX required.

    Parameters
    ----------
    series_slug : str
        Slug as appears in the URL, e.g. "naruto-season-1-46260".
        The function automatically swaps the season number in the slug so you
        can pass the base name and choose any season:
            get_series("naruto-season-5-46260", season=1)
            → navigates to /series/naruto-season-1-46260/

    season : int
        Season number to load (default 1).

    Returns
    -------
    SeriesDetails
    """
    # Normalise slug: replace season-N with season-{target}
    slug_for_season = re.sub(r"-season-\d+-", f"-season-{season}-", series_slug)
    # Also handle slugs that don't already have season-N (e.g. bare name + tmdb_id)
    if f"-season-{season}-" not in slug_for_season:
        slug_for_season = series_slug

    url = f"{BASE_URL}/series/{slug_for_season}/"
    resp = _sess().get(url, timeout=20)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")

    # Title
    h1 = soup.find("h1")
    title = h1.get_text(strip=True) if h1 else slug_for_season.replace("-", " ").title()

    # Cover image
    og_img = soup.find("meta", property="og:image")
    cover_image = og_img.get("content") if og_img else None

    # Description
    og_desc = soup.find("meta", property="og:description") or \
              soup.find("meta", attrs={"name": "description"})
    description = og_desc.get("content", "").strip() if og_desc else None

    # TMDB ID from slug
    tmdb_m = re.search(r"-(\d+)$", slug_for_season)
    tmdb_id = tmdb_m.group(1) if tmdb_m else None

    # Season links
    season_links: list[tuple[int, str]] = []
    for a in soup.select("a[href*='/series/']"):
        href = a.get("href", "")
        m = re.search(r"/series/[^/]+-season-(\d+)-\d+/?", href)
        if m:
            sn = int(m.group(1))
            if (sn, href) not in season_links:
                season_links.append((sn, href))
    season_links.sort(key=lambda x: x[0])

    # Episodes: each episode is a link to /episode/...
    episodes: list[EpisodeItem] = []
    seen_urls: set[str] = set()
    for a in soup.select("a[href*='/episode/']"):
        ep_url = a.get("href", "")
        if ep_url in seen_urls:
            continue
        seen_urls.add(ep_url)

        # Parse season and episode from URL path e.g. .../naruto-season-1-46260-1x3/
        ep_m = re.search(r"-(\d+)x(\d+)/?$", ep_url.rstrip("/"))
        if not ep_m:
            continue
        ep_season = int(ep_m.group(1))
        ep_num = int(ep_m.group(2))

        # Title from sibling heading
        heading = a.find(["h1", "h2", "h3", "h4"])
        ep_title = heading.get_text(strip=True) if heading else f"Episode {ep_num}"
        if not ep_title or ep_title == ep_url:
            ep_title = f"S{ep_season:02d}E{ep_num:02d}"

        # Thumbnail from nearby img
        img = a.find("img")
        thumb: Optional[str] = None
        if img:
            thumb = img.get("src") or img.get("data-src")

        episodes.append(EpisodeItem(
            season=ep_season, number=ep_num,
            title=ep_title, url=ep_url, thumbnail=thumb
        ))

    # Sort by episode number
    episodes.sort(key=lambda e: (e.season, e.number))

    return SeriesDetails(
        title=title,
        slug=slug_for_season,
        url=url,
        description=description,
        cover_image=cover_image,
        tmdb_id=tmdb_id,
        season_links=season_links,
        episodes=episodes,
    )


# ---------------------------------------------------------------------------
# 3. Episode servers (parse all 15 servers from episode page)
# ---------------------------------------------------------------------------

def get_episode_servers(slug: str, season: int, episode: int) -> EpisodeServers:
    """
    Parse all player server URLs from an episode page.

    GET /episode/{slug}-{season}x{episode}/

    Parameters
    ----------
    slug : str
        Series slug, e.g. "naruto-season-1-46260".
        If the slug contains a different season number than ``season``,
        it is automatically corrected (e.g. "naruto-season-5-46260" with
        season=1 becomes "naruto-season-1-46260").
    season : int
        Season number (matches the number in the slug, e.g. 1).
    episode : int
        Episode number.

    Returns
    -------
    EpisodeServers
        Contains all server embed URLs plus extracted ravok hash,
        multi-audio base64, and abyssplayer URL.
    """
    # Auto-adjust slug so it matches the requested season
    slug = re.sub(r"-season-\d+-", f"-season-{season}-", slug)
    ep_url = f"{BASE_URL}/episode/{slug}-{season}x{episode}/"
    resp = _sess().get(ep_url, timeout=20)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")

    servers: dict[int, str] = {}
    server_names: dict[int, str] = {}
    ravok_hash: Optional[str] = None
    rubystm_codes: list = []
    multi_b64: Optional[str] = None
    abyss_url: Optional[str] = None

    # Map server button text to option index
    for btn in soup.select(".aa-tbs-video .btn"):
        href = btn.get("href", "")
        m = re.search(r"#options-(\d+)", href)
        if m:
            idx = int(m.group(1))
            raw = btn.get_text(" ", strip=True)
            # Clean up: "Server 1 Ravok - Multi Audio" → "Ravok"
            name_m = re.search(r"Server\s+\d+\s+(.+?)(?:\s*-\s*Multi Audio)?$", raw, re.I)
            server_names[idx] = name_m.group(1).strip() if name_m else raw

    # Extract iframe src from each options-N div
    # Search ALL slots for each provider (slot position varies per episode/series)
    for div in soup.find_all(id=re.compile(r"^options-\d+$")):
        idx = int(div.get("id", "").replace("options-", ""))
        iframe = div.find("iframe")
        if not iframe:
            continue
        src = iframe.get("src") or iframe.get("data-src") or ""
        if not src:
            continue
        servers[idx] = src

        # Ravok hash (may appear in any slot — look in all, take first found)
        if ravok_hash is None and "ravok.buzz/video/" in src:
            hash_m = re.search(r"ravok\.buzz/video/([a-f0-9]{32})", src)
            if hash_m:
                ravok_hash = hash_m.group(1)

        # Rubystm embed codes (may appear in multiple slots)
        if "rubystm.com/e/" in src:
            code_m = re.search(r"rubystm\.com/e/([A-Za-z0-9]+)", src)
            if code_m and code_m.group(1) not in rubystm_codes:
                rubystm_codes.append(code_m.group(1))

        # Multi-audio proxy (may appear in any slot)
        if multi_b64 is None and "proxy/multi.php" in src:
            b64_m = re.search(r"[?&]data=([A-Za-z0-9+/=]+)", src)
            if b64_m:
                multi_b64 = b64_m.group(1)

        # AbyssPlayer (may appear in any slot)
        if abyss_url is None and "abyssplayer" in src:
            abyss_url = src

    return EpisodeServers(
        servers=servers,
        server_names=server_names,
        ravok_hash=ravok_hash,
        rubystm_codes=rubystm_codes,
        multi_b64=multi_b64,
        abyss_url=abyss_url,
    )


# ---------------------------------------------------------------------------
# 4. ravok.buzz stream extraction (Zephyrix API)
# ---------------------------------------------------------------------------

def _ravok_post_cffi(video_hash: str, referer: str) -> Optional[dict]:
    """POST to ravok.buzz Zephyrix API using curl_cffi Chrome impersonation."""
    if not _CFFI_AVAILABLE:
        return None
    api_url = f"{RAVOK_BASE}/player/index.php?data={video_hash}&do=getVideo"
    body = urlencode({"hash": video_hash, "r": referer})
    extra_headers = {
        "x-requested-with": "XMLHttpRequest",
        "origin": RAVOK_BASE,
        "referer": f"{RAVOK_BASE}/video/{video_hash}",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
    }
    for profile in ("chrome150", "chrome146", "chrome136", "chrome124"):
        try:
            s = cffi_requests.Session(impersonate=profile)
            for k, v in HEADERS.items():
                s.headers[k] = v
            for k, v in extra_headers.items():
                s.headers[k] = v
            s.cookies.set("fireplayer_player",
                          RAVOK_COOKIES["fireplayer_player"], domain="ravok.buzz")
            resp = s.post(api_url, data=body, timeout=20)
            if resp.status_code == 200:
                return resp.json()
        except Exception:
            continue
    return None


def _find_chromium() -> Optional[str]:
    """Locate a Playwright/system Chrome executable."""
    import os, glob
    base = os.path.join(os.environ.get("LOCALAPPDATA", ""), "ms-playwright")
    if os.path.isdir(base):
        for pattern in [
            os.path.join(base, "chromium-*", "chrome-win64", "chrome.exe"),
            os.path.join(base, "chromium_headless_shell-*",
                         "chrome-headless-shell-win64", "chrome-headless-shell.exe"),
        ]:
            matches = sorted(glob.glob(pattern), reverse=True)
            if matches:
                return matches[0]
    for path in [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]:
        if os.path.isfile(path):
            return path
    return None


def _ravok_post_playwright(video_hash: str, referer: str) -> Optional[dict]:
    """Fallback: use Playwright headless Chromium to call the ravok.buzz API."""
    if not _PLAYWRIGHT_AVAILABLE:
        return None
    api_url = f"{RAVOK_BASE}/player/index.php?data={video_hash}&do=getVideo"
    post_body = urlencode({"hash": video_hash, "r": referer})
    try:
        chromium = _find_chromium()
        with sync_playwright() as p:
            kwargs: dict = {"headless": True}
            if chromium:
                kwargs["executable_path"] = chromium
            browser = p.chromium.launch(**kwargs)
            ctx = browser.new_context(
                user_agent=HEADERS["User-Agent"],
                locale="en-US",
            )
            ctx.add_cookies([{
                "name": "fireplayer_player",
                "value": RAVOK_COOKIES["fireplayer_player"],
                "domain": "ravok.buzz",
                "path": "/",
            }])
            page = ctx.new_page()
            page.goto(f"{RAVOK_BASE}/video/{video_hash}",
                      wait_until="domcontentloaded", timeout=30_000)
            result = page.evaluate(
                """([url, body]) => fetch(url, {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
                        'x-requested-with': 'XMLHttpRequest',
                    },
                    body: body,
                }).then(r => r.json())""",
                [api_url, post_body],
            )
            browser.close()
            return result
    except Exception:
        return None


def get_ravok_streams(video_hash: str,
                      referer: str = BASE_URL + "/") -> RavokStreams:
    """
    Retrieve HLS stream URL from the ravok.buzz Zephyrix API.

    POST https://ravok.buzz/player/index.php?data={hash}&do=getVideo
    Body: hash={hash}&r={referer_encoded}
    Cookie: fireplayer_player={...}

    The response JSON contains:
      - ``videoSource``  — tokenised M3U8 URL (~1 h validity, multiple qualities + audio langs)
      - ``securedLink``  — same URL (alternative key)
      - ``videoImage``   — thumbnail URL

    Strategy (tried in order):
      1. curl_cffi Chrome impersonation (fast)
      2. Playwright headless Chromium (genuine TLS; slower)

    Parameters
    ----------
    video_hash : str
        32-character hex hash from the episode's options-0 iframe src.
    referer : str
        Embedding page URL (defaults to site root).

    Returns
    -------
    RavokStreams
        ``hls_source`` is the M3U8 URL.  Play with VLC, ffplay, or any HLS player.

    Raises
    ------
    RuntimeError
        If both strategies fail.
    """
    data = _ravok_post_cffi(video_hash, referer)
    if data is None:
        data = _ravok_post_playwright(video_hash, referer)
    if data is None:
        raise RuntimeError(
            "Could not reach ravok.buzz API.\n"
            "Install curl_cffi:    pip install curl_cffi\n"
            "Install Playwright:   pip install playwright && py -m playwright install chromium\n"
            "Also check if fireplayer_player cookie has expired (see RAVOK_COOKIES in script)."
        )
    return RavokStreams(
        hls_source=data.get("videoSource", ""),
        secured_link=data.get("securedLink", ""),
        thumbnail=data.get("videoImage"),
        raw_response=data,
    )


# ---------------------------------------------------------------------------
# 5. StreamRuby (Rubystm) stream extraction
# ---------------------------------------------------------------------------
#
# Rubystm embeds redirect to nuvorel.top (StreamRuby CDN).
# The site uses plain Cloudflare without a persistent cf_clearance cookie,
# so a plain requests.Session with a proper User-Agent is enough.
#
# Flow:
#   1. GET https://rubystm.com/e/{code}  → redirects to nuvorel.top/e/{code}
#   2. POST https://nuvorel.top/dl  body: op=embed&file_code={code}&auto=1&referer=
#   3. Parse master.m3u8 URL from response HTML
#      Format: https://{cdn}.streamruby.net/hls2/.../master.m3u8?t=...&e=32400
#      Expires in ~9 hours.
# ---------------------------------------------------------------------------

def get_rubystm_stream(embed_code: str) -> dict:
    """
    Extract the HLS M3U8 stream from a StreamRuby (rubystm.com) embed.

    Parameters
    ----------
    embed_code : str
        12-character alphanumeric code from the rubystm.com iframe src,
        e.g. "bzngcazkrso4" from "https://rubystm.com/e/bzngcazkrso4".

    Returns
    -------
    dict::

        {
          "hls_m3u8": "https://{cdn}.streamruby.net/hls2/.../master.m3u8?t=...&e=32400",
          "embed_code": "bzngcazkrso4",
          "cdn_base": "https://ozovxg2t3b2c8m8g.streamruby.net",
        }

    Raises
    ------
    RuntimeError
        If the M3U8 URL cannot be extracted.

    Notes
    -----
    - M3U8 expires in ~9 hours (e=32400 seconds).
    - The M3U8 is a multi-quality playlist (l=low, n=normal, h=high).
    - Play with VLC or MPV for quality selection.
    """
    s = requests.Session()
    s.headers.update({
        "User-Agent": HEADERS["User-Agent"],
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    })

    embed_url = f"https://rubystm.com/e/{embed_code}"

    # Step 1: GET embed page (follow redirect from rubystm → nuvorel.top)
    r1 = s.get(embed_url, timeout=20, allow_redirects=True)
    r1.raise_for_status()

    # Confirm we got the player page (not a hard CF block)
    if "file_code" not in r1.text and "just a moment" in r1.text.lower():
        raise RuntimeError(
            f"Cloudflare blocked access to StreamRuby embed {embed_code}.\n"
            "This is unusual — try again or use a different server."
        )

    # Determine the nuvorel.top base URL from the final URL
    final_url = str(r1.url)
    nuvorel_base = "/".join(final_url.split("/")[:3])  # https://nuvorel.top

    # Step 2: POST to /dl to get the player HTML with the M3U8 URL
    r2 = s.post(
        f"{nuvorel_base}/dl",
        data={"op": "embed", "file_code": embed_code, "auto": "1", "referer": ""},
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Origin": nuvorel_base,
            "Referer": f"{nuvorel_base}/e/{embed_code}",
        },
        timeout=20,
    )
    r2.raise_for_status()

    # Step 3: Extract M3U8 URL
    m3u8_m = re.search(r'(https?://[^\s"\'\\]+streamruby\.net/hls2/[^\s"\'\\]+\.m3u8[^\s"\'\\]*)', r2.text)
    if not m3u8_m:
        # Try generic m3u8
        m3u8_m = re.search(r'(https?://[^\s"\'\\]+\.m3u8[^\s"\'\\]*)', r2.text)
    if not m3u8_m:
        raise RuntimeError(
            f"Could not find M3U8 URL in StreamRuby response for embed {embed_code}.\n"
            "The video may have been removed or the embed code may have expired."
        )

    m3u8_url = m3u8_m.group(1).rstrip(",]")

    # CDN base from URL
    cdn_m = re.match(r"(https?://[^/]+)", m3u8_url)
    cdn_base = cdn_m.group(1) if cdn_m else None

    return {
        "hls_m3u8":   m3u8_url,
        "embed_code": embed_code,
        "cdn_base":   cdn_base,
    }


# ---------------------------------------------------------------------------
# 6. Decode multi-audio server
# ---------------------------------------------------------------------------

def decode_multi_server(multi_b64: str) -> dict[str, str]:
    """
    Decode the base64 JSON from the multi-audio server (options-2) into
    a language → URL mapping.

    Parameters
    ----------
    multi_b64 : str
        Base64 string from proxy/multi.php?data={b64}.

    Returns
    -------
    dict  e.g. {"Hindi": "https://short.icu/6q7BvdjlN", "Tamil": ..., ...}
        Note: short.icu URLs are shortlinks — follow redirects to get the actual video URL.
    """
    decoded = base64.b64decode(unquote(multi_b64)).decode("utf-8")
    entries = json.loads(decoded)
    return {e["language"]: e["link"] for e in entries}


# ---------------------------------------------------------------------------
# 6. High-level convenience: all streams for one episode
# ---------------------------------------------------------------------------

def get_all_streams(slug: str, season: int, episode: int) -> dict:
    """
    One-call helper that extracts all available streams for an episode.

    Parameters
    ----------
    slug : str
        Series slug, e.g. "naruto-season-1-46260".
    season : int
        Season number (must match the season number in the slug).
    episode : int
        Episode number.

    Returns
    -------
    dict::

        {
          "episode_url": "https://piratexplay.cc/episode/naruto-season-1-46260-1x1/",
          "server1_ravok": {
              "hls_m3u8": "https://ravok.buzz/cdn/hls/.../master.m3u8?...",  # ~1h TTL
              "thumbnail": "https://...",
          },
          "server3_multi": {
              "Hindi":    "https://short.icu/6q7BvdjlN",
              "Tamil":    "https://short.icu/f-bzOAkpZ",
              "English":  "https://short.icu/PCuDIGRqu",
              ...
          },
          "server14_abyss": "https://abyssplayer.com/pftecBptl",
          "all_servers": {
              0: "https://piratexplay.cc/proxy/play.php?url=...",
              1: "https://rubystm.com/e/...",
              2: "https://piratexplay.cc/proxy/multi.php?data=...",
              ...
          },
          "server_names": {0: "Ravok", 1: "Rubystm", ...}
        }

    Notes
    -----
    - M3U8 URLs from ravok.buzz expire in ~1 hour.  Re-call this function to refresh.
    - short.icu URLs in server3_multi are redirect links — open in browser or follow
      with requests to get the final video URL.
    """
    # Auto-adjust slug to match requested season
    slug = re.sub(r"-season-\d+-", f"-season-{season}-", slug)
    ep_url = f"{BASE_URL}/episode/{slug}-{season}x{episode}/"
    srv = get_episode_servers(slug, season, episode)

    result: dict = {
        "episode_url":    ep_url,
        "server_ravok":   None,   # ravok.buzz HLS M3U8 (multi-lang audio, ~1h TTL)
        "server_rubystm": None,   # StreamRuby HLS M3U8 (multi-quality, ~9h TTL)
        "server_multi":   None,   # language → short.icu shortlinks
        "server_abyss":   srv.abyss_url,
        "all_servers":    srv.servers,
        "server_names":   srv.server_names,
        # Legacy keys kept for backward compat
        "server1_ravok":  None,
        "server3_multi":  None,
        "server14_abyss": srv.abyss_url,
    }

    # Ravok (Zephyrix) — HLS M3U8 with multi-language audio
    if srv.ravok_hash:
        try:
            streams = get_ravok_streams(srv.ravok_hash, referer=ep_url)
            m3u8 = streams.hls_source or streams.secured_link
            result["server_ravok"] = result["server1_ravok"] = {
                "hls_m3u8":  m3u8,
                "thumbnail": streams.thumbnail,
            }
        except Exception as exc:
            result["server_ravok"] = result["server1_ravok"] = {"error": str(exc)}

    # StreamRuby — multi-quality HLS M3U8 (plain requests, no TLS tricks needed)
    if srv.rubystm_codes:
        for code in srv.rubystm_codes:
            try:
                rb = get_rubystm_stream(code)
                result["server_rubystm"] = rb
                break  # use first working code
            except Exception as exc:
                result["server_rubystm"] = {"error": str(exc)}

    # Multi-audio (short.icu shortlinks per language)
    if srv.multi_b64:
        try:
            langs = decode_multi_server(srv.multi_b64)
            result["server_multi"] = result["server3_multi"] = langs
        except Exception as exc:
            result["server_multi"] = result["server3_multi"] = {"error": str(exc)}

    return result


# ===========================================================================
# THENGAMOODI.BLOGSPOT.COM — Blogger Native Video Extraction
# ===========================================================================
#
# thengamoodibenh.blogspot.com is a Tamil cartoon blog that hosts 4 Ben 10
# series in Tamil dub. Each episode is a separate Blogger post on
# thengamooditoons.blogspot.com with a native Blogger video embed.
#
# How it works:
#   1. Each episode page contains a Blogger <iframe> pointing to:
#        https://www.blogger.com/video.g?token={TOKEN}&origin={domain}
#   2. Fetching that URL returns a page with a c-wiz element whose data-p
#      attribute contains a JSON array.  Encoded inside that array is a
#      direct mp4 stream URL on googlevideo.com (Google's CDN).
#   3. The googlevideo URL is IP-bound and expires in ~8 hours; it can be
#      played directly in VLC/MPV without any login.
#
# Quality: 360p MP4 (Blogger limits hosted video to 360p / itag=18).
# No Google login required — all episodes are publicly accessible.
# ===========================================================================

# Index pages for each Ben 10 series on thengamoodibenh.blogspot.com
BEN10_SERIES: dict[str, str] = {
    "classic":       "https://thengamoodibenh.blogspot.com/2021/06/ben-10-classic.html",
    "alien_force":   "https://thengamoodibenh.blogspot.com/2021/06/ben-10-alien-force.html",
    "ultimate_alien":"https://thengamoodibenh.blogspot.com/2021/06/ben-10-ultimate-alien.html",
    "omniverse":     "https://thengamoodibenh.blogspot.com/2021/06/ben-10-omniverse.html",
}


def _make_blogger_session() -> requests.Session:
    """Plain session for Blogger/thengamoodi — no special cookies needed."""
    s = requests.Session()
    s.headers.update({
        "User-Agent": HEADERS["User-Agent"],
        "Accept-Language": "en-US,en;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    })
    return s


def get_thengamoodi_episodes(series: str = "classic") -> list[dict]:
    """
    Get all Ben 10 episode links from a thengamoodibenh.blogspot.com index page.

    Parameters
    ----------
    series : str
        One of: "classic", "alien_force", "ultimate_alien", "omniverse".

    Returns
    -------
    list[dict]
        Each entry: {"title": str, "url": str, "series": str}
        URL points to thengamooditoons.blogspot.com episode page.

    Example
    -------
    >>> eps = get_thengamoodi_episodes("classic")
    >>> print(eps[0])
    {"title": "And then there was 10", "url": "http://thengamooditoons.blogspot.com/...", "series": "classic"}
    """
    index_url = BEN10_SERIES.get(series)
    if not index_url:
        raise ValueError(
            f"Unknown series {series!r}. Available: {list(BEN10_SERIES)}"
        )

    s = _make_blogger_session()
    r = s.get(index_url, timeout=20)
    r.raise_for_status()

    soup = BeautifulSoup(r.text, "html.parser")

    episodes = []
    seen = set()
    for a in soup.find_all("a", href=re.compile(r"thengamooditoons\.blogspot\.com")):
        url = a.get("href", "")
        title = a.get_text(strip=True)
        if url and url not in seen and title:
            seen.add(url)
            episodes.append({"title": title, "url": url, "series": series})

    return episodes


def get_blogger_video_url(episode_url: str) -> dict:
    """
    Extract the direct video stream from a thengamooditoons.blogspot.com episode page.

    Two-step extraction:
      1. Fetch episode page → find Blogger video.g iframe token
      2. Fetch blogger.com/video.g?token={TOKEN} → parse data-p attribute
         → decode the googlevideo.com MP4 stream URL

    Parameters
    ----------
    episode_url : str
        URL of a thengamooditoons episode post, e.g.:
        "http://thengamooditoons.blogspot.com/2018/07/and-then-there-was-10.html"

    Returns
    -------
    dict::

        {
          "video_url":    "https://rr1---.googlevideo.com/videoplayback?...",
          "thumbnail":    "https://i9.ytimg.com/vi_blogger/...",
          "token":        "AD6v5dz...",
          "expires":      1796318662,       # Unix timestamp (~8 h from extraction)
          "quality":      "360p",
          "duration_secs": 1404.157,        # episode duration
          "episode_url":  episode_url,
        }

    Raises
    ------
    ValueError
        If no Blogger video iframe is found on the episode page.
    RuntimeError
        If the googlevideo URL cannot be parsed from the Blogger player page.

    Notes
    -----
    - The video_url is IP-bound (tied to your machine's public IP) and
      time-limited (~8 hours).  Run this function again to get a fresh URL.
    - Play with:  vlc "https://rr1---.googlevideo.com/..."
                  mpv "https://rr1---.googlevideo.com/..."
    """
    s = _make_blogger_session()

    # --- Step 1: Fetch episode page and extract Blogger video token ---
    r = s.get(episode_url, timeout=20)
    r.raise_for_status()

    soup = BeautifulSoup(r.text, "html.parser")
    iframe = soup.find("iframe", src=re.compile(r"blogger\.com/video\.g\?token="))
    if not iframe:
        raise ValueError(
            f"No Blogger video iframe found on {episode_url}\n"
            "The video may have been removed or the page structure changed."
        )

    iframe_src: str = iframe.get("src", "")
    token_m = re.search(r"[?&]token=([^&]+)", iframe_src)
    if not token_m:
        raise ValueError(f"Could not extract token from iframe src: {iframe_src}")
    token = token_m.group(1)

    # Determine origin for the Blogger player URL
    origin_m = re.search(r"[?&]origin=([^&]+)", iframe_src)
    origin = origin_m.group(1) if origin_m else "thengamooditoons.blogspot.com"

    # --- Step 2: Fetch Blogger video player page ---
    player_url = f"https://www.blogger.com/video.g?token={token}&origin={origin}"
    r2 = s.get(player_url, timeout=20, headers={"Referer": episode_url})
    r2.raise_for_status()

    html = r2.text

    # The c-wiz element carries data-p with the full video metadata as a
    # JSON-like array.  The googlevideo URL lives in the first entry of
    # data-p's inner list at [1,null,[["{URL}",[18]]]].
    # It's double-encoded: outer HTML entities (&quot;) + inner = / &.
    data_p_m = re.search(r'data-p="(%.@\.[^"]+)"', html)
    if not data_p_m:
        raise RuntimeError(
            "Could not find data-p attribute in Blogger video player page.\n"
            f"Token: {token}"
        )

    raw = data_p_m.group(1)

    # Unescape HTML entities in data-p
    raw = (
        raw.replace("&quot;", '"')
           .replace("&amp;", "&")
           .replace("&lt;", "<")
           .replace("&gt;", ">")
    )
    # Unescape unicode escapes
    raw = raw.replace("\\u003d", "=").replace("\\u0026", "&")

    # Find googlevideo.com stream URL
    # Pattern: https://rr{N}---{shard}.googlevideo.com/videoplayback?...
    # Note: commas ARE legal in URL query params (e.g. met=16789,...), so
    # we exclude only whitespace, double-quotes, and backslash as delimiters.
    video_m = re.search(
        r'(https://rr\d+---[^"\s\\]+googlevideo\.com/videoplayback[^"\s\\]+)',
        raw,
    )
    if not video_m:
        raise RuntimeError(
            "Could not extract googlevideo URL from Blogger player data-p.\n"
            "The video may be unavailable, region-blocked, or the token has expired."
        )
    video_url = video_m.group(1)

    # Thumbnail (ytimg.com)
    thumb_m = re.search(r'(https://i\d+\.ytimg\.com/vi_blogger/[^"\s,\\]+)', raw)
    thumbnail = thumb_m.group(1) if thumb_m else None

    # Expiry timestamp
    exp_m = re.search(r"expire=(\d+)", video_url)
    expires = int(exp_m.group(1)) if exp_m else None

    # Duration
    dur_m = re.search(r"dur=([\d.]+)", video_url)
    duration = float(dur_m.group(1)) if dur_m else None

    return {
        "video_url":     video_url,
        "thumbnail":     thumbnail,
        "token":         token,
        "expires":       expires,
        "quality":       "360p",
        "duration_secs": duration,
        "episode_url":   episode_url,
    }


# ---------------------------------------------------------------------------
# CLI / smoke test
# ---------------------------------------------------------------------------

def main() -> None:
    import io, sys as _sys
    if hasattr(_sys.stdout, "reconfigure"):
        try:
            _sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass

    print("=" * 65)
    print("  piratexplay.cc + thengamoodi.blogspot -- Stream Client")
    print("=" * 65)

    # --- 1. Search ---
    print("\n> Searching for 'naruto' ...")
    results = search("naruto")
    print(f"  Found {len(results)} result(s):")
    for r in results[:5]:
        print(f"  → [{r.content_type}] {r.title}  slug={r.slug}  tmdb={r.tmdb_id}")

    if not results:
        print("  No results.  cf_clearance cookie may have expired.\n"
              "  Navigate to piratexplay.cc in Chrome, copy cf_clearance\n"
              "  from DevTools → Application → Cookies and update SITE_COOKIES.")
        sys.exit(1)

    # Use plain naruto (not shippuden) for the test — prefer the first naruto series result
    target_slug = None
    for r in results:
        if "naruto" in r.slug.lower() and "shippuden" not in r.slug.lower() and r.content_type == "series":
            target_slug = r.slug
            break
    if not target_slug:
        target_slug = results[0].slug

    print(f"\n  Using slug: {target_slug}")
    # Normalise to season 1 for the demo
    target_slug_s1 = re.sub(r"-season-\d+-", "-season-1-", target_slug)

    # --- 2. Series details ---
    print(f"\n> Getting series details (Season 1) for {target_slug_s1} ...")
    try:
        details = get_series(target_slug_s1, season=1)
        print(f"  Title       : {details.title}")
        print(f"  TMDB ID     : {details.tmdb_id}")
        season_nums = sorted(set(s for s, _ in details.season_links))
        print(f"  Seasons     : {season_nums}")
        print(f"  Episodes    : {len(details.episodes)}")
        for ep in details.episodes[:3]:
            print(f"    E{ep.number:02d}: {ep.title}")
            print(f"         {ep.url}")
    except Exception as exc:
        print(f"  ERROR: {exc}")
        details = None

    # Use the adjusted slug for episodes
    ep_slug = target_slug_s1

    # --- 3. Episode servers ---
    print(f"\n> Parsing episode servers for S1E1 ...")
    srv = None
    try:
        srv = get_episode_servers(ep_slug, season=1, episode=1)
        print(f"  Ravok hash    : {srv.ravok_hash}")
        print(f"  Rubystm codes : {srv.rubystm_codes}")
        print(f"  Multi b64     : {'<present>' if srv.multi_b64 else None}")
        print(f"  Abyss URL     : {srv.abyss_url}")
        print(f"  Total servers : {len(srv.servers)}")
        for idx in sorted(srv.servers.keys())[:5]:
            name = srv.server_names.get(idx, "?")
            url_short = srv.servers[idx][:70]
            print(f"    [{idx}] {name}: {url_short}...")
    except Exception as exc:
        print(f"  ERROR: {exc}")

    # --- 4. ravok.buzz M3U8 extraction ---
    if srv and srv.ravok_hash:
        print(f"\n> Extracting HLS stream from ravok.buzz (Server 1) ...")
        ep_url_s1e1 = f"{BASE_URL}/episode/{ep_slug}-1x1/"
        try:
            streams = get_ravok_streams(srv.ravok_hash, referer=ep_url_s1e1)
            print(f"  HLS M3U8  : {streams.hls_source[:90]}...")
            print(f"  Thumbnail : {streams.thumbnail}")
            print(f"\n  Play with:  vlc \"{streams.hls_source}\"")
            print(f"              mpv \"{streams.hls_source}\"")
        except RuntimeError as exc:
            print(f"  ERROR: {exc}")
    elif srv:
        print("\n  Server 1 (Ravok): no hash found on this episode")

    # --- 5. Multi-audio server ---
    if srv and srv.multi_b64:
        print(f"\n> Decoding Server 3 (Multi Audio) language links ...")
        try:
            lang_links = decode_multi_server(srv.multi_b64)
            for lang, url in lang_links.items():
                print(f"  [{lang}] {url}")
        except Exception as exc:
            print(f"  ERROR: {exc}")

    # --- 6. Full convenience wrapper ---
    print(f"\n> Full get_all_streams() for S1E1 ...")
    try:
        all_streams = get_all_streams(ep_slug, 1, 1)
        print(f"  Episode URL: {all_streams['episode_url']}")
        if all_streams.get("server1_ravok"):
            s1 = all_streams["server1_ravok"]
            if isinstance(s1, dict) and "hls_m3u8" in s1:
                print(f"  Server 1 M3U8: {s1['hls_m3u8'][:80]}...")
            elif isinstance(s1, dict) and "error" in s1:
                print(f"  Server 1 error: {s1['error']}")
        if all_streams.get("server3_multi"):
            s3 = all_streams["server3_multi"]
            if isinstance(s3, dict):
                for lang, url in s3.items():
                    if isinstance(url, str):
                        print(f"  Server 3 [{lang}]: {url}")
        if all_streams.get("server14_abyss"):
            print(f"  Server 14 (Abyss): {all_streams['server14_abyss']}")
        print(f"  All servers: {list(all_streams['all_servers'].keys())}")
    except Exception as exc:
        print(f"  ERROR: {exc}")

    # -----------------------------------------------------------------------
    # POKEMON  — StreamRuby server test (no Ravok on Pokemon)
    # -----------------------------------------------------------------------
    print("\n" + "=" * 65)
    print("  POKEMON + POWER RANGERS — Stream Tests")
    print("=" * 65)

    for test_title, test_query, test_season, test_ep in [
        ("Pokemon S1E1",       "pokemon",       1, 1),
        ("Power Rangers S1E1", "power rangers", 1, 1),
    ]:
        print(f"\n> {test_title} ...")
        try:
            res = search(test_query)
            # pick the main (non-spinoff) series
            main_series = next((r for r in res if r.content_type == "series"
                                and test_query.split()[0].lower() in r.slug.lower()), None)
            if not main_series:
                print(f"  No series found for '{test_query}'")
                continue
            slug = re.sub(r"-season-\d+-", f"-season-{test_season}-", main_series.slug)
            print(f"  Slug: {slug}")
            srv2 = get_episode_servers(slug, test_season, test_ep)
            print(f"  Ravok hash    : {srv2.ravok_hash}")
            print(f"  Rubystm codes : {srv2.rubystm_codes}")
            print(f"  Total servers : {len(srv2.servers)}")

            # Try Rubystm first for Pokemon (no Ravok)
            if srv2.rubystm_codes:
                print(f"  > Extracting StreamRuby stream ({srv2.rubystm_codes[0]}) ...")
                try:
                    rb = get_rubystm_stream(srv2.rubystm_codes[0])
                    print(f"  StreamRuby M3U8 : {rb['hls_m3u8'][:90]}...")
                    print(f"  Play: vlc \"{rb['hls_m3u8']}\"")
                except Exception as e:
                    print(f"  StreamRuby error: {e}")
            elif srv2.ravok_hash:
                print(f"  > Extracting Ravok stream ({srv2.ravok_hash[:8]}...) ...")
                try:
                    ep_url2 = f"{BASE_URL}/episode/{slug}-{test_season}x{test_ep}/"
                    rstr = get_ravok_streams(srv2.ravok_hash, referer=ep_url2)
                    print(f"  Ravok M3U8 : {rstr.hls_source[:90]}...")
                except Exception as e:
                    print(f"  Ravok error: {e}")
        except Exception as exc:
            print(f"  ERROR: {exc}")

    # -----------------------------------------------------------------------
    # THENGAMOODI BEN 10 (Blogger native video extraction)
    # -----------------------------------------------------------------------
    print("\n" + "=" * 65)
    print("  THENGAMOODI — Ben 10 (Tamil) Stream Extraction")
    print("=" * 65)

    print("\n> Getting Ben 10 Classic episode list from thengamoodibenh.blogspot.com ...")
    try:
        eps = get_thengamoodi_episodes("classic")
        print(f"  Found {len(eps)} episodes in Ben 10 Classic.")
        for ep in eps[:5]:
            print(f"  → {ep['title']}")
            print(f"     {ep['url']}")

        if eps:
            print(f"\n> Extracting stream for Episode 1: {eps[0]['title']} ...")
            info = get_blogger_video_url(eps[0]["url"])
            print(f"  Quality     : {info['quality']}")
            print(f"  Duration    : {info['duration_secs']}s  ({int(info['duration_secs'] or 0)//60} min)")
            print(f"  Expires     : {info['expires']} (Unix timestamp ~8 h from extraction)")
            print(f"  Thumbnail   : {info['thumbnail']}")
            url_preview = (info["video_url"] or "")[:100]
            print(f"  Video URL   : {url_preview}...")
            print(f"\n  Play with:  vlc \"{info['video_url']}\"")
            print(f"              mpv \"{info['video_url']}\"")
    except Exception as exc:
        print(f"  ERROR: {exc}")

    print("\nOK Done.")
    print("\nNOTE:  NOTES:")
    print("   • M3U8 URLs from piratexplay.cc expire in ~1 hour.")
    print("   • googlevideo.com URLs from thengamoodi expire in ~8 hours and are IP-bound.")
    print("   • If piratexplay search returns nothing, update cf_clearance in SITE_COOKIES.")
    print("   • If ravok.buzz API fails, update fireplayer_player in RAVOK_COOKIES.")
    print("   • Thengamoodi videos are 360p MP4 (Blogger's upload quality limit).")


if __name__ == "__main__":
    main()
