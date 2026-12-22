"use strict";

/**
 * Private Telegram Channel Indexer & HTTP Range Streamer for stremio-server.js.
 *
 * Uses GramJS (pure JS MTProto) so it can stream video files up to 2 GB (4 GB Premium)
 * from private Telegram channels with HTTP 206 Partial Content seeking.
 *
 * Environment variables (enabled only when TG_API_ID, TG_API_HASH, TG_CHANNEL_ID are set):
 *   TG_API_ID      Numeric Telegram API ID from https://my.telegram.org
 *   TG_API_HASH    Telegram API Hash from https://my.telegram.org
 *   TG_CHANNEL_ID  Private channel ID(s), comma-separated (e.g. "-1001234567890")
 *   TG_BOT_TOKEN   Bot token (add bot as Admin in channel; scans IDs in batches of 200)
 *   TG_SESSION     Optional GramJS StringSession (alternative to bot; scans full history)
 *   TG_SECRET      Secret path token for private addon URL & HMAC stream signing
 *   TG_SCAN_LIMIT  Max messages to scan per channel on startup (default: 5000)
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const VIDEO_EXT_RE = /\.(mkv|mp4|m4v|webm|avi|mov|ts)$/i;
const MIME_BY_EXT = {
  ".mkv": "video/x-matroska",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".avi": "video/x-msvideo",
  ".mov": "video/quicktime",
  ".ts": "video/mp2t",
};

// ── Filename & Caption Parser ────────────────────────────────────────────────

const LANG_PATTERNS = [
  [/\b(tamil|tam)\b/i, "Tamil"],
  [/\b(telugu|tel)\b/i, "Telugu"],
  [/\b(hindi|hin)\b/i, "Hindi"],
  [/\b(malayalam|mal)\b/i, "Malayalam"],
  [/\b(kannada|kan)\b/i, "Kannada"],
  [/\b(english|eng)\b/i, "English"],
  [/\b(japanese|jap|jpn)\b/i, "Japanese"],
  [/\b(korean|kor)\b/i, "Korean"],
  [/\b(bengali|ben)\b/i, "Bengali"],
];

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

function stripAccents(str) {
  try {
    return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (_) {
    return String(str || "");
  }
}

function cleanTitle(str) {
  return stripAccents(str)
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleSimilarity(a, b) {
  const ca = cleanTitle(a);
  const cb = cleanTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) {
    const shorter = Math.min(ca.length, cb.length);
    const longer = Math.max(ca.length, cb.length);
    if (shorter / longer >= 0.55) return 0.85;
  }
  const wa = new Set(ca.split(" ").filter((w) => w.length > 1));
  const wb = new Set(cb.split(" ").filter((w) => w.length > 1));
  if (!wa.size || !wb.size) return 0;
  let hits = 0;
  for (const w of wa) if (wb.has(w)) hits++;
  return (hits * 2) / (wa.size + wb.size);
}

function extractSeasonEpisode(text) {
  // S01E02, S01 E02, S1.E2, S01_E02
  let m = text.match(/\bS0*(\d{1,2})\s*[-._ ]?\s*E(?:P)?0*(\d{1,4})\b/i);
  if (m) return { season: +m[1], episode: +m[2], index: m.index };

  // Season 1 Episode 2 / Season 01 Ep 02
  m = text.match(/\bSeason\s*0*(\d{1,2})\s*[-._ ]*\s*(?:Episode|Ep)\s*0*(\d{1,4})\b/i);
  if (m) return { season: +m[1], episode: +m[2], index: m.index };

  // 1x02
  m = text.match(/\b0*(\d{1,2})x0*(\d{1,4})\b/i);
  if (m) return { season: +m[1], episode: +m[2], index: m.index };

  // Anime / single-season: Ep 01, Episode 12, E05
  m = text.match(/\b(?:Episode|Ep\.?|E)\s*0*(\d{1,4})\b/i);
  if (m) return { season: null, episode: +m[1], index: m.index };

  // Anime fansub style: "Naruto Shippuden - 01 [1080p]"
  m = text.match(/\s-\s0*(\d{1,4})(?:\s|\[|\(|$)/);
  if (m && +m[1] < 1900) return { season: null, episode: +m[1], index: m.index };

  return { season: null, episode: null, index: -1 };
}

function parseMediaMeta(fileName, caption) {
  const rawName = String(fileName || "").trim();
  const rawCaption = String(caption || "").trim();
  const combined = `${rawName}\n${rawCaption}`;

  // Pick best primary text to extract the title from:
  // If filename looks generic (e.g. "video_1234.mp4" or empty), prefer first line of caption.
  const firstCaptionLine = rawCaption.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
  const genericFile = !rawName || /^(?:video|file|movie|ep|document|telegram|img|vid)[_\-\s\d]*\.[a-z0-9]+$/i.test(rawName);
  const primary = genericFile && firstCaptionLine ? firstCaptionLine : (rawName || firstCaptionLine);

  // Resolution
  const qM = combined.match(/\b(2160p|4K|1440p|1080p|720p|480p|360p|240p)\b/i);
  const quality = qM ? (qM[1].toUpperCase() === "4K" ? "2160p" : qM[1].toLowerCase()) : "Auto";

  // Codec / HDR tags
  const codecParts = [];
  if (/\b(hevc|x265|h\.?265)\b/i.test(combined)) codecParts.push("HEVC");
  else if (/\b(av1)\b/i.test(combined)) codecParts.push("AV1");
  else if (/\b(x264|h\.?264|avc)\b/i.test(combined)) codecParts.push("H.264");
  if (/\b10\s?-?bit\b/i.test(combined)) codecParts.push("10bit");
  if (/\b(hdr10|hdr|dv|dolby\s*vision)\b/i.test(combined)) codecParts.push("HDR");

  // Languages
  const langs = [];
  for (const [re, label] of LANG_PATTERNS) {
    if (re.test(combined) && langs.indexOf(label) < 0) langs.push(label);
  }
  if (!langs.length) {
    if (/\bmulti[\s.-]?audio\b/i.test(combined)) langs.push("Multi Audio");
    else if (/\bdual[\s.-]?audio\b/i.test(combined)) langs.push("Dual Audio");
  }

  // Season / Episode (check primary first, then combined)
  let se = extractSeasonEpisode(primary);
  if (se.episode == null && rawCaption) {
    const seCap = extractSeasonEpisode(rawCaption);
    if (seCap.episode != null) se = { season: seCap.season, episode: seCap.episode, index: -1 };
  }

  // Year
  const yearM = combined.match(/(?:^|[\s.(\[_-])((?:19|20)\d{2})(?:$|[\s.)\]_-])/);
  const year = yearM ? +yearM[1] : null;

  // Clean title from primary
  let title = primary
    .replace(VIDEO_EXT_RE, "")
    .replace(/@[a-z0-9_]+/gi, " ")                  // @ChannelHandles
    .replace(/^(\[[^\]]*\]|\([^)]*\)|【[^】]*】)\s*/g, "") // leading [Group] tags
    .replace(/[_]+/g, " ")
    .replace(/\.(?=[a-z0-9])/gi, " ");

  // Cut at S01E01 / Episode / Year / Quality / Release tag
  const seInTitle = extractSeasonEpisode(title);
  if (seInTitle.index > 1) title = title.slice(0, seInTitle.index);

  const cutRe = /\b((?:19|20)\d{2}|2160p|4k|1440p|1080p|720p|480p|360p|bluray|bdrip|web-?dl|webrip|hdrip|dvdrip|predvd|camrip|hevc|x265|x264|h\.?264|h\.?265|10bit|multi|dual|uncut|remastered|tamil|telugu|hindi|malayalam|kannada|english|japanese|esub|ddp?5\.?1|dd2\.?0|aac)\b/i;
  const cutM = title.match(cutRe);
  if (cutM && cutM.index > 1) title = title.slice(0, cutM.index);

  title = title
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\(\[\-–—:|]+$/g, "")
    .trim();

  return {
    title,
    clean: cleanTitle(title),
    year,
    season: se.season,
    episode: se.episode,
    isSeries: se.episode != null,
    quality,
    codec: codecParts.join(" "),
    languages: langs,
  };
}

