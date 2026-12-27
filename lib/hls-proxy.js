"use strict";

const crypto = require("crypto");
const zlib = require("zlib");
const { Readable } = require("stream");

const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SECRET = process.env.HLS_PROXY_SECRET || crypto.randomBytes(24).toString("hex");
const TOKEN_TTL_SEC = 6 * 60 * 60; // 6 hours
const UPSTREAM_TIMEOUT_MS = 12000;
const PLAYLIST_CACHE_TTL_MS = 90 * 1000; // 90 seconds
const PLAYLIST_CACHE_MAX = 250;
const MEM_PLAYLIST_TTL_MS = TOKEN_TTL_SEC * 1000;
const MEM_PLAYLIST_MAX = 2000;

const DATA_M3U8_PREFIX_RE = /^data:application\/vnd\.apple\.mpegurl;base64,/i;
const DATA_M3U8_INLINE_RE = /data:application\/vnd\.apple\.mpegurl;base64,([A-Za-z0-9+/=]+)/gi;
const RAVOK_AVOID_HOSTS = new Set(["as-cdn28.top"]);
const AS_CDN_HOST_RE = /^https?:\/\/(as-cdn\d+\.top)\//i;

// Hosts whose tokens are IP-bound to the resolving server, presigned-GET-only (R2), or whose TS segments carry fake image headers.
const PROXY_HOST_RE = /(?:^|\.)(?:r2\.cloudflarestorage\.com|arivumani\.live|playallu\.xyz|acek-cdn\.com|dramiyos-cdn\.com|streamvin\.com|zephyrix\.org|zephyrflick\.top|vcdnx\.com|vcdnlare\.com|callistanise\.com|morencius\.com|minochinos\.com|filelions\.[a-z]+|vidhide[a-z0-9.-]*|vidara\.so|vidmoly\.[a-z]+|uqload\.[a-z]+|mycdn\.me|vkuser\.net|okcdn\.ru|cdntamil\.online|bulbcc\.site|ultrashow\.club)$/i;
const IP_LOCKED_HLS_RE = /\/cdn\/hls\/[^?#]+\.m3u8\?[^#]*\bmd5=|\/hls2\/[^?#]+\.m3u8\?/i;

// Bounded LRU caches for materialized data: playlists and upstream HLS playlists
const memPlaylistCache = new Map();
const upstreamPlaylistCache = new Map();
const upstreamPlaylistInFlight = new Map();

function lruGet(map, key) {
  const hit = map.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return undefined;
  }
  map.delete(key);
  map.set(key, hit);
  return hit.value;
}

