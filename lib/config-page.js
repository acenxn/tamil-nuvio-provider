/**
 * Stateless URL config encoder/decoder & interactive /configure page
 * for Tamil Nuvio Stremio/Nuvio Addon.
 *
 * Manifest URLs:
 *   Default (all enabled): https://<host>/manifest.json
 *   Custom selection:      https://<host>/c-<base64url>/manifest.json
 *
 * Clicking the ⚙️ Settings button in Nuvio/Stremio opens:
 *   https://<host>/configure              (default)
 *   https://<host>/c-<base64url>/configure (pre-filled with current selection)
 */

"use strict";

function encodeConfig(providerIds, catalogIds) {
  const payload = JSON.stringify({ p: providerIds, c: catalogIds });
  return "c-" + Buffer.from(payload, "utf8").toString("base64url");
}

function decodeConfig(token, validProviderIds, validCatalogIds) {
  if (!token || typeof token !== "string" || !token.startsWith("c-")) return null;
  try {
    const raw = Buffer.from(token.slice(2), "base64url").toString("utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const validP = new Set(validProviderIds);
    const validC = new Set(validCatalogIds);

    const providerIds = Array.isArray(parsed.p)
      ? Array.from(new Set(parsed.p.map((x) => String(x).toLowerCase()).filter((x) => validP.has(x))))
      : validProviderIds.slice();
    const catalogIds = Array.isArray(parsed.c)
      ? Array.from(new Set(parsed.c.map((x) => String(x).toLowerCase()).filter((x) => validC.has(x))))
      : validCatalogIds.slice();

    return { providerIds, catalogIds };
  } catch (_) {
    return null;
  }
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const PROVIDER_GROUPS = [
  {
    key: "tamil_movies",
    title: "🎥 Tamil & Indian Movies",
    ids: ["india4movies", "movieshunt", "mallumv", "moviesda", "tamilgun", "movierulz", "tamilyogi", "tamilcrow", "tamilbulb", "einthusan"],
  },
  {
    key: "multi_4k",
    title: "💎 Multi-Audio & 4K",
    ids: ["4khdhub", "hdhub4u", "moviesdrive", "myflixbd", "desiremovies", "ssrmovies", "bollymod", "fourmovie", "movies4u"],
  },
  {
    key: "anime_cartoons",
    title: "🍥 Anime & Cartoons",
    ids: ["animesalt", "animeworld", "animesky", "piratexplay", "ls2allanimes", "animedubhindi", "thengamoodi"],
  },
];

const PROVIDER_BADGES = {
  india4movies:  { tag: "4K MKV", lang: "Tamil • Multi" },
  movieshunt:    { tag: "4K MKV", lang: "Tamil • Multi" },
  mallumv:       { tag: "4K MKV", lang: "Tamil • Dubbed" },
  moviesda:      { tag: "R2 Direct", lang: "Tamil" },
  tamilgun:      { tag: "Fast HLS", lang: "Tamil" },
  movierulz:     { tag: "HLS", lang: "Tamil" },
  tamilyogi:     { tag: "HLS", lang: "Tamil" },
  tamilcrow:     { tag: "MP4 • HLS", lang: "Tamil" },
  tamilbulb:     { tag: "4K HLS", lang: "Tamil • Dubbed" },
  einthusan:     { tag: "MP4", lang: "Tamil" },
  "4khdhub":     { tag: "4K MKV", lang: "Tamil Filtered" },
  hdhub4u:       { tag: "4K MKV", lang: "Tamil Filtered" },
  moviesdrive:   { tag: "4K MKV", lang: "Multi-Audio" },
  myflixbd:      { tag: "Multi HLS", lang: "Tamil Filtered" },
  desiremovies:  { tag: "4K MKV", lang: "Tamil Filtered" },
  ssrmovies:     { tag: "4K MKV", lang: "Tamil Filtered" },
  bollymod:      { tag: "4K MKV", lang: "Tamil Filtered" },
  fourmovie:     { tag: "Fast HLS", lang: "Tamil • Dubbed" },
  movies4u:      { tag: "4K MKV", lang: "Tamil Filtered" },
  animesalt:     { tag: "HLS", lang: "Tamil • Multi" },
  animeworld:    { tag: "HLS", lang: "Tamil • Multi" },
  animesky:      { tag: "HLS • MP4", lang: "Tamil • Multi" },
  piratexplay:   { tag: "HLS", lang: "Tamil • Multi" },
  ls2allanimes:  { tag: "4K MKV", lang: "Tamil • Multi" },
  animedubhindi: { tag: "MKV", lang: "Tamil • Multi" },
  thengamoodi:   { tag: "MP4", lang: "Tamil Cartoons" },
};

function renderConfigureHtml({
  baseUrl,
  version,
  providers,
  catalogs,
  selectedProviderIds,
  selectedCatalogIds,
  cacheCount,
}) {
  const provMap = new Map(providers.map((p) => [p.id, p]));
  const selP = new Set(selectedProviderIds);
  const selC = new Set(selectedCatalogIds);

  // Include any loaded provider not explicitly listed in PROVIDER_GROUPS
  const listedIds = new Set(PROVIDER_GROUPS.flatMap((g) => g.ids));
  const extraIds = providers.map((p) => p.id).filter((id) => !listedIds.has(id));
  const groups = PROVIDER_GROUPS.map((g) => ({
    ...g,
    items: g.ids.map((id) => provMap.get(id)).filter(Boolean),
  })).filter((g) => g.items.length > 0);
  if (extraIds.length) {
    groups.push({
      key: "other",
      title: "🧩 Other Providers",
      items: extraIds.map((id) => provMap.get(id)).filter(Boolean),
    });
  }

  const allProviderIds = providers.map((p) => p.id);
  const allCatalogIds = catalogs.map((c) => c.id);

  const clientState = JSON.stringify({
    baseUrl,
    allProviderIds,
    allCatalogIds,
    movieProviderIds: allProviderIds.filter((id) => !["animesalt", "animeworld", "animesky", "piratexplay", "ls2allanimes", "animedubhindi", "thengamoodi"].includes(id)),
    animeProviderIds: allProviderIds.filter((id) => ["animesalt", "animeworld", "animesky", "piratexplay", "ls2allanimes", "animedubhindi", "thengamoodi"].includes(id)),
    fastTamilIds: allProviderIds.filter((id) => ["india4movies", "movieshunt", "mallumv", "moviesda", "tamilgun", "tamilcrow", "tamilbulb", "myflixbd", "movierulz", "desiremovies", "ssrmovies", "fourmovie", "movies4u"].includes(id)),
    movieCatalogIds: allCatalogIds.filter((id) => ["latest-tamil-releases", "popular-tamil-movies", "popular-tamil-series", "tamil-dubbed"].includes(id)),
    animeCatalogIds: allCatalogIds.filter((id) => ["popular-anime", "popular-cartoons", "tamil-anime", "tamil-cartoons"].includes(id)),
  });

  const providerSectionsHtml = groups
    .map(
      (g) => `
      <section class="card">
        <div class="section-head">
          <h2>${escapeHtml(g.title)}</h2>
          <div class="section-actions">
            <button type="button" class="mini-btn" data-group-toggle="${escapeHtml(g.key)}" data-mode="all">All</button>
            <button type="button" class="mini-btn" data-group-toggle="${escapeHtml(g.key)}" data-mode="none">None</button>
          </div>
        </div>
        <div class="grid" data-group="${escapeHtml(g.key)}">
          ${g.items
            .map((p) => {
              const b = PROVIDER_BADGES[p.id] || { tag: "Stream", lang: "Multi" };
              const checked = selP.has(p.id) ? "checked" : "";
              const sup = p.supportedTypes || [];
              const hasMovie = sup.includes("movie");
              const hasTv = sup.includes("tv");
              const types = hasMovie && hasTv ? "Movies & Series" : hasTv ? "Series" : "Movies";
              return `
              <label class="toggle-card ${checked ? "active" : ""}">
                <input type="checkbox" name="provider" value="${escapeHtml(p.id)}" ${checked} />
                <div class="info">
                  <div class="title-row">
                    <span class="name">${escapeHtml(p.name)}</span>
                    <span class="badge">${escapeHtml(b.tag)}</span>
                  </div>
                  <div class="meta">${escapeHtml(b.lang)} · ${escapeHtml(types)}</div>
                </div>
                <span class="switch" aria-hidden="true"></span>
              </label>`;
            })
            .join("")}
        </div>
      </section>`
    )
    .join("");

  const catalogSectionHtml = `
    <section class="card">
      <div class="section-head">
        <h2>📚 Home &amp; Discover Catalogs (${catalogs.length})</h2>
        <div class="section-actions">
          <button type="button" class="mini-btn" data-cat-toggle="all">All</button>
          <button type="button" class="mini-btn" data-cat-toggle="none">None</button>
        </div>
      </div>
      <div class="grid">
        ${catalogs
          .map((c) => {
            const checked = selC.has(c.id) ? "checked" : "";
            const typeBadge = c.type === "series" ? "Series" : "Movie";
            return `
            <label class="toggle-card ${checked ? "active" : ""}">
              <input type="checkbox" name="catalog" value="${escapeHtml(c.id)}" ${checked} />
              <div class="info">
                <div class="title-row">
                  <span class="name">${escapeHtml(c.name)}</span>
                  <span class="badge">${typeBadge}</span>
                </div>
                <div class="meta">${escapeHtml(c.id)}</div>
              </div>
              <span class="switch" aria-hidden="true"></span>
            </label>`;
          })
          .join("")}
      </div>
    </section>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Configure · Tamil Nuvio Addon</title>
<link rel="icon" type="image/png" href="/logo.png" />
<style>
  :root {
    --bg: #0b0d12;
    --surface: #131722;
    --surface2: #1a2030;
    --border: #262e42;
    --text: #eef2ff;
    --muted: #94a3b8;
    --accent: #7c5cff;
    --accent-soft: rgba(124, 92, 255, 0.16);
    --cyan: #38bdf8;
    --green: #22c55e;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
    background: radial-gradient(circle at top right, #1b1736 0%, var(--bg) 45%);
    color: var(--text);
    line-height: 1.45;
    padding-bottom: 185px;
  }
  .wrap { max-width: 900px; margin: 0 auto; padding: 28px 16px 24px; }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo {
    width: 48px; height: 48px; border-radius: 12px; overflow: hidden;
    box-shadow: 0 8px 24px rgba(124, 92, 255, 0.35);
    flex-shrink: 0;
  }
  .logo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .sub { color: var(--muted); font-size: 13px; margin-top: 2px; }
  .pill-ver {
    background: var(--surface2); border: 1px solid var(--border);
    color: var(--cyan); padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;
  }
  .presets {
    display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px;
  }
  .preset-btn {
    background: var(--surface); border: 1px solid var(--border); color: var(--text);
    padding: 8px 13px; border-radius: 999px; font-size: 13px; font-weight: 600;
    cursor: pointer; transition: 0.15s ease;
  }
  .preset-btn:hover { border-color: var(--accent); background: var(--accent-soft); }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 16px;
    margin-bottom: 16px;
  }
  .section-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    margin-bottom: 12px;
  }
  h2 { margin: 0; font-size: 15px; font-weight: 700; }
  .section-actions { display: flex; gap: 6px; }
  .mini-btn {
    background: var(--surface2); border: 1px solid var(--border); color: var(--muted);
    padding: 4px 10px; border-radius: 8px; font-size: 12px; cursor: pointer;
  }
  .mini-btn:hover { color: var(--text); border-color: var(--accent); }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 10px;
  }
  .toggle-card {
    position: relative;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    background: var(--surface2);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 11px 12px;
    cursor: pointer;
    transition: border-color 0.15s ease, background 0.15s ease;
    user-select: none;
  }
  .toggle-card input { position: absolute; opacity: 0; pointer-events: none; }
  .toggle-card.active {
    border-color: rgba(124, 92, 255, 0.75);
    background: linear-gradient(180deg, rgba(124, 92, 255, 0.14), rgba(26, 32, 48, 0.95));
  }
  .info { min-width: 0; flex: 1; }
  .title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .name { font-weight: 600; font-size: 14px; }
  .badge {
    font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: 6px;
    background: rgba(56, 189, 248, 0.14); color: var(--cyan); white-space: nowrap;
  }
  .meta { font-size: 12px; color: var(--muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .switch {
    width: 38px; height: 22px; border-radius: 999px; background: #334155;
    position: relative; flex-shrink: 0; transition: background 0.15s ease;
  }
  .switch::after {
    content: ""; position: absolute; top: 3px; left: 3px;
    width: 16px; height: 16px; border-radius: 50%; background: #fff;
    transition: transform 0.15s ease;
  }
  .toggle-card.active .switch { background: var(--accent); }
  .toggle-card.active .switch::after { transform: translateX(16px); }

  .dock {
    position: fixed; left: 0; right: 0; bottom: 0;
    background: rgba(11, 13, 18, 0.94);
    backdrop-filter: blur(14px);
    border-top: 1px solid var(--border);
    padding: 12px 16px;
    z-index: 20;
  }
  .dock-inner { max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; }
  .dock-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .count { font-size: 13px; color: var(--muted); }
  .count strong { color: var(--text); }
  .url-box {
    width: 100%; background: var(--surface); border: 1px solid var(--border); color: var(--cyan);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    padding: 9px 11px; border-radius: 10px; outline: none;
  }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .btn {
    flex: 1 1 140px;
    padding: 10px 12px; border-radius: 10px; font-size: 14px; font-weight: 700;
    border: none; cursor: pointer; text-align: center; text-decoration: none;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
    transition: transform 0.1s ease, opacity 0.15s ease;
  }
  .btn:active { transform: scale(0.98); }
  .btn-primary { background: linear-gradient(135deg, #7c5cff, #5b8cff); color: #fff; }
  .btn-stremio { background: rgba(124, 92, 255, 0.18); border: 1px solid rgba(124, 92, 255, 0.55); color: var(--text); }
  .btn-secondary { background: var(--surface2); border: 1px solid var(--border); color: var(--text); }
  .btn-secondary.copied { border-color: var(--green); color: var(--green); }
  .hint-toast {
    display: none; font-size: 12px; color: var(--cyan);
    background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.35);
    border-radius: 8px; padding: 7px 10px;
  }
  .warn { color: #fbbf24; font-size: 12px; display: none; }
  .footer-meta { text-align: center; color: var(--muted); font-size: 12px; margin-top: 10px; }
  .footer-meta a { color: var(--cyan); text-decoration: none; }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <div class="logo"><img src="/logo.png" alt="Tamil Nuvio" /></div>
        <div>
          <h1>Tamil Nuvio · Configure</h1>
          <div class="sub">4K, DV/HDR &amp; Dolby Atmos stream details — pick the websites &amp; catalogs you want, then copy or install.</div>
        </div>
      </div>
      <span class="pill-ver">v${escapeHtml(version)} · Configurable</span>
    </header>

    <div class="presets">
      <button type="button" class="preset-btn" data-preset="all">✨ Select All</button>
      <button type="button" class="preset-btn" data-preset="movies">🎥 Tamil Movies Only</button>
      <button type="button" class="preset-btn" data-preset="anime">🍥 Anime &amp; Cartoons Only</button>
      <button type="button" class="preset-btn" data-preset="fast">⚡ Fast Tamil Only</button>
      <button type="button" class="preset-btn" data-preset="none">🚫 Clear All</button>
    </div>

    ${providerSectionsHtml}
    ${catalogSectionHtml}

    <div class="footer-meta">
      Active providers: ${providers.length} · Cached entries: ${cacheCount} · <a href="/health">/health</a> · <a href="https://github.com/acenxn/tamil-nuvio-provider" target="_blank" rel="noopener">GitHub</a>
    </div>
  </div>

  <div class="dock">
    <div class="dock-inner">
      <div class="dock-top">
        <div class="count" id="summary"></div>
        <div class="warn" id="warn">Select at least 1 website or catalog</div>
      </div>
      <div class="hint-toast" id="hintToast" role="status"></div>
      <input class="url-box" id="manifestUrl" type="text" readonly />
      <div class="actions">
        <a class="btn btn-primary" id="installNuvioBtn" href="#">🚀 Install in Nuvio</a>
        <a class="btn btn-stremio" id="installStremioBtn" href="#">🎬 Install in Stremio</a>
        <a class="btn btn-secondary" id="installWebBtn" href="#" target="_blank" rel="noopener">🌐 Stremio Web</a>
        <button type="button" class="btn btn-secondary" id="copyBtn">📋 Copy URL</button>
      </div>
    </div>
  </div>

<script>
(function() {
  const CFG = ${clientState};
  const pBoxes = Array.from(document.querySelectorAll('input[name="provider"]'));
  const cBoxes = Array.from(document.querySelectorAll('input[name="catalog"]'));
  const urlInput = document.getElementById("manifestUrl");
  const copyBtn = document.getElementById("copyBtn");
  const installNuvioBtn = document.getElementById("installNuvioBtn");
  const installStremioBtn = document.getElementById("installStremioBtn");
  const installWebBtn = document.getElementById("installWebBtn");
  const hintToast = document.getElementById("hintToast");
  const summaryEl = document.getElementById("summary");
  const warnEl = document.getElementById("warn");
  let hintTimer = null;

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
  }

  function setLinkDisabled(el, disabled) {
    el.style.opacity = disabled ? "0.45" : "1";
    el.style.pointerEvents = disabled ? "none" : "auto";
    el.setAttribute("aria-disabled", disabled ? "true" : "false");
  }

  function updateUI() {
    pBoxes.forEach((b) => b.closest(".toggle-card").classList.toggle("active", b.checked));
    cBoxes.forEach((b) => b.closest(".toggle-card").classList.toggle("active", b.checked));

    const selP = pBoxes.filter((b) => b.checked).map((b) => b.value);
    const selC = cBoxes.filter((b) => b.checked).map((b) => b.value);

    const allPSelected = selP.length === CFG.allProviderIds.length;
    const allCSelected = selC.length === CFG.allCatalogIds.length;

    let manifestUrl;
    if (allPSelected && allCSelected) {
      manifestUrl = CFG.baseUrl + "/manifest.json";
    } else {
      const token = "c-" + toBase64Url(JSON.stringify({ p: selP, c: selC }));
      manifestUrl = CFG.baseUrl + "/" + token + "/manifest.json";
    }

    urlInput.value = manifestUrl;
    const nuvioUrl = manifestUrl.replace(/^https?:\\/\\//i, "nuvio://");
    const stremioUrl = manifestUrl.replace(/^https?:\\/\\//i, "stremio://");
    const webUrl = "https://web.stremio.com/#/addons?addon=" + encodeURIComponent(manifestUrl);

    installNuvioBtn.href = nuvioUrl;
    installStremioBtn.href = stremioUrl;
    installWebBtn.href = webUrl;
    summaryEl.innerHTML = "<strong>" + selP.length + "</strong> / " + CFG.allProviderIds.length +
      " websites · <strong>" + selC.length + "</strong> / " + CFG.allCatalogIds.length + " catalogs";

    const empty = selP.length === 0 && selC.length === 0;
    warnEl.style.display = empty ? "block" : "none";
    setLinkDisabled(installNuvioBtn, empty);
    setLinkDisabled(installStremioBtn, empty);
    setLinkDisabled(installWebBtn, empty);
  }

  function applySelection(pIds, cIds) {
    const pSet = new Set(pIds);
    const cSet = new Set(cIds);
    pBoxes.forEach((b) => { b.checked = pSet.has(b.value); });
    cBoxes.forEach((b) => { b.checked = cSet.has(b.value); });
    updateUI();
  }

  async function copyManifest() {
    try {
      await navigator.clipboard.writeText(urlInput.value);
      return true;
    } catch (_) {
      try {
        urlInput.select();
        return document.execCommand("copy");
      } catch (_) {
        return false;
      }
    }
  }

  function showHint(msg) {
    hintToast.textContent = msg;
    hintToast.style.display = "block";
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintToast.style.display = "none";
    }, 7000);
  }

  function attachAppLaunchFallback(el, appName) {
    el.addEventListener("click", () => {
      if (el.getAttribute("aria-disabled") === "true") return;
      let launched = false;
      const onLeave = () => { launched = true; };
      const onVis = () => { if (document.hidden) launched = true; };
      window.addEventListener("blur", onLeave);
      document.addEventListener("visibilitychange", onVis);
      setTimeout(() => {
        window.removeEventListener("blur", onLeave);
        document.removeEventListener("visibilitychange", onVis);
        if (!launched) {
          copyManifest().then(() => {
            showHint("No " + appName + " desktop handler detected — Manifest URL copied! Paste it in " + appName + " → Addons, or use Stremio Web.");
          });
        }
      }, 1200);
    });
  }

  pBoxes.forEach((b) => b.addEventListener("change", updateUI));
  cBoxes.forEach((b) => b.addEventListener("change", updateUI));

  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-preset");
      if (mode === "all") applySelection(CFG.allProviderIds, CFG.allCatalogIds);
      else if (mode === "movies") applySelection(CFG.movieProviderIds, CFG.movieCatalogIds);
      else if (mode === "anime") applySelection(CFG.animeProviderIds, CFG.animeCatalogIds);
      else if (mode === "fast") applySelection(CFG.fastTamilIds, CFG.movieCatalogIds);
      else if (mode === "none") applySelection([], []);
    });
  });

  document.querySelectorAll("[data-group-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-group-toggle");
      const on = btn.getAttribute("data-mode") === "all";
      document.querySelectorAll('[data-group="' + key + '"] input[name="provider"]').forEach((b) => {
        b.checked = on;
      });
      updateUI();
    });
  });

  document.querySelectorAll("[data-cat-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const on = btn.getAttribute("data-cat-toggle") === "all";
      cBoxes.forEach((b) => { b.checked = on; });
      updateUI();
    });
  });

  attachAppLaunchFallback(installNuvioBtn, "Nuvio");
  attachAppLaunchFallback(installStremioBtn, "Stremio");

  copyBtn.addEventListener("click", async () => {
    await copyManifest();
    copyBtn.textContent = "✅ Copied!";
    copyBtn.classList.add("copied");
    setTimeout(() => {
      copyBtn.textContent = "📋 Copy URL";
      copyBtn.classList.remove("copied");
    }, 1800);
  });

  urlInput.addEventListener("click", () => urlInput.select());
  updateUI();
})();
</script>
</body>
</html>`;
}

module.exports = {
  encodeConfig,
  decodeConfig,
  renderConfigureHtml,
};