// ── Telegram Channel Manager ─────────────────────────────────────────────────

function createTelegramChannel(config = {}) {
  const apiId = Number(config.apiId || process.env.TG_API_ID || 0);
  const apiHash = String(config.apiHash || process.env.TG_API_HASH || "").trim();
  const botToken = String(config.botToken || process.env.TG_BOT_TOKEN || "").trim();
  const sessionStr = String(config.session || process.env.TG_SESSION || "").trim();
  const channelIds = String(config.channelIds || process.env.TG_CHANNEL_ID || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const secret = String(config.secret || process.env.TG_SECRET || "").trim();
  const scanLimit = Number(config.scanLimit || process.env.TG_SCAN_LIMIT || 5000);
  const indexPath = config.indexPath || process.env.TG_INDEX_PATH || "/tmp/tg-index.json";

  const enabled = Boolean(apiId && apiHash && channelIds.length && (botToken || sessionStr));
  const hmacKey = secret || apiHash || "tg-stream-key";

  let client = null;
  let connected = false;
  let indexing = false;
  let lastIndexError = null;
  let lastIndexedAt = null;
  const entries = new Map(); // `${chatId}:${msgId}` -> indexed item
  const messageCache = new Map(); // `${chatId}:${msgId}` -> { msg, expiresAt }
  const entityCache = new Map();

  function signStream(chatId, msgId) {
    return crypto
      .createHmac("sha256", hmacKey)
      .update(`${chatId}:${msgId}`)
      .digest("hex")
      .slice(0, 24);
  }

  function verifySignature(chatId, msgId, sig) {
    if (!sig || typeof sig !== "string") return false;
    const expected = signStream(chatId, msgId);
    if (sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  }

  function loadDiskCache() {
    try {
      if (!fs.existsSync(indexPath)) return;
      const raw = JSON.parse(fs.readFileSync(indexPath, "utf8"));
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && item.chatId && item.msgId) {
            entries.set(`${item.chatId}:${item.msgId}`, item);
          }
        }
      }
    } catch (_) {}
  }

  function saveDiskCache() {
    try {
      fs.writeFileSync(indexPath, JSON.stringify([...entries.values()]), "utf8");
    } catch (_) {}
  }

  function indexMessage(chatId, msg) {
    if (!msg || !msg.media || !msg.media.document) return false;
    const doc = msg.media.document;
    const mime = String(doc.mimeType || "");
    const attrs = doc.attributes || [];
    const fileAttr = attrs.find((a) => a.className === "DocumentAttributeFilename");
    const fileName = (fileAttr && fileAttr.fileName) || "";
    const isVideo = mime.startsWith("video/") || VIDEO_EXT_RE.test(fileName);
    if (!isVideo) return false;

    const caption = String(msg.message || "");
    const meta = parseMediaMeta(fileName, caption);
    if (!meta.clean) return false;

    const size = Number(doc.size || 0);
    const key = `${chatId}:${msg.id}`;
    entries.set(key, {
      chatId: String(chatId),
      msgId: Number(msg.id),
      fileName: fileName || `${meta.title || "video"}.mkv`,
      mimeType: mime || MIME_BY_EXT[path.extname(fileName).toLowerCase()] || "video/x-matroska",
      size,
      sizeStr: formatBytes(size),
      ...meta,
    });
    return true;
  }

  async function resolveEntity(chatId) {
    const key = String(chatId);
    if (entityCache.has(key)) return entityCache.get(key);
    const peer = /^-?\d+$/.test(key) ? BigInt(key) : key;
    const entity = await client.getInputEntity(peer);
    entityCache.set(key, entity);
    return entity;
  }

  async function scanChannel(chatId) {
    const entity = await resolveEntity(chatId);
    let added = 0;

    if (sessionStr) {
      // User StringSession: iterate newest -> oldest directly
      for await (const msg of client.iterMessages(entity, { limit: scanLimit })) {
        if (indexMessage(chatId, msg)) added++;
      }
    } else {
      // Bot token: Telegram blocks GetHistory for bots, so batch-fetch IDs via getMessages.
      const batchSize = 200;
      const maxId = Number(process.env.TG_MAX_MSG_ID || scanLimit);
      let emptyStreak = 0;
      for (let start = 1; start <= maxId; start += batchSize) {
        const ids = [];
        for (let id = start; id < start + batchSize && id <= maxId; id++) ids.push(id);
        const msgs = await client.getMessages(entity, { ids });
        let foundAny = false;
        for (const msg of msgs || []) {
          if (msg && msg.id) {
            foundAny = true;
            if (indexMessage(chatId, msg)) added++;
          }
        }
        if (foundAny) emptyStreak = 0;
        else emptyStreak++;
        // Stop early after 1,000 consecutive missing IDs past the channel's end
        if (!process.env.TG_MAX_MSG_ID && emptyStreak >= 5 && start > 400) break;
      }
    }
    return added;
  }

  async function reindex() {
    if (!enabled || !connected || indexing) return { ok: false, reason: "not ready" };
    indexing = true;
    lastIndexError = null;
    try {
      let total = 0;
      for (const cid of channelIds) {
        try {
          total += await scanChannel(cid);
        } catch (err) {
          console.error(`[tg] Failed scanning channel ${cid}:`, err.message);
          lastIndexError = err.message;
        }
      }
      lastIndexedAt = new Date().toISOString();
      saveDiskCache();
      console.log(`[tg] Indexed ${entries.size} video file(s) across ${channelIds.length} channel(s)`);
      return { ok: true, indexed: entries.size, scanned: total };
    } finally {
      indexing = false;
    }
  }

  async function init() {
    if (!enabled) return false;
    loadDiskCache();

    const { TelegramClient } = require("telegram");
    const { StringSession } = require("telegram/sessions");
    const { NewMessage } = require("telegram/events");

    client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
      connectionRetries: 5,
    });
    client.setLogLevel("error");

    if (sessionStr) {
      await client.connect();
    } else {
      await client.start({ botAuthToken: botToken });
    }
    connected = true;
    console.log(`[tg] Connected via ${sessionStr ? "StringSession" : "BotToken"}`);

    // Listen for newly posted videos in the configured private channels
    const allowedSet = new Set(channelIds.map((c) => c.replace(/^-100/, "")));
    client.addEventHandler((event) => {
      const msg = event.message;
      if (!msg || !msg.peerId) return;
      const rawCid = msg.peerId.channelId ? String(msg.peerId.channelId) : "";
      if (!rawCid || !allowedSet.has(rawCid)) return;
      const fullCid = `-100${rawCid}`;
      if (indexMessage(fullCid, msg)) {
        saveDiskCache();
        console.log(`[tg] Auto-indexed new post ${fullCid}:${msg.id}`);
      }
    }, new NewMessage({}));

    // Kick off initial scan in the background so the HTTP server starts immediately
    reindex().catch((err) => console.error("[tg] Initial index error:", err.message));
    return true;
  }

  function findStreams({ titles, year, mediaType, season, episode, baseUrl }) {
    if (!enabled || !entries.size) return [];
    const isTv = mediaType === "tv";
    const wantTitles = (titles || []).filter(Boolean);
    if (!wantTitles.length) return [];

    const QUALITY_RANK = { "2160p": 7, "1440p": 6, "1080p": 5, "720p": 4, "480p": 3, "360p": 2, "240p": 1, Auto: 0 };
    const matches = [];

    for (const item of entries.values()) {
      if (isTv) {
        if (!item.isSeries) continue;
        if (item.episode !== Number(episode)) continue;
        if (item.season != null && item.season !== Number(season)) continue;
      } else {
        if (item.isSeries) continue;
      }

      let bestSim = 0;
      for (const t of wantTitles) {
        const sim = titleSimilarity(t, item.title);
        if (sim > bestSim) bestSim = sim;
      }
      if (bestSim < 0.72) continue;

      if (!isTv && year && item.year && Math.abs(year - item.year) > 1) continue;

      const sig = signStream(item.chatId, item.msgId);
      const safeFile = encodeURIComponent(item.fileName);
      const url = `${baseUrl}/tg/stream/${encodeURIComponent(item.chatId)}/${item.msgId}/${safeFile}?sig=${sig}`;
      const ext = path.extname(item.fileName).replace(".", "").toUpperCase() || "MKV";
      const qLabel = item.quality === "2160p" ? "4K" : item.quality;
      const audioStr = item.languages.join(", ");

      const desc = [
        `🎬 ${item.fileName}`,
        `🎞️ ${qLabel} • ${ext}${item.codec ? ` • ${item.codec}` : ""}`,
        item.sizeStr ? `📦 ${item.sizeStr}` : "",
        "⚡ Source: Telegram Private Channel",
        audioStr ? `🎧 Audio: ${audioStr}` : "",
      ].filter(Boolean).join("\n");

      matches.push({
        score: (QUALITY_RANK[item.quality] || 0) * 10 + bestSim,
        stream: {
          name: `📡 Telegram\n${qLabel}`,
          description: desc,
          url,
          behaviorHints: {
            notWebReady: ext !== "MP4",
            videoSize: item.size || undefined,
            filename: item.fileName,
          },
        },
      });
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.map((m) => m.stream);
  }

  async function getCachedMessage(chatId, msgId) {
    const key = `${chatId}:${msgId}`;
    const hit = messageCache.get(key);
    if (hit && Date.now() < hit.expiresAt) return hit.msg;

    const entity = await resolveEntity(chatId);
    const msgs = await client.getMessages(entity, { ids: [Number(msgId)] });
    const msg = msgs && msgs[0];
    if (!msg || !msg.media || !msg.media.document) return null;

    messageCache.set(key, { msg, expiresAt: Date.now() + 10 * 60 * 1000 });
    return msg;
  }

  async function handleStreamRequest(req, res, chatId, msgId, sig) {
    if (!enabled || !connected) {
      res.writeHead(503, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Telegram channel not ready" }));
    }
    if (!verifySignature(chatId, msgId, sig)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Invalid stream signature" }));
    }

    let msg;
    try {
      msg = await getCachedMessage(chatId, msgId);
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: err.message }));
    }
    if (!msg) {
      res.writeHead(404, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "File not found" }));
    }

    const doc = msg.media.document;
    const totalSize = Number(doc.size || 0);
    const attrs = doc.attributes || [];
    const fileAttr = attrs.find((a) => a.className === "DocumentAttributeFilename");
    const fileName = (fileAttr && fileAttr.fileName) || `video_${msgId}.mkv`;
    const contentType = doc.mimeType || MIME_BY_EXT[path.extname(fileName).toLowerCase()] || "video/x-matroska";

    let start = 0;
    let end = totalSize - 1;
    let status = 200;

    const rangeHeader = req.headers.range;
    if (rangeHeader && totalSize > 0) {
      const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        start = m[1] ? parseInt(m[1], 10) : 0;
        end = m[2] ? parseInt(m[2], 10) : totalSize - 1;
        if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
          res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
          return res.end();
        }
        end = Math.min(end, totalSize - 1);
        status = 206;
      }
    }

    const chunkLen = Math.max(0, end - start + 1);
    const headers = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Content-Length": String(chunkLen),
      "Content-Disposition": `inline; filename="${fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=3600",
    };
    if (status === 206) {
      headers["Content-Range"] = `bytes ${start}-${end}/${totalSize}`;
    }

    res.writeHead(status, headers);
    if (req.method === "HEAD" || chunkLen === 0) return res.end();

    let closed = false;
    req.on("close", () => { closed = true; });

    try {
      const bigInt = require("big-integer");
      const CHUNK = 512 * 1024;
      // Align offset to 4 KB boundary required by Telegram MTProto upload.getFile
      const alignedStart = Math.floor(start / 4096) * 4096;
      let skipBytes = start - alignedStart;
      let remaining = chunkLen;

      const iter = client.iterDownload({
        file: msg.media,
        offset: bigInt(alignedStart),
        requestSize: CHUNK,
      });

      for await (const buf of iter) {
        if (closed || remaining <= 0) break;
        let slice = buf;
        if (skipBytes > 0) {
          if (skipBytes >= slice.length) {
            skipBytes -= slice.length;
            continue;
          }
          slice = slice.subarray(skipBytes);
          skipBytes = 0;
        }
        if (slice.length > remaining) {
          slice = slice.subarray(0, remaining);
        }
        remaining -= slice.length;
        if (!res.write(slice)) {
          await new Promise((resolve) => res.once("drain", resolve));
        }
      }
    } catch (err) {
      if (!closed) console.error(`[tg] Stream error ${chatId}:${msgId}:`, err.message);
    } finally {
      if (!res.writableEnded) res.end();
    }
  }

  return {
    enabled,
    secret,
    init,
    reindex,
    findStreams,
    handleStreamRequest,
    status() {
      return {
        enabled,
        connected,
        indexing,
        channels: channelIds.length,
        indexedFiles: entries.size,
        lastIndexedAt,
        lastError: lastIndexError,
        privateUrlProtected: Boolean(secret),
      };
    },
  };
}

module.exports = { createTelegramChannel, parseMediaMeta };