function lruSet(map, key, value, ttlMs, maxEntries) {
  if (map.has(key)) map.delete(key);
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function originOfUrl(u) {
  const m = String(u || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

function shouldProxyStream(providerId, url) {
  if (isDataPlaylist(url)) return false;
  if (providerId === "movierulz" || providerId === "moviesda") return true;
  if (IP_LOCKED_HLS_RE.test(url)) return true;
  try {
    const host = new URL(url).hostname;
    return PROXY_HOST_RE.test(host);
  } catch (_) {
    return false;
  }
}

function isDataPlaylist(url) {
  return typeof url === "string" && DATA_M3U8_PREFIX_RE.test(url.trim());
}

/**
 * Ensures at least one #EXT-X-MEDIA TYPE=AUDIO rendition has DEFAULT=YES.
 * Hosts like play.zephyrix.org emit DEFAULT=NO on all 5 audio tracks, which
 * causes some HLS players (FFmpeg/MPV/ExoPlayer) to probe every audio track
 * sequentially before starting playback. Prefers Tamil when available.
 */
function normalizeDefaultAudio(text) {
  const lines = String(text || "").split(/\r?\n/);
  const audioIdxs = [];
  let hasDefault = false;

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^#EXT-X-MEDIA:/i.test(t) && /TYPE=AUDIO\b/i.test(t)) {
      audioIdxs.push(i);
      if (/\bDEFAULT=YES\b/i.test(t)) hasDefault = true;
    }
  }
  if (!audioIdxs.length || hasDefault) return text;

  let pick = audioIdxs.find((i) => /LANGUAGE="tam"|NAME="Tamil"/i.test(lines[i]));
  if (pick === undefined) pick = audioIdxs.find((i) => /LANGUAGE="hin"|NAME="Hindi"/i.test(lines[i]));
  if (pick === undefined) pick = audioIdxs[0];

  if (/\bDEFAULT=NO\b/i.test(lines[pick])) {
    lines[pick] = lines[pick].replace(/\bDEFAULT=NO\b/i, "DEFAULT=YES");
  } else {
    lines[pick] = lines[pick].replace(/(TYPE=AUDIO)/i, "$1,DEFAULT=YES");
  }
  return lines.join("\n");
}

function storeMemoryPlaylist(text) {
  const id = crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
  lruSet(memPlaylistCache, id, text, MEM_PLAYLIST_TTL_MS, MEM_PLAYLIST_MAX);
  return id;
}

/**
 * Converts a data:application/vnd.apple.mpegurl;base64,... URI (including nested
 * audio/video data: sub-playlists produced by expandRavokStream) into standard
 * HTTPS /hls/mem/<hash>.m3u8 URLs that Nuvio/ExoPlayer/MPV can open directly.
 */
function registerDataPlaylist(baseUrl, dataUri) {
  const b64 = String(dataUri || "").replace(DATA_M3U8_PREFIX_RE, "");
  let decoded = Buffer.from(b64, "base64").toString("utf8");
  if (!/#EXTM3U/i.test(decoded)) return dataUri;

  // Materialize nested data: sub-playlists (audio renditions & video variants)
  decoded = decoded.replace(DATA_M3U8_INLINE_RE, (_, subB64) => {
    try {
      const subText = Buffer.from(subB64, "base64").toString("utf8");
      if (!/#EXTM3U/i.test(subText)) return _;
      const subId = storeMemoryPlaylist(subText);
      return `${baseUrl}/hls/mem/${subId}.m3u8`;
    } catch (_) {
      return _;
    }
  });

  decoded = normalizeDefaultAudio(decoded);
  const masterId = storeMemoryPlaylist(decoded);
  return `${baseUrl}/hls/mem/${masterId}.m3u8`;
}

function sendPlaylistResponse(req, res, text, cacheControl) {
  const headers = {
    "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
    "Cache-Control": cacheControl,
    "Vary": "Accept-Encoding",
  };
  if (req.method === "HEAD") {
    res.writeHead(200, headers);
    return res.end();
  }
  const acceptEnc = String(req.headers["accept-encoding"] || "");
  const rawBuf = Buffer.from(text, "utf8");
  if (/\bgzip\b/i.test(acceptEnc) && rawBuf.length > 512) {
    const gz = zlib.gzipSync(rawBuf, { level: 6 });
    headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = String(gz.length);
    res.writeHead(200, headers);
    return res.end(gz);
  }
  headers["Content-Length"] = String(rawBuf.length);
  res.writeHead(200, headers);
  return res.end(rawBuf);
}

function handleMemoryPlaylistRequest(req, res, id) {
  const cleanId = String(id || "").replace(/\.m3u8$/i, "");
  const text = lruGet(memPlaylistCache, cleanId);
  if (!text) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    return res.end("Playlist not found or expired");
  }
  return sendPlaylistResponse(req, res, text, "public, max-age=1800");
}

function signPayload(obj) {
  const d = Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  const s = crypto.createHmac("sha256", SECRET).update(d).digest("base64url").slice(0, 22);
  return { d, s };
}

function verifyPayload(d, s) {
  if (!d || !s) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(d).digest("base64url").slice(0, 22);
  const a = Buffer.from(String(s));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(d, "base64url").toString("utf8"));
    if (!obj || typeof obj.u !== "string" || !/^https?:\/\//i.test(obj.u)) return null;
    if (obj.e && Date.now() / 1000 > obj.e) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

function buildProxyUrl(baseUrl, kind, targetUrl, headers = {}) {
  const ref = headers.Referer || headers.referer || "";
  const orig = headers.Origin || headers.origin || "";
  const ua = headers["User-Agent"] || headers["user-agent"] || "";
  // Compact payload: omit default UA & reuse Referer origin to cut rewritten playlist size by ~50%
  const payload = {
    u: targetUrl,
    e: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC,
  };
  if (ref) payload.r = ref;
  if (orig) payload.o = (ref && orig === originOfUrl(ref)) ? 1 : orig;
  if (ua && ua !== DEFAULT_UA) payload.ua = ua;

  const { d, s } = signPayload(payload);
  const file = kind === "m3u8" ? "playlist.m3u8" : kind === "mp4" ? "video.mp4" : "seg.ts";
  return `${baseUrl}/hls/${file}?d=${encodeURIComponent(d)}&s=${encodeURIComponent(s)}`;
}

function upstreamHeaders(meta, rangeHeader) {
  const h = { "User-Agent": meta.ua || DEFAULT_UA, Accept: "*/*" };
  if (meta.r) h.Referer = meta.r;
  if (meta.o === 1 && meta.r) h.Origin = originOfUrl(meta.r);
  else if (typeof meta.o === "string" && meta.o) h.Origin = meta.o;
  if (rangeHeader) h.Range = rangeHeader;
  return h;
}

function resolveAbs(base, rel) {
  try {
    return new URL(rel, base).href;
  } catch (_) {
    return rel;
  }
}

function isPlaylistUri(uri) {
  return /\.m3u8(?:$|[?#])/i.test(uri);
}

/**
 * Rewrites blocked Ravok CDN segment hosts (as-cdn28.top) to working peer
 * as-cdn*.top hosts present in the same playlist.
 */
function rewriteAvoidedCdnHosts(lines, finalUrl) {
  const good = [];
  let hasBad = false;
  for (const raw of lines) {
    const t = raw.trim();
    if (!t || t.startsWith("#")) continue;
    const abs = resolveAbs(finalUrl, t);
    const m = abs.match(AS_CDN_HOST_RE);
    if (!m) continue;
    const h = m[1].toLowerCase();
    if (RAVOK_AVOID_HOSTS.has(h)) hasBad = true;
    else if (!good.includes(h)) good.push(h);
  }
  if (!hasBad || !good.length) return lines;
  let rr = 0;
  return lines.map((raw) => {
    const t = raw.trim();
    if (!t || t.startsWith("#")) return raw;
    const abs = resolveAbs(finalUrl, t);
    const m = abs.match(AS_CDN_HOST_RE);
    if (!m || !RAVOK_AVOID_HOSTS.has(m[1].toLowerCase())) return raw;
    return abs.replace(m[1], good[rr++ % good.length]);
  });
}

function rewritePlaylist(text, finalUrl, baseUrl, headers) {
  const normalized = normalizeDefaultAudio(text);
  const lines = rewriteAvoidedCdnHosts(String(normalized || "").split(/\r?\n/), finalUrl);
  const out = [];
  const prewarmTargets = [];
  let defaultAudioUrl = null;
  let firstAudioUrl = null;
  const variantUrls = [];
  let nextIsPlaylist = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      out.push(line);
      continue;
    }

    if (trimmed.startsWith("#")) {
      if (/^#EXT-X-STREAM-INF/i.test(trimmed)) {
        nextIsPlaylist = true;
        out.push(line);
        continue;
      }
      // Rewrite URI="..." inside #EXT-X-MEDIA (audio/subtitles), #EXT-X-KEY, #EXT-X-MAP, etc.
      if (/URI="[^"]+"/i.test(line)) {
        const isMediaTag = /^#EXT-X-MEDIA/i.test(trimmed);
        const isAudio = isMediaTag && /TYPE=AUDIO\b/i.test(trimmed);
        const isDefault = /\bDEFAULT=YES\b/i.test(trimmed);
        const rewritten = line.replace(/URI="([^"]+)"/gi, (_, rawUri) => {
          const abs = resolveAbs(finalUrl, rawUri);
          if (isAudio) {
            if (!firstAudioUrl) firstAudioUrl = abs;
            if (isDefault) defaultAudioUrl = abs;
          }
          const kind = isMediaTag || isPlaylistUri(abs) ? "m3u8" : "seg";
          return `URI="${buildProxyUrl(baseUrl, kind, abs, headers)}"`;
        });
        out.push(rewritten);
        continue;
      }
      out.push(line);
      continue;
    }

    const abs = resolveAbs(finalUrl, trimmed);
    const kind = nextIsPlaylist || isPlaylistUri(abs) ? "m3u8" : "seg";
    if (nextIsPlaylist) variantUrls.push(abs);
    nextIsPlaylist = false;
    out.push(buildProxyUrl(baseUrl, kind, abs, headers));
  }

  // Collect key sub-playlists (default audio + highest/first video variant) for background pre-warming
  if (defaultAudioUrl || firstAudioUrl) prewarmTargets.push(defaultAudioUrl || firstAudioUrl);
  if (variantUrls.length) {
    const top = variantUrls[variantUrls.length - 1];
    const first = variantUrls[0];
    if (top) prewarmTargets.push(top);
    if (first && first !== top) prewarmTargets.push(first);
  }

  return { text: out.join("\n"), prewarmTargets };
}

