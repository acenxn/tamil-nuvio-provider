"""
animesalt.cx — Python API Client (Stream Extraction)
======================================================
Reverse-engineered from live Chrome DevTools traffic on 2026-11-29.

Site: https://animesalt.cx/
Type: WordPress-based anime streaming site (Hindi / Tamil / Telugu / English / Japanese)

APIs & players discovered
--------------------------
  1.  search(query)                    → list[SearchResult]        AJAX live-search + HTML search
  2.  get_series(slug)                 → SeriesDetails             Series metadata + season list
  3.  get_episodes(slug, season)       → list[EpisodeItem]         WordPress AJAX season endpoint
  4.  get_episode_players(slug, s, e)  → PlayersInfo               3 servers on each episode page
  5.  get_ravok_streams(hash)          → RavokStreams               Server 1 (MyStream) HLS M3U8
  6.  get_abyss_players(slug, s, e)    → dict[lang, url]           Server 2 (Abyss) lang URLs
  7.  get_all_streams(slug, s, e)      → dict                      One-call convenience wrapper

Server architecture (observed live 2026-11-29):
  options-0  →  SERVER 1  "MyStream"   ravok.buzz/video/{hash}  → HLS M3U8
  options-1  →  SERVER 2  "Abyss"      plyr/player.php?data={b64} → AbyssPlayer lang URLs
  options-2  →  SERVER 3  "StreamHG"   cybervynx.com embed URL

Authentication:
  - animesalt.cx:  no Cloudflare clearance required at time of capture
  - ravok.buzz:    fireplayer_player session cookie (from RAVOK_FIREPLAYER_COOKIE env var)
                   curl_cffi Chrome impersonation used for TLS fingerprinting
                   Playwright Chromium used as fallback if curl_cffi fails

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
from urllib.parse import urlencode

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
# Session cookies (not stored in the repo; supply your own)
# ---------------------------------------------------------------------------

# animesalt.cx — no Cloudflare clearance needed currently
SITE_COOKIES: dict[str, str] = {}

# ravok.buzz Zephyrix player session cookie
# (same infrastructure as play.zephyrix.org used by watchanimeworld.one)
# Set RAVOK_FIREPLAYER_COOKIE to your own browser's fireplayer_player value.
RAVOK_COOKIES: dict[str, str] = {
    "fireplayer_player": __import__("os").environ.get("RAVOK_FIREPLAYER_COOKIE", ""),
}

BASE_URL  = "https://animesalt.cx"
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
    # Note: do NOT set Accept-Encoding here — let requests handle it natively
    # so brotli/zstd responses are decoded automatically.
    "Referer": f"{BASE_URL}/",
}

# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------

@dataclass
class SearchResult:
    title: str
    slug: str
    url: str
    content_type: str   # "series" | "movie" | "unknown"
    thumbnail: Optional[str] = None


@dataclass
class SeasonInfo:
    number: int
    start_ep: int
    end_ep: int
    episode_count: int


@dataclass
class SeriesDetails:
    title: str
    slug: str
    url: str
    description: Optional[str]
    cover_image: Optional[str]
    post_id: str                 # WordPress internal post ID, needed for AJAX
    seasons: list[SeasonInfo]


@dataclass
class EpisodeItem:
    number: int
    title: str
    url: str
    thumbnail: Optional[str]


@dataclass
class PlayersInfo:
    """Raw player identifiers extracted from an episode page."""
    ravok_hash: Optional[str]        # hash for ravok.buzz/video/{hash}
    abyss_b64: Optional[str]         # base64-encoded JSON → AbyssPlayer lang URLs
    cybervynx_url: Optional[str]     # cybervynx.com embed URL


@dataclass
class RavokStreams:
    """Streams returned by the ravok.buzz Zephyrix API."""
    hls_source: str                  # tokenised M3U8 URL (expires ~1 h)
    secured_link: str                # same URL under a different JSON key
    thumbnail: Optional[str]
    raw_response: dict = field(default_factory=dict)


# ---------------------------------------------------------------------------
# Session setup
# ---------------------------------------------------------------------------

def _make_site_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(HEADERS)
    s.cookies.update(SITE_COOKIES)
    return s


def _make_ravok_session():
    """Return a curl_cffi session that impersonates Chrome for ravok.buzz."""
    if _CFFI_AVAILABLE:
        for profile in ("chrome152", "chrome150", "chrome146", "chrome136"):
            try:
                s = cffi_requests.Session(impersonate=profile)
                for k, v in HEADERS.items():
                    s.headers[k] = v
                for k, v in RAVOK_COOKIES.items():
                    s.cookies.set(k, v, domain="ravok.buzz")
                return s
            except Exception:
                continue
    # Fallback: plain requests (may fail Cloudflare check)
    s = requests.Session()
    s.headers.update(HEADERS)
    s.cookies.update(RAVOK_COOKIES)
    return s


_site_session: Optional[requests.Session] = None
_ravok_session = None


def _sess() -> requests.Session:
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

    Uses GET /?s={query} (HTML page).

    Parameters
    ----------
    query : str
        Search term, minimum 3 characters.

    Returns
    -------
    list[SearchResult]
    """
    s = _sess()
    resp = s.get(BASE_URL, params={"s": query}, timeout=15)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    results: list[SearchResult] = []

    for article in soup.select("article"):
        a = article.find("a", href=True)
        if not a:
            continue
        url: str = a["href"]
        if BASE_URL not in url:
            continue

        # Determine type from URL path
        if "/series/" in url:
            ctype = "series"
        elif "/movies/" in url or "/movie/" in url:
            ctype = "movie"
        else:
            continue

        slug = url.rstrip("/").rsplit("/", 1)[-1]
        h2 = article.find(["h2", "h3", "h1"])
        title = h2.get_text(strip=True) if h2 else slug.replace("-", " ").title()

        img = article.find("img")
        thumbnail: Optional[str] = None
        if img:
            thumbnail = img.get("src") or img.get("data-src")

        results.append(SearchResult(title=title, slug=slug, url=url,
                                    content_type=ctype, thumbnail=thumbnail))
    return results


