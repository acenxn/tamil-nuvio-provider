"use strict";

/**
 * Normalizes stream cards from all providers into a single CNCVerse-style
 * layout without fake CACHED badges (never emits "⚡").
 */

const LANG_MAP = {
  ta: "Tamil",
  tam: "Tamil",
  tamil: "Tamil",
  hi: "Hindi",
  hin: "Hindi",
  hindi: "Hindi",
  te: "Telugu",
  tel: "Telugu",
  telugu: "Telugu",
  ml: "Malayalam",
  mal: "Malayalam",
  malayalam: "Malayalam",
  kn: "Kannada",
  kan: "Kannada",
  kannada: "Kannada",
  en: "English",
  eng: "English",
  english: "English",
  ja: "Japanese",
  jp: "Japanese",
  jpn: "Japanese",
  jap: "Japanese",
  japanese: "Japanese",
  ko: "Korean",
  kor: "Korean",
  korean: "Korean",
  bn: "Bengali",
  ben: "Bengali",
  bengali: "Bengali",
  mr: "Marathi",
  mar: "Marathi",
  marathi: "Marathi",
  pa: "Punjabi",
  pun: "Punjabi",
  punjabi: "Punjabi",
  zh: "Chinese",
  chi: "Chinese",
  chinese: "Chinese",
  es: "Spanish",
  spa: "Spanish",
  spanish: "Spanish",
  fr: "French",
  fre: "French",
  french: "French",
};

const PURE_LANG_NAMES = new Set(Object.values(LANG_MAP).map((v) => v.toLowerCase()));
const GENERIC_AUDIO_TAGS = new Set(["multi", "multi-audio", "multi audio", "dual", "dual-audio", "dual audio"]);