function isImageMagicStart(buf) {
  if (!buf || buf.length < 4) return false;
  return (
    (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) || // PNG
    (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) || // GIF
    (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) || // JPEG
    (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) || // RIFF/WebP
    (buf[0] === 0x42 && buf[1] === 0x4d) // BMP
  );
}

/**
 * Finds the start of the MPEG-TS stream inside a segment buffer.
 * Some hosts (e.g. Streamlare / vcdnx, VidHide hls4) prepend a fake PNG/JPEG/WebP header
 * before the first 0x47 sync byte. MPEG-TS packets are always 188 bytes apart, so checking
 * 0x47 at p and p+188 (and p+376 when available) reliably locates the real TS start.
 */
function findTsStart(buf) {
  if (!buf || buf.length < 4) return 0;
  if (buf[0] === 0x47 && (buf.length < 189 || buf[188] === 0x47)) return 0;
  if (!isImageMagicStart(buf)) return 0;

  const limit = Math.min(buf.length - 189, 4096);
  for (let p = 1; p <= limit; p++) {
    if (buf[p] !== 0x47) continue;
    if (buf[p + 188] !== 0x47) continue;
    if (buf.length >= p + 377 && buf[p + 376] !== 0x47) continue;
    return p;
  }
  return 0;
}

async function fetchWithTimeout(url, init, ms = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAndRewritePlaylist(meta, baseUrl, allowPrewarm = false) {
  const cacheKey = `${baseUrl}|${meta.u}`;
  const cached = lruGet(upstreamPlaylistCache, cacheKey);
  if (cached) return { ok: true, status: 200, text: cached };

  let job = upstreamPlaylistInFlight.get(cacheKey);
  if (!job) {
    job = (async () => {
      const hdrs = upstreamHeaders(meta);
      const up = await fetchWithTimeout(meta.u, { headers: hdrs });
      if (!up.ok) return { ok: false, status: up.status, text: "" };
      const rawText = await up.text();
      const finalUrl = up.url || meta.u;
      const proxyHdrs = {
        Referer: meta.r || "",
        Origin: meta.o === 1 && meta.r ? originOfUrl(meta.r) : (typeof meta.o === "string" ? meta.o : ""),
        "User-Agent": meta.ua || DEFAULT_UA,
      };
      let rewritten = rawText;
      let prewarmTargets = [];
      if (/#EXTM3U/i.test(rawText)) {
        const res = rewritePlaylist(rawText, finalUrl, baseUrl, proxyHdrs);
        rewritten = res.text;
        prewarmTargets = res.prewarmTargets;
      }
      lruSet(upstreamPlaylistCache, cacheKey, rewritten, PLAYLIST_CACHE_TTL_MS, PLAYLIST_CACHE_MAX);

      // Non-blocking pre-warm of default audio & top video sub-playlists while master is in transit to client
      if (allowPrewarm && prewarmTargets.length) {
        for (const target of prewarmTargets.slice(0, 3)) {
          const subMeta = { u: target, r: meta.r, o: meta.o, ua: meta.ua };
          fetchAndRewritePlaylist(subMeta, baseUrl, false).catch(() => {});
        }
      }
      return { ok: true, status: 200, text: rewritten };
    })().finally(() => {
      upstreamPlaylistInFlight.delete(cacheKey);
    });
    upstreamPlaylistInFlight.set(cacheKey, job);
  }
  return job;
}

async function handlePlaylistRequest(req, res, parsedUrl, baseUrl) {
  const meta = verifyPayload(parsedUrl.searchParams.get("d"), parsedUrl.searchParams.get("s"));
  if (!meta) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Invalid or expired proxy token");
  }

  try {
    const result = await fetchAndRewritePlaylist(meta, baseUrl, true);
    if (!result.ok) {
      res.writeHead(result.status, { "Content-Type": "text/plain" });
      return res.end(`Upstream HTTP ${result.status}`);
    }
    const isVod = /#EXT-X-ENDLIST/i.test(result.text) || /#EXT-X-STREAM-INF/i.test(result.text);
    return sendPlaylistResponse(req, res, result.text, isVod ? "public, max-age=120" : "no-store");
  } catch (err) {
    res.writeHead(502, { "Content-Type": "text/plain" });
    res.end(`Proxy error: ${err.message}`);
  }
}

