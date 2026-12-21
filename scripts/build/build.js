// Transpiles src/providers/*.js -> providers/*.js (ES2016, no optional chaining / async-await)
// because Nuvio's JS runtime (Hermes) cannot parse newer syntax.
const { buildSync } = require("esbuild");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const dir = path.join(root, "src", "providers");
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
  buildSync({
    entryPoints: [path.join(dir, f)],
    outfile: path.join(root, "providers", f),
    target: "es2016", format: "cjs", platform: "neutral", logLevel: "warning",
  });
  console.log("built", f);
}