const RELEASE_TOKEN_RE = /\b(WEB-?DL|WEB-?Rip|Blu-?Ray|BDRip|BRRip|REMUX|HD-?Rip|DVDRip|HDTS|HQTS|HDCAM|CAMRip|PreDVD|HEVC|x265|H\.?265|x264|H\.?264|AV1|10-?bit|HDR10\+?|HDR|DoVi|Dolby|Atmos|DDP|DD5\.1|AAC|DTS|MULTI|Dual|IMAX|Uncut|ESub|Fan\s*Dub)\b|\.(?:mkv|mp4)$/i;
const QUALITY_TOKEN_RE = /\b(2160p|4K|1440p|1080p|720p|480p|360p|240p|HD)\b/i;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripFlagsAndEmoji(s) {
  return String(s || "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/[\u{FE0E}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .trim();
}

function normalizeLangToken(tok) {
  const cleaned = stripFlagsAndEmoji(tok)
    .replace(/^audio\s*:\s*/i, "")
    .replace(/^[•\-:|,\s]+|[•\-:|,\s]+$/g, "")
    .trim();
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();
  if (LANG_MAP[lower]) return LANG_MAP[lower];
  if (/^multi[\s-]*audios?$/i.test(cleaned) || lower === "multi") return "Multi-Audio";
  if (/^dual[\s-]*audios?$/i.test(cleaned) || lower === "dual") return "Dual Audio";
  if (cleaned.length <= 1) return "";
  if (/^\d+$/.test(cleaned)) return "";
  return cleaned.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function parseLanguageList(rawStr) {
  if (!rawStr) return [];
  const parts = stripFlagsAndEmoji(rawStr)
    .split(/\s*(?:\+|,|\/|\||•|&|\band\b)\s*/i)
    .map(normalizeLangToken)
    .filter(Boolean);

  const seen = new Set();
  const deduped = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(p);
  }

  const specificCount = deduped.filter((l) => !GENERIC_AUDIO_TAGS.has(l.toLowerCase())).length;
  const filtered = deduped.filter((l) => {
    const low = l.toLowerCase();
    if (!GENERIC_AUDIO_TAGS.has(low)) return true;
    if (low.startsWith("dual")) return specificCount < 2;
    return specificCount < 3;
  });

  if (filtered.length > 5) {
    return [...filtered.slice(0, 4), `+${filtered.length - 4} more`];
  }
  return filtered;
}

function extractQualityToken(raw) {
  if (!raw) return "Auto";
  const fields = [raw.quality, raw.name, raw.description];
  for (const field of fields) {
    if (!field) continue;
    const m = String(field).match(QUALITY_TOKEN_RE);
    if (m) {
      const tok = m[1].toLowerCase();
      if (tok === "2160p" || tok === "4k") return "4K";
      if (tok === "hd") return "HD";
      return tok; // 1440p, 1080p, 720p, 480p, 360p, 240p
    }
  }
  return "Auto";
}

function normalizeForCompare(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\bs\d{1,2}\s*e\d{1,2}\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripTitlePrefix(candidate, baseTitle) {
  let out = candidate.trim();
  const baseNoYear = String(baseTitle || "").replace(/\s*\(\d{4}\)\s*$/, "").trim();
  if (!baseNoYear) return out;

  const words = baseNoYear.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (!words.length) return out;
  const pattern = "^" + words.map(escapeRegExp).join("[^a-zA-Z0-9]*") + "(?:[^a-zA-Z0-9]*(?:\\(\\s*(?:19|20)\\d{2}\\s*\\)|(?:19|20)\\d{2}))?(?:[^a-zA-Z0-9]+S\\d{1,2}\\s*E\\d{1,2})?(?=$|[^a-zA-Z0-9])";
  const re = new RegExp(pattern, "i");
  const stripped = out.replace(re, "");
  if (stripped !== out) out = stripped;
  return out;
}

function truncateText(s, maxLen) {
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1).trimEnd() + "…";
}

function extractBaseTitleAndEp(raw, provider, ctx) {
  const rawTitle = String(raw.title || "");
  const rawDesc = String(raw.description || "");
  const seSource = `${rawTitle} ${rawDesc}`;

  let seasonEp = "";
  if (ctx.mediaType === "tv" && ctx.season && ctx.episode) {
    seasonEp = `S${pad2(ctx.season)}E${pad2(ctx.episode)}`;
  } else {
    const seM = seSource.match(/\bS(\d{1,2})\s*E(\d{1,2})\b/i);
    if (seM) seasonEp = `S${pad2(seM[1])}E${pad2(seM[2])}`;
  }

  let baseTitle = "";
  const tmdbMeta = ctx.tmdbMeta;
  if (tmdbMeta && Array.isArray(tmdbMeta.titles) && tmdbMeta.titles[0]) {
    baseTitle = String(tmdbMeta.titles[0]).trim();
    if (!seasonEp && tmdbMeta.year && !/\(\d{4}\)$/.test(baseTitle)) {
      baseTitle = `${baseTitle} (${tmdbMeta.year})`;
    }
  } else {
    const descTitleM = rawDesc.match(/🎬\s*([^\n]+)/);
    if (descTitleM) {
      let t = descTitleM[1];
      t = t.split(/[📄💎🌐📦🟢🏷️🔗]/)[0];
      t = t.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
      baseTitle = t;
    } else if (rawTitle) {
      const firstLine = rawTitle.split("\n")[0].trim();
      const looksInlineBody = /[📄💎🌐📦🏷️🔗🎬]/.test(firstLine);
      const looksDottedFile = /\.[A-Za-z0-9]{2,}\.[A-Za-z0-9]{2,}/.test(firstLine);
      if (firstLine && !looksInlineBody && !looksDottedFile) {
        baseTitle = firstLine;
      }
    }
    if (!baseTitle) baseTitle = provider.name;
  }

  if (seasonEp) {
    baseTitle = baseTitle.replace(/\s*[-•–|]\s*S\d{1,2}\s*E\d{1,2}\s*$/i, "").trim();
  }

  return { baseTitle, seasonEp };
}

function extractReleaseLabel(raw, baseTitle, qToken) {
  const rawDesc = String(raw.description || "");
  const rawTitleFirst = String(raw.title || "").split("\n")[0].trim();

  let candidate = "";
  const fileM = rawDesc.match(/📄\s*([^💎🌐📦🟢🏷️🔗\n]+)/i);
  if (fileM && fileM[1] && !/^subtitles?\s*:/i.test(fileM[1].trim())) {
    candidate = fileM[1].trim();
  } else if (rawTitleFirst && !/[📄💎🌐📦🟢🏷️🔗🎬]/.test(rawTitleFirst)) {
    const sameAsTitle = normalizeForCompare(rawTitleFirst) === normalizeForCompare(baseTitle);
    if (!sameAsTitle && RELEASE_TOKEN_RE.test(rawTitleFirst)) {
      candidate = rawTitleFirst;
    }
  }

  if (!candidate) return { rawCandidate: "", label: "" };

  const rawCandidate = candidate;
  let cleaned = candidate.replace(/\.(?:mkv|mp4)$/i, "").trim();
  if (/\.[A-Za-z0-9]+\./.test(cleaned)) {
    cleaned = cleaned.replace(/(?<!\d)\.|\.(?!\d)/g, " ").replace(/_/g, " ");
  }

  cleaned = stripTitlePrefix(cleaned, baseTitle);
  cleaned = cleaned
    .replace(/^[\s\-:•|,.\[\])]+/, "")
    .replace(/[\s\-:•|,]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 4) return { rawCandidate, label: "" };
  if (cleaned.toLowerCase() === qToken.toLowerCase()) return { rawCandidate, label: "" };

  return { rawCandidate, label: truncateText(cleaned, 80) };
}

