// Checks every manifest entry points at an existing file that exports getStreams.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
let bad = 0;
for (const s of m.scrapers) {
  const f = path.join(root, s.filename);
  if (!fs.existsSync(f)) { console.error("MISSING", s.id, s.filename); bad++; continue; }
  try {
    const mod = require(f);
    if (typeof mod.getStreams !== "function") throw new Error("no getStreams export");
    console.log("OK", s.id);
  } catch (e) { console.error("FAIL", s.id, e.message); bad++; }
}

// Validate Stremio/Nuvio catalog addon manifest and catalog JSON files
const addonManifestPath = path.join(root, "addon", "manifest.json");
if (fs.existsSync(addonManifestPath)) {
  try {
    const am = JSON.parse(fs.readFileSync(addonManifestPath, "utf8"));
    if (!am.id || !am.name || !Array.isArray(am.catalogs)) {
      throw new Error("invalid addon/manifest.json structure");
    }
    for (const c of am.catalogs) {
      const cf = path.join(root, "addon", "catalog", c.type, `${c.id}.json`);
      if (!fs.existsSync(cf)) {
        console.error("MISSING CATALOG", c.type, c.id);
        bad++;
        continue;
      }
      const data = JSON.parse(fs.readFileSync(cf, "utf8"));
      if (!Array.isArray(data.metas)) {
        console.error("INVALID CATALOG", c.type, c.id, "metas is not an array");
        bad++;
        continue;
      }
      const allPages = [{ file: `${c.id}.json`, metas: data.metas }];
      const skipDir = path.join(root, "addon", "catalog", c.type, c.id);
      if (fs.existsSync(skipDir)) {
        const skipFiles = fs.readdirSync(skipDir).filter((f) => /^skip=\d+\.json$/.test(f)).sort();
        for (const sf of skipFiles) {
          const sp = JSON.parse(fs.readFileSync(path.join(skipDir, sf), "utf8"));
          if (!Array.isArray(sp.metas)) {
            console.error("INVALID CATALOG PAGE", c.type, c.id, sf, "metas is not an array");
            bad++;
            continue;
          }
          allPages.push({ file: `${c.id}/${sf}`, metas: sp.metas });
        }
      }
      let totalItems = 0;
      let badIds = 0;
      for (const page of allPages) {
        for (const item of page.metas) {
          totalItems++;
          if (!item || !/^tt\d+$/.test(String(item.id || ""))) {
            console.error("NON-IMDB CATALOG ID", c.type, c.id, page.file, item && item.id);
            badIds++;
            bad++;
          }
        }
      }
      if (!badIds) {
        console.log("OK catalog", `${c.type}/${c.id}`, `(${data.metas.length} on page 1, ${totalItems} total, 100% IMDb tt IDs)`);
      }
    }
  } catch (e) {
    console.error("FAIL addon/manifest.json", e.message);
    bad++;
  }
}

process.exit(bad ? 1 : 0);
