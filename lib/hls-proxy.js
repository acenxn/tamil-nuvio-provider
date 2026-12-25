"use strict";

const crypto = require("crypto");
const { Readable } = require("stream");

const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SECRET = process.env.HLS_PROXY_SECRET || crypto.randomBytes(24).toString("hex");
const TOKEN_TTL_SEC = 6 * 60 * 60; // 6 hours
const UPSTREAM_TIMEOUT_MS = 12000;

// Hosts whose tokens are IP-bound to the resolving server, presigned-GET-only (R2), or whose TS segments carry fake image headers.
const PROXY_HOST_RE = /(?:^|\.)(?:r2\.cloudflarestorage\.com|streamvin\.com|zephyrix\.org|zephyrflick\.top|vcdnx\.com|vcdnlare\.com|callistanise\.com|morencius\.com|minochinos\.com|filelions\.[a-z]+|vidhide[a-z0-9.-]*|vidara\.so|vidmoly\.[a-z]+|uqload\.[a-z]+|mycdn\.me|vkuser\.net|okcdn\.ru)$/i;
const IP_LOCKED_HLS_RE = /\/cdn\/hls\/[^?#]+\.m3u8\?[^#]*\bmd5=/i;

function shouldProxyStream(providerId, url) {
  if (providerId === "movierulz" || providerId === "moviesda") return true;
  if (IP_LOCKED_HLS_RE.test(url)) return true;
  try {
    const host = new URL(url).hostname;
    return PROXY_HOST_RE.test(host);
  } catch (_) {
    return false;
  }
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
  const payload = {
    u: targetUrl,
    r: headers.Referer || headers.referer || "",
    o: headers.Origin || headers.origin || "",
    ua: headers["User-Agent"] || headers["user-agent"] || "",
    e: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC,
  };
  const { d, s } = signPayload(payload);
  const file = kind === "m3u8" ? "playlist.m3u8" : kind === "mp4" ? "video.mp4" : "seg.ts";
  return `${baseUrl}/hls/${file}?d=${encodeURIComponent(d)}&s=${encodeURIComponent(s)}`;
}

function upstreamHeaders(meta, rangeHeader) {
  const h = { "User-Agent": meta.ua || DEFAULT_UA, Accept: "*/*" };
  if (meta.r) h.Referer = meta.r;
  if (meta.o) h.Origin = meta.o;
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

function rewritePlaylist(text, finalUrl, baseUrl, headers) {
  const lines = String(text || "").split(/\r?\n/);
  const out = [];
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
        const rewritten = line.replace(/URI="([^"]+)"/gi, (_, rawUri) => {
          const abs = resolveAbs(finalUrl, rawUri);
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
    nextIsPlaylist = false;
    out.push(buildProxyUrl(baseUrl, kind, abs, headers));
  }

  return out.join("\n");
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

  // Only strip if the buffer starts with a known fake image/decoy header (PNG, GIF, JPEG, WebP/RIFF, BMP)
  const isImageMagic =
    (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) || // PNG
    (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) || // GIF
    (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) || // JPEG
    (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) || // RIFF/WebP
    (buf[0] === 0x42 && buf[1] === 0x4d); // BMP
  if (!isImageMagic) return 0;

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

async function handlePlaylistRequest(req, res, parsedUrl, baseUrl) {
  const meta = verifyPayload(parsedUrl.searchParams.get("d"), parsedUrl.searchParams.get("s"));
  if (!meta) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Invalid or expired proxy token");
  }

  try {
    const hdrs = upstreamHeaders(meta);
    const up = await fetchWithTimeout(meta.u, { headers: hdrs });
    if (!up.ok) {
      res.writeHead(up.status, { "Content-Type": "text/plain" });
      return res.end(`Upstream HTTP ${up.status}`);
    }
    const text = await up.text();
    const finalUrl = up.url || meta.u;
    const rewritten = /#EXTM3U/i.test(text)
      ? rewritePlaylist(text, finalUrl, baseUrl, {
          Referer: meta.r,
          Origin: meta.o,
          "User-Agent": meta.ua || DEFAULT_UA,
        })
      : text;

    res.writeHead(200, {
      "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : rewritten);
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
      } else if (isTs || offset > 0 || (!isVideoFile && (/^image\//i.test(upCt) || /mpegurl|text\/html/i.test(upCt) || !upCt))) {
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
      if (headBuf.length >= 1024) {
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
  buildProxyUrl,
  handlePlaylistRequest,
  handleSegmentRequest,
  findTsStart,
};