# ---------------------------------------------------------------------------
# 2. Series details
# ---------------------------------------------------------------------------

def get_series(slug: str) -> SeriesDetails:
    """
    Fetch metadata for a series.

    GET /series/{slug}/   (falls back to /movies/{slug}/ on 404)

    Parameters
    ----------
    slug : str
        Series slug, e.g. "naruto-shippuden", "overgeared".
    """
    for path_prefix in (f"/series/{slug}/", f"/movies/{slug}/"):
        url = BASE_URL + path_prefix
        try:
            resp = _sess().get(url, timeout=15)
            resp.raise_for_status()
        except requests.HTTPError as exc:
            if exc.response is not None and exc.response.status_code == 404:
                continue
            raise
        break
    else:
        raise ValueError(f"Content not found for slug '{slug}'")

    soup = BeautifulSoup(resp.text, "html.parser")
    html = resp.text

    # Title
    h1 = soup.find("h1")
    title = h1.get_text(strip=True) if h1 else slug.replace("-", " ").title()

    # WordPress post ID from body class "postid-N"
    body_class_m = re.search(r'<body[^>]+class="([^"]+)"', html, re.I)
    body_class = body_class_m.group(1) if body_class_m else ""
    post_id_m = re.search(r"postid-(\d+)", body_class)
    post_id = post_id_m.group(1) if post_id_m else ""

    # Cover image from og:image meta
    og_img = soup.find("meta", property="og:image")
    cover_image = og_img.get("content") if og_img else None

    # Description
    desc_meta = soup.find("meta", attrs={"name": "description"})
    description = desc_meta.get("content", "").strip() if desc_meta else None

    # Seasons from [data-season] elements
    seasons: list[SeasonInfo] = []
    for a in soup.select("[data-season]"):
        num = int(a.get("data-season", 0) or 0)
        text = a.get_text(strip=True)
        range_m = re.search(r"(\d+)-(\d+)", text)
        count_m = re.search(r"\((\d+)\)", text)
        seasons.append(SeasonInfo(
            number=num,
            start_ep=int(range_m.group(1)) if range_m else 1,
            end_ep=int(range_m.group(2)) if range_m else 0,
            episode_count=int(count_m.group(1)) if count_m else 0,
        ))

    return SeriesDetails(
        title=title,
        slug=slug,
        url=url,
        description=description,
        cover_image=cover_image,
        post_id=post_id,
        seasons=seasons,
    )


# ---------------------------------------------------------------------------
# 3. Season episode list (WordPress AJAX)
# ---------------------------------------------------------------------------

