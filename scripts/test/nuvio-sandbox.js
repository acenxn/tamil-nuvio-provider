// Runs a built provider the way the Nuvio app does (QuickJS plugin runtime),
// so API mismatches show up locally instead of silently returning no streams.
//
//   node scripts/test/nuvio-sandbox.js <provider> <tmdbId> <movie|tv> [season] [episode]
//
// Mirrors NuvioMobile composeApp/.../plugins/runtime:
//   - code is wrapped in `var module = {exports:{}}; (function(){ ... })();`
//   - require() only knows 'cheerio' / 'cheerio-without-node-native' / 'react-native-cheerio' / 'crypto-js'
//   - no Buffer, process, or Node built-ins
//   - cheerio is a reduced wrapper (each/find/text/html/attr/first/last/next/prev/eq/get/map/filter(fn)/children;
//     parent() is always empty; filter(selector) is a no-op)
//   - fetch returns {ok,status,statusText,url,headers:{get},text,json,arrayBuffer}; json() yields null on bad JSON
//   - whole call is killed after 60 s
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const realCheerio = require("cheerio-without-node-native");
const CryptoJS = require("crypto-js");

const [name, tmdbId, mediaType = "tv", season, episode] = process.argv.slice(2);
if (!name || !tmdbId) {
  console.error("Usage: node scripts/test/nuvio-sandbox.js <provider> <tmdbId> <movie|tv> [season] [episode]");
  process.exit(1);
}

function makeCheerio() {
  return {
    load(html) {
      const $$ = realCheerio.load(html);
      const wrap = (nodes) => {
        const arr = Array.isArray(nodes) ? nodes : nodes.toArray();
        const w = {
          _elementIds: arr,
          length: arr.length,
          each(cb) { arr.forEach((n, i) => { const e = wrap([n]); cb.call(e, i, e); }); return w; },
          find(sel) { return wrap(arr.flatMap((n) => $$(n).find(sel).toArray())); },
          text() { return arr.length ? $$(arr).text() : ""; },
          html() { return arr.length ? ($$(arr[0]).html() || "") : ""; },
          attr(k) { if (!arr.length) return undefined; const v = $$(arr[0]).attr(k); return v === undefined ? undefined : v; },
          first() { return wrap(arr.slice(0, 1)); },
          last() { return wrap(arr.slice(-1)); },
          next() { return wrap(arr.flatMap((n) => $$(n).next().toArray())); },
          prev() { return wrap(arr.flatMap((n) => $$(n).prev().toArray())); },
          eq(i) { return wrap(i >= 0 && i < arr.length ? [arr[i]] : []); },
          get(i) {
            if (typeof i === "number") return i >= 0 && i < arr.length ? wrap([arr[i]]) : undefined;
            return arr.map((n) => wrap([n]));
          },
          map(cb) {
            const out = [];
            arr.forEach((n, i) => { const e = wrap([n]); const r = cb.call(e, i, e); if (r !== undefined && r !== null) out.push(r); });
            return { length: out.length, get: (i) => (typeof i === "number" ? out[i] : out), toArray: () => out };
          },
          filter(f) { return typeof f === "function" ? wrap(arr.filter((n, i) => { const e = wrap([n]); return f.call(e, i, e); })) : w; },
          children(sel) { return w.find(sel || "*"); },
          parent() { return wrap([]); },
          toArray() { return arr.map((n) => wrap([n])); },
        };
        return w;
      };
      const $ = (sel, ctx) => {
        if (sel && sel._elementIds) return sel;
        if (ctx && ctx._elementIds && ctx._elementIds.length) return wrap(ctx._elementIds.flatMap((n) => $$(n).find(sel).toArray()));
        return typeof sel === "string" ? wrap($$(sel)) : wrap([]);
      };
      $.html = (el) => (el && el._elementIds && el._elementIds.length ? $$.html(el._elementIds[0]) : $$.html());
      return $;
    },
  };
}