async function handleSegmentRequest(req, res, parsedUrl) {
  const meta = verifyPayload(parsedUrl.searchParams.get("d"), parsedUrl.searchParams.get("s"));
  if (!meta) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Invalid or expired proxy token");
  }

  try {
    const isVideoFile = parsedUrl.pathname.endsWith("/video.mp4");

    if (req.method === "HEAD") {
      // S3/Cloudflare R2 presigned URLs only sign HTTP GET (HEAD returns 403 SignatureDoesNotMatch).
      // Fetch just the first 16 bytes via GET + Range to get exact Content-Length & container magic bytes.
      const hdrs = upstreamHeaders(meta, "bytes=0-15");
      const up = await fetchWithTimeout(meta.u, { method: "GET", headers: hdrs }, 15000);
      if (!up.ok && up.status !== 206) {
        res.writeHead(up.status, { "Content-Type": "text/plain" });
        return res.end();
      }
      const probe = Buffer.from(await up.arrayBuffer());
      const upCt = up.headers.get("content-type") || "";
      const isMkv = probe.length >= 4 &&
        probe[0] === 0x1a && probe[1] === 0x45 && probe[2] === 0xdf && probe[3] === 0xa3;
      const isMp4 = probe.length >= 8 &&
        probe[4] === 0x66 && probe[5] === 0x74 && probe[6] === 0x79 && probe[7] === 0x70;
      const ct = isMkv
        ? "video/x-matroska"
        : isMp4
          ? "video/mp4"
          : isVideoFile
            ? (upCt || "application/octet-stream")
            : "video/mp2t";

      const headHeaders = {
        "Content-Type": ct,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
      };
      const cr = up.headers.get("content-range") || "";
      const totalM = cr.match(/\/(\d+)$/);
      if (totalM) {
        headHeaders["Content-Length"] = totalM[1];
      } else if (up.status === 200 && up.headers.get("content-length")) {
        headHeaders["Content-Length"] = up.headers.get("content-length");
      }
      res.writeHead(200, headHeaders);
      return res.end();
    }

    const hdrs = upstreamHeaders(meta, req.headers.range);
    const up = await fetchWithTimeout(meta.u, { method: "GET", headers: hdrs }, 20000);
    if (!up.ok && up.status !== 206) {
      res.writeHead(up.status, { "Content-Type": "text/plain" });
      return res.end(`Upstream HTTP ${up.status}`);
    }

    if (!up.body) {
      res.writeHead(up.status, {
        "Content-Type": isVideoFile ? "application/octet-stream" : "video/mp2t",
        "Cache-Control": "public, max-age=3600",
      });
      return res.end();
    }

    const nodeStream = Readable.fromWeb(up.body);
    let headBuf = Buffer.alloc(0);
    let headerSent = false;

    const flushHead = (final) => {
      if (headerSent) return;
      headerSent = true;
      const offset = isVideoFile ? 0 : findTsStart(headBuf);
      const outHead = offset > 0 ? headBuf.subarray(offset) : headBuf;
      const upCt = up.headers.get("content-type") || "";
      const isMkv = outHead.length >= 4 &&
        outHead[0] === 0x1a && outHead[1] === 0x45 && outHead[2] === 0xdf && outHead[3] === 0xa3;
      const isMp4 = outHead.length >= 8 &&
        outHead[4] === 0x66 && outHead[5] === 0x74 && outHead[6] === 0x79 && outHead[7] === 0x70;
      const isTs = !isVideoFile && outHead.length > 0 && outHead[0] === 0x47;
      let ct;
      if (isMkv) {
        ct = "video/x-matroska";
      } else if (isMp4) {
        ct = "video/mp4";
      } else if (isTs || offset > 0 || (!isVideoFile && (/^image\//i.test(upCt) || /mpegurl|text\/html|javascript|css|font/i.test(upCt) || !upCt))) {
        ct = "video/mp2t";
      } else {
        ct = upCt || (isVideoFile ? "application/octet-stream" : "video/mp2t");
      }
      const outHeaders = {
        "Content-Type": ct,
        "Cache-Control": "public, max-age=3600",
      };
      if (offset === 0) {
        const cr = up.headers.get("content-range");
        const ar = up.headers.get("accept-ranges");
        const cl = up.headers.get("content-length");
        if (cr) outHeaders["Content-Range"] = cr;
        if (ar) outHeaders["Accept-Ranges"] = ar;
        else if (isVideoFile) outHeaders["Accept-Ranges"] = "bytes";
        if (cl) outHeaders["Content-Length"] = cl;
      }
      res.writeHead(up.status === 206 && offset === 0 ? 206 : 200, outHeaders);
      if (outHead.length) res.write(outHead);
      if (final) res.end();
    };

    nodeStream.on("data", (chunk) => {
      if (headerSent) {
        if (!res.write(chunk)) nodeStream.pause();
        return;
      }
      headBuf = Buffer.concat([headBuf, Buffer.from(chunk)]);
      // Flush immediately once we have >= 8 bytes unless the chunk begins with a fake image header
      const needMore = !isVideoFile && headBuf.length >= 4 && isImageMagicStart(headBuf);
      if ((!needMore && headBuf.length >= 8) || headBuf.length >= 1024) {
        flushHead(false);
      }
    });

    res.on("drain", () => nodeStream.resume());
    req.on("close", () => nodeStream.destroy());

    nodeStream.on("end", () => {
      if (!headerSent) flushHead(true);
      else res.end();
    });

    nodeStream.on("error", () => {
      if (!headerSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
      }
      res.end();
    });
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end(`Proxy error: ${err.message}`);
  }
}

module.exports = {
  shouldProxyStream,
  isDataPlaylist,
  registerDataPlaylist,
  buildProxyUrl,
  handlePlaylistRequest,
  handleMemoryPlaylistRequest,
  handleSegmentRequest,
  findTsStart,
};