def get_episodes(slug: str, season: int,
                 post_id: Optional[str] = None) -> list[EpisodeItem]:
    """
    Fetch the episode list for a season.

    GET /wp-admin/admin-ajax.php?action=action_select_season&season={n}&post={id}

    Parameters
    ----------
    slug : str
        Series slug.
    season : int
        Season number (1-based).
    post_id : str, optional
        WordPress post ID.  Auto-fetched from the series page if omitted.
    """
    if not post_id:
        post_id = get_series(slug).post_id
    if not post_id:
        raise ValueError(f"Could not determine post_id for '{slug}'")

    ajax_url = f"{BASE_URL}/wp-admin/admin-ajax.php"
    resp = _sess().get(
        ajax_url,
        params={"action": "action_select_season", "season": season, "post": post_id},
        headers={"X-Requested-With": "XMLHttpRequest"},
        timeout=15,
    )
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    episodes: list[EpisodeItem] = []

    for art in soup.select("article.episodes"):
        num_el = art.find(class_="num-epi")
        number = int(num_el.get_text(strip=True) or "0") if num_el else 0
        title_el = art.find(class_="entry-title")
        title = title_el.get_text(strip=True) if title_el else f"Episode {number}"
        link = art.find("a", class_="lnk-blk")
        ep_url = link.get("href", "") if link else ""
        img = art.find("img")
        thumbnail: Optional[str] = None
        if img:
            thumbnail = img.get("src") or img.get("data-src")

        episodes.append(EpisodeItem(number=number, title=title,
                                    url=ep_url, thumbnail=thumbnail))
    return episodes


# ---------------------------------------------------------------------------
# 4. Episode player info (parse 3 servers from episode page)
# ---------------------------------------------------------------------------

def get_episode_players(slug: str, season: int, episode: int) -> PlayersInfo:
    """
    Parse all player identifiers from an episode page.

    GET /episode/{slug}-{season}x{episode}/

    Three servers (as of 2026-11-29):
      options-0  →  MyStream  →  ravok.buzz/video/{hash}
      options-1  →  Abyss     →  plyr/player.php?data={base64}
      options-2  →  StreamHG  →  cybervynx.com/{id}

    Parameters
    ----------
    slug : str
        Series slug.
    season, episode : int
        Season and episode numbers.
    """
    url = f"{BASE_URL}/episode/{slug}-{season}x{episode}/"
    resp = _sess().get(url, timeout=15)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")

    ravok_hash: Optional[str] = None
    abyss_b64: Optional[str] = None
    cybervynx_url: Optional[str] = None

    # options-0  →  MyStream / ravok.buzz
    opts0 = soup.find(id="options-0")
    if opts0:
        iframe = opts0.find("iframe")
        if iframe:
            src = iframe.get("src") or iframe.get("data-src") or ""
            # Extract hash from https://ravok.buzz/video/{32-hex-hash}
            m = re.search(r"/video/([a-f0-9]{32})", src)
            if m:
                ravok_hash = m.group(1)

    # options-1  →  Abyss (base64 JSON)
    opts1 = soup.find(id="options-1")
    if opts1:
        iframe = opts1.find("iframe")
        if iframe:
            src = iframe.get("src") or iframe.get("data-src") or ""
            if "player.php" in src:
                qs = src.split("?", 1)[-1] if "?" in src else ""
                from urllib.parse import parse_qs
                params = parse_qs(qs)
                data_vals = params.get("data", [])
                if data_vals:
                    abyss_b64 = data_vals[0]

    # options-2  →  StreamHG / cybervynx.com
    opts2 = soup.find(id="options-2")
    if opts2:
        iframe = opts2.find("iframe")
        if iframe:
            src = iframe.get("src") or iframe.get("data-src") or ""
            if "cybervynx.com" in src or src.startswith("http"):
                cybervynx_url = src

    return PlayersInfo(
        ravok_hash=ravok_hash,
        abyss_b64=abyss_b64,
        cybervynx_url=cybervynx_url,
    )


# ---------------------------------------------------------------------------
# 5. ravok.buzz stream extraction (Zephyrix API)
# ---------------------------------------------------------------------------