function detectContainer(raw) {
  const typeAndUrl = [raw.type, raw.url].filter(Boolean).join(" ");
  const descAndQual = [raw.description, raw.quality].filter(Boolean).join(" ");

  for (const text of [raw.type, raw.url, descAndQual]) {
    if (!text) continue;
    const s = String(text);
    if (/\bmkv\b|\.mkv(?:$|[?#])/i.test(s)) return "MKV";
    if (/\bmp4\b|\.mp4(?:$|[?#])/i.test(s)) return "MP4";
    if (/\b(?:m3u8|hls)\b|\.m3u8(?:$|[?#])|^data:application\/vnd\.apple\.mpegurl/i.test(s)) return "HLS";
  }
  if (/^data:application\/vnd\.apple\.mpegurl/i.test(typeAndUrl)) return "HLS";
  return "Direct";
}

function extractSpecs(raw, qToken, rawCandidate) {
  const rawDesc = String(raw.description || "");
  const filmLine = (rawDesc.match(/🎞️\s*([^\n]+)/) || [])[1] || "";
  const gemLine = (rawDesc.match(/💎\s*([^🌐📦🟢🏷️🔗\n]+)/) || [])[1] || "";
  const bracketSpec = (rawDesc.match(/🎬[^\n]*?\[([^\]]+)\]/) || [])[1] || "";

  const techText = [rawCandidate, raw.quality, filmLine, gemLine, bracketSpec]
    .filter(Boolean)
    .join(" ");

  const specs = [detectContainer(raw), qToken];

  // Rip / Source (first match)
  const ripRules = [
    ["REMUX", /\bREMUX\b/i],
    ["BluRay", /\b(?:Blu-?Ray|BDRip|BRRip)\b/i],
    ["WEB-DL", /\bWEB-?DL\b/i],
    ["WEBRip", /\bWEB-?Rip\b/i],
    ["HDRip", /\bHD-?Rip\b/i],
    ["DVDRip", /\bDVDRip\b/i],
    ["HDTV", /\bHDTV\b/i],
    ["HDTS", /\b(?:HDTS|HQTS|PreDVD|HDTC)\b/i],
    ["CAM", /\b(?:HDCAM|CAMRip)\b/i],
  ];
  for (const [label, re] of ripRules) {
    if (re.test(techText)) {
      specs.push(label);
      break;
    }
  }

  // Visual / HDR
  if (/\b(?:Dolby\s*Vision|DoVi|DV)\b/i.test(techText)) specs.push("DV");
  if (/\bHDR10\+/i.test(techText)) specs.push("HDR10+");
  else if (/\bHDR10\b/i.test(techText)) specs.push("HDR10");
  else if (/\bHDR\b/i.test(techText)) specs.push("HDR");
  if (/\b10-?bit\b/i.test(techText)) specs.push("10-bit");

  // Video codec (first match)
  if (/\bAV1\b/i.test(techText)) specs.push("AV1");
  else if (/\b(?:HEVC|x265|H\.?265)\b/i.test(techText)) specs.push("HEVC");
  else if (/\b(?:AVC|x264|H\.?264)\b/i.test(techText)) specs.push("x264");

  // Audio codec
  if (/\bAtmos\b/i.test(techText)) specs.push("Atmos");
  if (/\bTrueHD\b/i.test(techText)) specs.push("TrueHD");
  if (/\bDTS-?HD\b/i.test(techText)) specs.push("DTS-HD");
  else if (/\bDTS\b/i.test(techText)) specs.push("DTS");
  if (/\b(?:DDP|DD\+|EAC3|E-AC-3)[\s.]*5\.1\b/i.test(techText)) specs.push("DDP 5.1");
  else if (/\b(?:DDP|EAC3|E-AC-3)\b|\bDD\+(?=\s|$|[^a-zA-Z0-9])/i.test(techText)) specs.push("DDP");
  if (/\b(?:DD|AC3)[\s.]*5\.1\b/i.test(techText)) specs.push("DD 5.1");
  if (/\bAAC\b/i.test(techText)) specs.push("AAC");

  const seen = new Set();
  return specs.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function extractSourceServer(raw, provider) {
  const rawDesc = String(raw.description || "");
  const rawName = String(raw.name || "");
  const provName = provider.name;
  const provPrefixRe = new RegExp(`^${escapeRegExp(provName)}(?=$|[\\s•\\-:|(\\[])`, "i");

  let server = "";

  const srcM = rawDesc.match(/Source:\s*([^\n]+)/i);
  if (srcM) {
    let val = srcM[1].trim();
    val = val.replace(provPrefixRe, "").replace(/^[\s•\-:|]+/, "").trim();
    if (/^\([^()]+\)$/.test(val)) {
      val = val.slice(1, -1).trim();
    }
    server = val;
  } else {
    const tagM = rawDesc.match(/🏷️\s*([^•🔗\n]+)/);
    if (tagM && tagM[1].trim()) {
      server = tagM[1].trim();
    } else {
      const bracketM = rawName.match(/\[([^\]]+)\]/);
      if (bracketM) {
        const inside = bracketM[1].trim();
        if (!PURE_LANG_NAMES.has(inside.toLowerCase())) {
          server = inside;
        }
      } else if (rawName) {
        let stripped = rawName.replace(provPrefixRe, "");
        stripped = stripped
          .replace(/\((?:[^)]*?(?:2160p|4K|1440p|1080p|720p|480p|360p|240p|HD|HLS|MP4|MKV|Auto)[^)]*)\)/gi, "")
          .replace(new RegExp(QUALITY_TOKEN_RE.source, "gi"), "")
          .replace(/\b(?:HLS|MP4|MKV|M3U8|Auto|Fan\s*Dub)\b/gi, "")
          .replace(/[\[\]()•\-:|]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (stripped && !PURE_LANG_NAMES.has(stripped.toLowerCase())) {
          server = stripped;
        }
      }
    }
  }

  server = server.replace(/^[\s•\-:|]+|[\s•\-:|]+$/g, "").trim();
  if (!server || server.toLowerCase() === provName.toLowerCase()) return "";
  return server;
}

function normalizeSize(rawStr) {
  if (!rawStr) return "";
  const m = String(rawStr).match(/(\d+(?:\.\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB|KB)/i);
  if (!m) return "";
  const num = parseFloat(m[1]);
  if (!isFinite(num) || num <= 0) return "";
  let unit = m[2].toUpperCase();
  if (unit === "GIB") unit = "GB";
  else if (unit === "MIB") unit = "MB";
  else if (unit === "TIB") unit = "TB";
  return `${m[1]} ${unit}`;
}

function extractSize(raw) {
  if (raw.size) {
    const norm = normalizeSize(raw.size);
    if (norm) return norm;
  }
  const rawDesc = String(raw.description || "");
  const iconM = rawDesc.match(/(?:📦|💾)\s*([^\n•]+)/);
  if (iconM) {
    const norm = normalizeSize(iconM[1]);
    if (norm) return norm;
  }
  const fallback = `${rawDesc}\n${raw.title || ""}`.match(/\b(\d+(?:\.\d+)?\s*(?:TB|TiB|GB|GiB|MB|MiB|KB))\b/i);
  return fallback ? normalizeSize(fallback[1]) : "";
}

function extractAudioLine(raw) {
  const rawDesc = String(raw.description || "");
  const rawQual = String(raw.quality || "");

  let audioRaw = "";
  const headM = rawDesc.match(/🎧\s*(?:Audio:\s*)?([^\n]+)/i);
  if (headM) {
    audioRaw = headM[1];
  } else {
    const qualM = rawQual.match(/🎧\s*(?:Audio:\s*)?([^\n]+)/i);
    if (qualM) {
      audioRaw = qualM[1];
    } else {
      const globeM = rawDesc.match(/🌐\s*([^📦🟢🏷️🔗\n]+)/);
      if (globeM) audioRaw = globeM[1];
    }
  }

  const langs = parseLanguageList(audioRaw);
  return langs.length ? `🎧 Audio: ${langs.join(", ")}` : "";
}

function extractSubsLine(raw) {
  let rawSubs = [];
  if (Array.isArray(raw.subtitles) && raw.subtitles.length) {
    rawSubs = raw.subtitles.map((s) => s && s.lang).filter(Boolean);
  }
  if (!rawSubs.length) {
    const subM = String(raw.description || "").match(/📄\s*Subtitles:\s*([^\n]+)/i);
    if (subM) rawSubs = [subM[1]];
  }
  if (!rawSubs.length) return "";
  const langs = parseLanguageList(rawSubs.join(", "));
  return langs.length ? `💬 Subs: ${langs.join(", ")}` : "";
}

function formatStremioStream(raw, provider, ctx = {}) {
  const qToken = extractQualityToken(raw);
  const name = `🎬 ${provider.name} • ${qToken} • Tamil Nuvio`;

  const { baseTitle, seasonEp } = extractBaseTitleAndEp(raw, provider, ctx);
  const titleLine = seasonEp ? `📺 ${baseTitle} • ${seasonEp}` : `🍿 ${baseTitle}`;

  const { rawCandidate, label } = extractReleaseLabel(raw, baseTitle, qToken);
  const labelLine = label ? `🏷️ ${label}` : "";

  const specs = extractSpecs(raw, qToken, rawCandidate);
  const specsLine = `🎞️ ${specs.join(" • ")}`;

  const server = extractSourceServer(raw, provider);
  const sourceLine = server
    ? `🛰️ Source: ${provider.name} • ${server}`
    : `🛰️ Source: ${provider.name}`;

  const size = extractSize(raw);
  const sizeLine = size ? `💾 ${size}` : "";

  const audioLine = extractAudioLine(raw);
  const subsLine = extractSubsLine(raw);

  const description = [
    titleLine,
    labelLine,
    specsLine,
    sourceLine,
    sizeLine,
    audioLine,
    subsLine,
  ]
    .filter(Boolean)
    .join("\n");

  return { name, description, qToken };
}

module.exports = {
  extractQualityToken,
  formatStremioStream,
};
