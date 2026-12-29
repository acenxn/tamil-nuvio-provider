"use strict";

/**
 * Shared ES2016 / QuickJS / Hermes safe media technical metadata parser.
 * Extracts video/audio codec, HDR/DV, rip source, channel, bitrate, and
 * subtitle hints strictly from existing filenames, release labels, and
 * already-fetched HLS master playlists (zero extra network requests).
 */

var GENERIC_FILENAMES = /^(?:video|index|stream|master|playlist|movie|file|download|media)\.[a-z0-9]{2,4}$/i;
var HEX_HASH_FILENAME = /^[a-f0-9]{16,}\.[a-z0-9]{2,4}$/i;

function safeDecode(val) {
  try {
    return decodeURIComponent(val);
  } catch (e) {
    return val;
  }
}

function extractUrlFilename(url) {
  var raw = String(url || "");
  if (!raw) return "";

  var dispM = raw.match(/filename\*?=(?:UTF-8'')?([^&]+)/i);
  if (dispM && dispM[1]) {
    var dName = safeDecode(dispM[1].replace(/\+/g, " "))
      .replace(/^[\s"']+|[\s"']+$/g, "")
      .trim();
    if (dName && !GENERIC_FILENAMES.test(dName) && !HEX_HASH_FILENAME.test(dName)) {
      return dName;
    }
  }

  var pathPart = raw.split("?")[0].split("#")[0];
  var baseM = pathPart.match(/\/([^/]+\.(?:mkv|mp4|m4v|avi|webm|mov|ts))$/i);
  if (baseM && baseM[1]) {
    var bName = safeDecode(baseM[1]).trim();
    if (bName && !GENERIC_FILENAMES.test(bName) && !HEX_HASH_FILENAME.test(bName)) {
      return bName;
    }
  }

  return "";
}

function extractHlsMasterSpecs(m3u8Text) {
  var text = String(m3u8Text || "");
  if (!/#EXTM3U/i.test(text)) return "";

  var tokens = [];
  var seen = {};
  var add = function (tok) {
    if (!tok) return;
    var k = tok.toLowerCase();
    if (seen[k]) return;
    seen[k] = true;
    tokens.push(tok);
  };

  var lines = text.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (!/^#EXT-X-(?:STREAM-INF|MEDIA)/i.test(line)) continue;

    var codecM = line.match(/CODECS="([^"]+)"/i);
    if (codecM && codecM[1]) {
      var c = codecM[1];
      if (/\bav01\b/i.test(c)) add("AV1");
      if (/\b(?:hev1|hvc1)\b/i.test(c)) add("HEVC");
      if (/\bavc1\b/i.test(c)) add("H.264");
      if (/\bec-3\b/i.test(c)) add("DDP");
      if (/\bac-3\b/i.test(c)) add("AC3");
      if (/\bmp4a\.40\.(?:5|29)\b/i.test(c)) add("HE-AAC");
      else if (/\bmp4a\.40\.34\b/i.test(c)) add("MP3");
      else if (/\bmp4a\b/i.test(c)) add("AAC");
      if (/\bopus\b/i.test(c)) add("Opus");
      if (/\bflac\b/i.test(c)) add("FLAC");
    }

    var vrM = line.match(/VIDEO-RANGE=([A-Z0-9]+)/i);
    if (vrM && vrM[1]) {
      var vr = vrM[1].toUpperCase();
      if (vr === "PQ") add("HDR");
      else if (vr === "HLG") add("HLG");
    }

    if (/^#EXT-X-MEDIA:/i.test(line) && /TYPE=AUDIO/i.test(line)) {
      var chM = line.match(/CHANNELS="([^"]+)"/i);
      if (chM && chM[1]) {
        var chVal = chM[1];
        if (/JOC/i.test(chVal)) add("Dolby Atmos");
        else if (/^8\b/.test(chVal)) add("7.1");
        else if (/^6\b/.test(chVal)) add("5.1");
      }
    }
  }

  return tokens.join(" ");
}

function normalizeTechText(rawStr) {
  var s = String(rawStr || "");
  if (!s) return "";

  // Strip raw URLs so hashes/signatures never false-match tokens like "dv"
  s = s.replace(/https?:\/\/\S+/gi, " ");
  // Strip common site watermark prefixes
  s = s.replace(/\bwww\.[a-z0-9-]+\.[a-z]{2,6}[._\s-]*/gi, " ");
  s = s.replace(/\([a-z0-9-]+\.[a-z]{2,6}\)/gi, " ");

  // Convert release dots to spaces while keeping 5.1, 7.1, 2.0, H.264, H.265 intact
  s = s.replace(/([A-Za-z])\.([A-Za-z])/g, "$1 $2");
  s = s.replace(/([A-Za-z])\.([A-Za-z])/g, "$1 $2");
  s = s.replace(/([A-Za-z])\.(\d)/g, function (m, a, d) {
    return /^h$/i.test(a) ? m : a + " " + d;
  });
  s = s.replace(/(\d)\.([A-Za-z])/g, "$1 $2");
  s = s.replace(/[_[\]()|,;]+/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

function dedupeList(list) {
  var seen = {};
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var val = list[i];
    if (!val) continue;
    var k = String(val).toLowerCase();
    if (seen[k]) continue;
    seen[k] = true;
    out.push(val);
  }
  return out;
}

function parseMediaSpecs(rawText, opts) {
  var options = opts || {};
  var t = normalizeTechText(rawText);

  var video = [];
  if (options.container) video.push(options.container);
  if (options.quality) video.push(options.quality);

  // Rip / Source (first match)
  if (/\bREMUX\b/i.test(t)) video.push("REMUX");
  else if (/\b(?:Blu[ -]*Ray|BDRip|BRRip|BDMux)\b/i.test(t)) video.push("BluRay");
  else if (/\bWEB[ -]*DL\b/i.test(t)) video.push("WEB-DL");
  else if (/\bWEB[ -]*Rip\b/i.test(t)) video.push("WEBRip");
  else if (/\bHD[ -]*Rip\b/i.test(t)) video.push("HDRip");
  else if (/\bDVD[ -]*Rip\b/i.test(t)) video.push("DVDRip");
  else if (/\bHDTV\b/i.test(t)) video.push("HDTV");
  else if (/\b(?:HQ[ -]*)?HDTC\b|\bTeleCine\b/i.test(t)) video.push("HDTC");
  else if (/\b(?:HQ[ -]*)?(?:HDTS|HQTS|TeleSync|Pre[ -]*DVD)\b/i.test(t)) video.push("HDTS");
  else if (/\b(?:HDCAM|HQCAM|CAMRip)\b/i.test(t)) video.push("CAM");

  // Dynamic Range (supports hybrid DV • HDR10+ / DV • HDR)
  var hasRange = false;
  if (/\b(?:Dolby[ -]*Vision|DoVi|DV)\b/i.test(t)) {
    video.push("DV");
    hasRange = true;
  }
  if (/\bHDR10(?:\+|Plus)(?=\s|$|[^A-Za-z0-9])/i.test(t)) {
    video.push("HDR10+");
    hasRange = true;
  } else if (/\bHDR10\b/i.test(t)) {
    video.push("HDR10");
    hasRange = true;
  } else if (/\bHDR\b/i.test(t)) {
    video.push("HDR");
    hasRange = true;
  }
  if (/\bHLG\b/i.test(t)) {
    video.push("HLG");
    hasRange = true;
  }
  if (!hasRange && /\bSDR\b/i.test(t)) {
    video.push("SDR");
  }

  // Video Codec (first match)
  if (/\b(?:AV1|av01)\b/i.test(t)) video.push("AV1");
  else if (/\b(?:HEVC|x265|H\.?265|hev1|hvc1)\b/i.test(t)) video.push("HEVC");
  else if (/\bx264\b/i.test(t)) video.push("x264");
  else if (/\b(?:H\.?264|AVC|avc1)\b/i.test(t)) video.push("H.264");
  else if (/\bVP9\b/i.test(t)) video.push("VP9");

  // Bit Depth
  if (/\b(?:10[ -]*bit|Hi10P?)\b/i.test(t)) video.push("10-bit");
  else if (/\b8[ -]*bit\b/i.test(t)) video.push("8-bit");

  // Extras
  if (/\bIMAX\b/i.test(t)) video.push("IMAX");
  if (/\b60[ -]*fps\b/i.test(t)) video.push("60fps");

  // Audio specs
  var audio = [];
  var hasAtmos = /\b(?:Dolby[ -]*)?Atmos\b|\bDDPA\b|\bJOC\b/i.test(t);
  var hasDtsX = /\bDTS[ :-]*X\b/i.test(t);
  if (hasAtmos) audio.push("Dolby Atmos");
  if (hasDtsX) audio.push("DTS:X");

  // Standalone channel fallback (ignore ratings like 5.1/10)
  var chM = t.match(/(?:^|\s)(7\.1|5\.1|2\.1|2\.0)(?!\s*\/\s*10)(?=\s|$|ch\b)/i);
  var globalCh = chM ? chM[1] : "";

  var coreCodecs = [];
  var m;

  m = t.match(/\bTrue[ -]*HD(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
  if (m) coreCodecs.push({ name: "TrueHD", ch: m[1] || "" });

  m = t.match(/\bDTS[ -]*HD[ -]*MA(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
  if (m) {
    coreCodecs.push({ name: "DTS-HD MA", ch: m[1] || "" });
  } else {
    m = t.match(/\bDTS[ -]*HD(?:[ -]*HR)?(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
    if (m) {
      coreCodecs.push({ name: "DTS-HD", ch: m[1] || "" });
    } else if (!hasDtsX) {
      m = t.match(/\bDTS(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
      if (m) coreCodecs.push({ name: "DTS", ch: m[1] || "" });
    }
  }

  m = t.match(/\b(?:DDP|EAC-?3|E-AC-3|ec-3)(?:[ -]*(7\.1|5\.1|2\.0))?\b/i) ||
      t.match(/\bDD\+[ -]*(7\.1|5\.1|2\.0)?(?=\s|$|[^A-Za-z0-9])/i);
  if (m) coreCodecs.push({ name: "DDP", ch: m[1] || "" });

  // Never match bare "DD" without channels because "[DD]" means Direct Download on NEX DRIVE buttons
  var ddM = t.match(/\bDD[ -]*(7\.1|5\.1|2\.0)\b/i);
  if (ddM) {
    coreCodecs.push({ name: "DD", ch: ddM[1] || "" });
  } else {
    var ac3M = t.match(/\b(?:AC-?3|Dolby[ -]*Digital)(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
    if (ac3M) {
      coreCodecs.push({ name: ac3M[1] ? "DD" : "AC3", ch: ac3M[1] || "" });
    }
  }

  m = t.match(/\bHE[ -]*AAC(?:[ -]*(7\.1|5\.1|2\.1|2\.0))?\b/i);
  if (m) {
    coreCodecs.push({ name: "HE-AAC", ch: m[1] || "" });
  } else {
    m = t.match(/\bAAC(?:[ -]*(7\.1|5\.1|2\.1|2\.0))?\b/i);
    if (m) coreCodecs.push({ name: "AAC", ch: m[1] || "" });
  }

  m = t.match(/\bFLAC(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
  if (m) coreCodecs.push({ name: "FLAC", ch: m[1] || "" });

  m = t.match(/\bOpus(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
  if (m) coreCodecs.push({ name: "Opus", ch: m[1] || "" });

  m = t.match(/\bL?PCM(?:[ -]*(7\.1|5\.1|2\.0))?\b/i);
  if (m) coreCodecs.push({ name: "PCM", ch: m[1] || "" });

  if (/\bMP3\b/i.test(t)) coreCodecs.push({ name: "MP3", ch: "" });

  if (coreCodecs.length === 1 && !coreCodecs[0].ch && globalCh) {
    coreCodecs[0].ch = globalCh;
  }

  var maxCore = coreCodecs.length < 2 ? coreCodecs.length : 2;
  for (var i = 0; i < maxCore; i++) {
    var cc = coreCodecs[i];
    audio.push(cc.ch ? cc.name + " " + cc.ch : cc.name);
  }

  if (coreCodecs.length === 0 && globalCh) {
    if (hasAtmos) {
      audio[0] = "Dolby Atmos " + globalCh;
    } else if (/(?:7\.1|5\.1)\s*(?:ch|channels?|audio)\b/i.test(t)) {
      audio.push(globalCh);
    }
  }

  var brM = t.match(/\b(\d{2,4})\s*kbps\b/i);
  if (brM) {
    var brNum = Number(brM[1]);
    if (brNum >= 64 && brNum <= 1536) {
      audio.push(brNum + " kbps");
    }
  }

  var subsHint = "";
  if (/\b(?:MSubs?|Multi[ -]*Subs?)\b/i.test(t)) subsHint = "Multi";
  else if (/\b(?:ESubs?|Eng(?:lish)?[ -]*Subs?)\b/i.test(t)) subsHint = "English";

  return {
    video: dedupeList(video),
    audio: dedupeList(audio),
    subsHint: subsHint,
  };
}

module.exports = {
  extractUrlFilename: extractUrlFilename,
  extractHlsMasterSpecs: extractHlsMasterSpecs,
  normalizeTechText: normalizeTechText,
  parseMediaSpecs: parseMediaSpecs,
};