def _ravok_post_cffi(video_hash: str, referer: str) -> Optional[dict]:
    """POST to ravok.buzz Zephyrix API using curl_cffi Chrome impersonation."""
    if not _CFFI_AVAILABLE:
        return None
    api_url = f"{RAVOK_BASE}/player/index.php?data={video_hash}&do=getVideo"
    body = urlencode({"hash": video_hash, "r": referer})
    headers = {
        "x-requested-with": "XMLHttpRequest",
        "origin": RAVOK_BASE,
        "referer": f"{RAVOK_BASE}/video/{video_hash}",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
    }
    for profile in ("chrome152", "chrome150", "chrome146", "chrome136"):
        try:
            s = cffi_requests.Session(impersonate=profile)
            for k, v in HEADERS.items():
                s.headers[k] = v
            for k, v in headers.items():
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
    Retrieve HLS stream URLs from the ravok.buzz Zephyrix API.

    POST https://ravok.buzz/player/index.php?data={hash}&do=getVideo
    Body: hash={hash}&r={referer_encoded}
    Cookie: fireplayer_player={...}

    The response JSON contains:
      - ``videoSource``  — tokenised M3U8 URL (~1 h validity)
      - ``securedLink``  — same URL (alternative key)
      - ``videoImage``   — thumbnail URL

    Strategy (tried in order):
      1. curl_cffi Chrome impersonation (fast)
      2. Playwright headless Chromium (genuine TLS; slower)

    Parameters
    ----------
    video_hash : str
        32-character hex hash from options-0 iframe src.
    referer : str
        Page that embeds the player (defaults to site root).

    Returns
    -------
    RavokStreams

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
            "Install Playwright:   pip install playwright && py -m playwright install chromium"
        )
    return RavokStreams(
        hls_source=data.get("videoSource", ""),
        secured_link=data.get("securedLink", ""),
        thumbnail=data.get("videoImage"),
        raw_response=data,
    )


# ---------------------------------------------------------------------------
# 6. AbyssPlayer extraction (Server 2)
# ---------------------------------------------------------------------------

def get_abyss_players(abyss_b64: str) -> dict[str, str]:
    """
    Decode the base64 JSON from the Abyss player.php iframe into language → URL.

    Parameters
    ----------
    abyss_b64 : str
        URL-encoded base64 string from the ``data`` query param.

    Returns
    -------
    dict  e.g. {"Hindi": "https://player.abyssplayer.com/JPRG69Zz-", ...}
    """
    from urllib.parse import unquote
    decoded = base64.b64decode(unquote(abyss_b64)).decode("utf-8")
    entries = json.loads(decoded)
    return {e["language"]: e["link"] for e in entries}


# ---------------------------------------------------------------------------
# 7. High-level convenience: all streams for one episode
# ---------------------------------------------------------------------------

def get_all_streams(slug: str, season: int, episode: int) -> dict:
    """
    One-call helper that returns every available stream source for an episode.

    Returns
    -------
    dict::

        {
          "episode_url": "https://animesalt.cx/episode/naruto-shippuden-1x1/",
          "server1_mystream": {
              "hls_m3u8":    "https://ravok.buzz/cdn/hls/.../master.m3u8?...",
              "thumbnail":   "https://...",
          },
          "server2_abyss": {
              "Hindi":    "https://player.abyssplayer.com/JPRG69Zz-",
              "Tamil":    "https://player.abyssplayer.com/X3AOVbPcY",
              "Malayalam":"https://player.abyssplayer.com/5XaKYNjvg",
              "English":  "https://player.abyssplayer.com/NY2CSNOpz",
              "Japanese": "https://player.abyssplayer.com/2DScwTBXo",
          },
          "server3_streamhg": "https://cybervynx.com/e/u5ggu0girmst",
        }
    """
    ep_url = f"{BASE_URL}/episode/{slug}-{season}x{episode}/"
    players = get_episode_players(slug, season, episode)

    result: dict = {
        "episode_url": ep_url,
        "server1_mystream": None,
        "server2_abyss": None,
        "server3_streamhg": players.cybervynx_url,
    }

    # Server 1 — ravok.buzz → HLS M3U8
    if players.ravok_hash:
        try:
            streams = get_ravok_streams(players.ravok_hash, referer=ep_url)
            result["server1_mystream"] = {
                "hls_m3u8": streams.hls_source or streams.secured_link,
                "thumbnail": streams.thumbnail,
            }
        except Exception as exc:
            result["server1_mystream"] = {"error": str(exc)}

    # Server 2 — Abyss → per-language player URLs
    if players.abyss_b64:
        try:
            result["server2_abyss"] = get_abyss_players(players.abyss_b64)
        except Exception as exc:
            result["server2_abyss"] = {"error": str(exc)}

    return result