// HANG_HOSTS=regex makes matching requests never answer, like a host an ISP silently
// blocks (e.g. HANG_HOSTS="vidara|1tamilyogi"), to check the provider still returns in time.
const HANG_HOSTS = process.env.HANG_HOSTS ? new RegExp(process.env.HANG_HOSTS, "i") : null;
// Nuvio's fetch bridge calls the native client with runBlocking, so a plugin's
// requests never overlap: Promise.all over fetches runs them one by one, and
// a timer cannot cut a request short. Serialize them here too (PARALLEL=1 to
// get the old, optimistic behaviour).
let fetchQueue = Promise.resolve();
let fetchCount = 0;
function nuvioFetch(url, options = {}) {
  if (process.env.PARALLEL) return nuvioFetchNow(url, options);
  const run = fetchQueue.then(() => nuvioFetchNow(url, options));
  fetchQueue = run.catch(() => {});
  return run;
}
async function nuvioFetchNow(url, options = {}) {
  fetchCount++;
  if (process.env.TRACE) console.error(`[fetch ${fetchCount}] ${String(url).slice(0, 110)}`);
  if (HANG_HOSTS && HANG_HOSTS.test(String(url).split("/")[2] || "")) return new Promise(() => {});
  const res = await fetch(url, {
    method: (options.method || "GET").toUpperCase(),
    headers: options.headers,
    body: options.body,
    redirect: options.redirect === "manual" ? "manual" : "follow",
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const body = buf.toString("utf8");
  const hdrs = {};
  res.headers.forEach((v, k) => { hdrs[k.toLowerCase()] = v; });
  return {
    ok: res.ok, status: res.status, statusText: res.statusText, url: res.url,
    headers: { get: (n) => hdrs[String(n).toLowerCase()] || null },
    text: () => Promise.resolve(body),
    json: () => { try { return Promise.resolve(body ? JSON.parse(body) : null); } catch { return Promise.resolve(null); } },
    arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
  };
}

// Fetch the stream the way a player would (with the stream's headers) and check
// that real media bytes come back: MPEG-TS (0x47), fMP4/MP4 ('ftyp'/'moof'/'styp'),
// or an HLS playlist whose first media segment is one of those.
function looksLikeMedia(buf) {
  if (!buf || buf.length < 8) return false;
  if (buf[0] === 0x47) return true;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return true; // Matroska/WebM (EBML)
  // TS behind a fake image header (PNG/JPEG-disguised segments): ExoPlayer's TsExtractor
  // and hls.js scan the first packet length for a sync byte repeating every 188 bytes.
  for (let i = 1; i < 188 && i + 376 < buf.length; i++) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47 && buf[i + 376] === 0x47) return true;
  }
  const box = buf.slice(4, 8).toString("latin1");
  return ["ftyp", "moof", "styp", "sidx", "moov"].includes(box);
}
async function probe(s) {
  const headers = s.headers || {};
  const get = async (u, range) => {
    const r = await fetch(u, { headers: range ? { ...headers, Range: "bytes=0-2047" } : headers, signal: AbortSignal.timeout(15000) });
    const b = Buffer.from(await r.arrayBuffer());
    return { r, b };
  };
  try {
    let { r, b } = await get(s.url, !/m3u8/i.test(s.url));
    if (!r.ok) return `HTTP ${r.status}`;
    let text = b.toString("utf8");
    let base = r.url || s.url;
    if (text.startsWith("#EXTM3U")) {
      const firstUri = (t) => t.split(/\r?\n/).find((l) => l && !l.startsWith("#"));
      if (/#EXT-X-STREAM-INF/.test(text)) {
        const v = new URL(firstUri(text), base).href;
        ({ r, b } = await get(v));
        if (!r.ok) return `variant HTTP ${r.status}`;
        text = b.toString("utf8"); base = r.url || v;
      }
      const seg = firstUri(text);
      if (!seg) return "empty playlist";
      ({ r, b } = await get(new URL(seg, base).href, true));
      if (!r.ok) return `segment HTTP ${r.status}`;
    }
    return looksLikeMedia(b) ? "PLAYABLE" : `not media (${(r.headers.get("content-type") || "?")})`;
  } catch (e) {
    return `error ${e.cause && e.cause.code || e.name}`;
  }
}

const cheerio = makeCheerio();
const sandbox = {
  console,
  fetch: nuvioFetch,
  setTimeout, clearTimeout, setInterval, clearInterval,
  atob: (s) => Buffer.from(String(s), "base64").toString("latin1"),
  btoa: (s) => Buffer.from(String(s), "latin1").toString("base64"),
  URL, URLSearchParams, TextEncoder, TextDecoder,
  AbortController, AbortSignal,
  require: (m) => {
    if (m === "cheerio" || m === "cheerio-without-node-native" || m === "react-native-cheerio") return cheerio;
    if (m === "crypto-js") return CryptoJS;
    throw new Error(`Module '${m}' is not available`);
  },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const code = fs.readFileSync(path.join(__dirname, "..", "..", "providers", `${name}.js`), "utf8");
vm.runInContext(`var module = { exports: {} };\nvar exports = module.exports;\n(function() {\n${code}\n})();`, sandbox, { filename: `${name}.js` });

const getStreams = vm.runInContext("module.exports.getStreams || globalThis.getStreams", sandbox);
if (typeof getStreams !== "function") { console.error("getStreams function not found on module.exports or globalThis"); process.exit(1); }

const t0 = Date.now();
const killer = setTimeout(() => { console.error("TIMEOUT: Nuvio kills plugins after 60 s"); process.exit(2); }, 60_000);
getStreams(String(tmdbId), mediaType, season == null ? undefined : Number(season), episode == null ? undefined : Number(episode))
  .then((r) => {
    clearTimeout(killer);
    const out = JSON.parse(JSON.stringify(r || []));
    const valid = out.filter((s) => s && typeof s.url === "string" && s.url.trim());
    console.log(`${name}: ${valid.length} stream(s) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    // DUMP=out.json saves the full stream objects (URLs, headers) for inspection.
    if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(valid, null, 1));
    return (async () => {
      for (const s of valid) {
        const verdict = await probe(s);
        console.log(` - [${verdict}]`, s.name || s.title, "|", s.quality, "|", s.url.slice(0, 80));
      }
    })();
  })
  .catch((e) => { clearTimeout(killer); console.error("getStreams error:", e && e.stack || e); process.exit(1); });
