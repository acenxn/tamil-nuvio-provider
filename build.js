#!/usr/bin/env node

/**
 * Build script for tamil-nuvio-provider
 *
 * Builds each provider from src/<id>/index.js into a single file at providers/<id>.js
 * (the file Nuvio downloads). Output is ES2016 CommonJS because Nuvio's JS runtime
 * (Hermes) cannot parse newer syntax such as optional chaining or async/await.
 *
 * Usage:
 *   node build.js                # build all providers in src/
 *   node build.js tamilgun       # build only tamilgun
 *   node build.js --minify       # build all with minification
 *
 * Folders starting with "_" (e.g. src/_template) are skipped unless named explicitly.
 * A folder with a single index.js is transpiled as-is; a folder with several files
 * (index.js importing ./extractor.js, ./http.js, ...) is bundled into one file.
 */

const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const srcDir = path.join(__dirname, "src");
const outDir = path.join(__dirname, "providers");

// Modules the Nuvio app supplies at runtime - never bundle these.
const EXTERNAL_MODULES = [
  "cheerio-without-node-native",
  "react-native-cheerio",
  "cheerio",
  "crypto-js",
];

function getProvidersToBuild(args) {
  const named = args.filter((a) => !a.startsWith("-"));
  if (named.length > 0) return named;

  if (!fs.existsSync(srcDir)) {
    console.error("❌ src/ directory not found. Create provider folders in src/<id>/");
    process.exit(1);
  }
  return fs
    .readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => d.name)
    .sort();
}

async function buildProvider(id, options = {}) {
  const providerDir = path.join(srcDir, id);
  const entryPoint = path.join(providerDir, "index.js");
  const outFile = path.join(outDir, `${id}.js`);

  if (!fs.existsSync(entryPoint)) {
    console.warn(`⚠️  Skipping ${id}: no src/${id}/index.js found`);
    return false;
  }

  const jsFiles = fs.readdirSync(providerDir).filter((f) => f.endsWith(".js"));
  const entryCode = fs.readFileSync(entryPoint, "utf8");
  const multiFile = jsFiles.length > 1 || /require\s*\(\s*["']\.\.?\//.test(entryCode);

  try {
    await esbuild.build({
      entryPoints: [entryPoint],
      outfile: outFile,
      bundle: multiFile,
      external: multiFile ? EXTERNAL_MODULES : undefined,
      format: "cjs",
      platform: "neutral",
      target: "es2016",
      minify: Boolean(options.minify),
      sourcemap: false,
      logLevel: "warning",
    });

    const sizeKB = (fs.statSync(outFile).size / 1024).toFixed(1);
    const notes = [multiFile ? "bundled" : null, options.minify ? "minified" : null].filter(Boolean);
    console.log(`✅ ${id}.js (${sizeKB} KB)${notes.length ? ` (${notes.join(", ")})` : ""}`);
    return true;
  } catch (err) {
    console.error(`❌ Failed to build ${id}:`, err.message);
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const providers = getProvidersToBuild(args);
  const minify = args.includes("--minify");

  fs.mkdirSync(outDir, { recursive: true });
  console.log(`\n📦 Building ${providers.length} provider(s)${minify ? " (minified)" : ""}...\n`);

  let failed = 0;
  for (const id of providers) {
    if (!(await buildProvider(id, { minify }))) failed++;
  }

  if (failed) {
    console.error(`\n❌ ${failed} provider(s) failed to build\n`);
    process.exit(1);
  }
  console.log("\n✨ Build complete!\n");
}

main().catch((err) => {
  console.error("Build failed:", err);
  process.exit(1);
});