# ---------------------------------------------------------------------------
# CLI / smoke test
# ---------------------------------------------------------------------------

def main() -> None:
    print("=" * 62)
    print("  animesalt.cx — Stream Extraction Client")
    print("=" * 62)

    # --- 1. Search ---
    print("\n▸ Searching for 'naruto' …")
    results = search("naruto")
    print(f"  Found {len(results)} result(s):")
    for r in results[:5]:
        print(f"  → [{r.content_type}] {r.title}  slug={r.slug}")

    if not results:
        print("  No results.  Site may have changed or block automated fetches.")
        sys.exit(1)

    # Use naruto-shippuden for the deep tests
    target_slug = "naruto-shippuden"
    target_in_results = any(r.slug == target_slug for r in results)
    if not target_in_results and results:
        target_slug = results[0].slug

    # --- 2. Series details ---
    print(f"\n▸ Getting series details for '{target_slug}' …")
    details = get_series(target_slug)
    print(f"  Title    : {details.title}")
    print(f"  post_id  : {details.post_id}")
    print(f"  Seasons  : {len(details.seasons)}")
    for s in details.seasons[:3]:
        print(f"    Season {s.number}: ep {s.start_ep}–{s.end_ep} ({s.episode_count} ep)")

    # --- 3. Season 1 episode list ---
    print(f"\n▸ Fetching Season 1 episodes …")
    episodes = get_episodes(target_slug, season=1, post_id=details.post_id)
    print(f"  Found {len(episodes)} episode(s)")
    for ep in episodes[:3]:
        print(f"  → E{ep.number:02d}  {ep.title}")
        print(f"     {ep.url}")

    if not episodes:
        print("  No episodes returned.")
        sys.exit(1)

    first_ep = episodes[0]

    # --- 4. Episode players ---
    print(f"\n▸ Parsing player identifiers for E{first_ep.number} …")
    players = get_episode_players(target_slug, 1, first_ep.number)
    print(f"  ravok_hash    : {players.ravok_hash}")
    print(f"  abyss_b64     : {'<present>' if players.abyss_b64 else None}")
    print(f"  cybervynx_url : {players.cybervynx_url}")

    # --- 5. ravok.buzz M3U8 extraction ---
    if players.ravok_hash:
        print(f"\n▸ Extracting HLS stream from ravok.buzz (Server 1 MyStream) …")
        ep_url = f"{BASE_URL}/episode/{target_slug}-1x{first_ep.number}/"
        try:
            streams = get_ravok_streams(players.ravok_hash, referer=ep_url)
            print(f"  HLS M3U8  : {streams.hls_source}")
            print(f"  Thumbnail : {streams.thumbnail}")
        except RuntimeError as exc:
            print(f"  ERROR: {exc}")
            print("  → Install curl_cffi or Playwright Chromium (see README)")
    else:
        print("\n  Server 1 (MyStream): no ravok hash found on this episode")

    # --- 6. Abyss language player URLs ---
    if players.abyss_b64:
        print(f"\n▸ Decoding Server 2 (Abyss) language players …")
        lang_urls = get_abyss_players(players.abyss_b64)
        for lang, url in lang_urls.items():
            print(f"  [{lang}] {url}")
    else:
        print("\n  Server 2 (Abyss): not present on this episode")

    # --- 7. Full convenience wrapper ---
    print(f"\n▸ Full get_all_streams() …")
    all_streams = get_all_streams(target_slug, 1, first_ep.number)
    print(f"  Episode URL: {all_streams['episode_url']}")
    if all_streams.get("server1_mystream"):
        m3u8 = all_streams["server1_mystream"]
        if isinstance(m3u8, dict) and "hls_m3u8" in m3u8:
            print(f"  Server 1 M3U8: {m3u8['hls_m3u8'][:90]}…")
        elif isinstance(m3u8, dict) and "error" in m3u8:
            print(f"  Server 1 error: {m3u8['error']}")
    if all_streams.get("server2_abyss"):
        for lang, url in all_streams["server2_abyss"].items():
            if isinstance(url, str):
                print(f"  Server 2 [{lang}]: {url}")
    if all_streams.get("server3_streamhg"):
        print(f"  Server 3 (StreamHG): {all_streams['server3_streamhg']}")

    print("\n✓ Done.")


if __name__ == "__main__":
    main()
