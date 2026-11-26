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
process.exit(bad ? 1 : 0);
