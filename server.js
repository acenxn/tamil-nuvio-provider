#!/usr/bin/env node

/**
 * Local static server for testing this repo in Nuvio before pushing.
 *
 *   npm start                # serves the repo on port 3000
 *   PORT=8080 npm start
 *
 * In Nuvio -> Settings -> Local Scrapers, add http://<your-LAN-IP>:<port>/manifest.json
 * (the phone and this machine must be on the same network). The catalog addon is at
 * http://<your-LAN-IP>:<port>/addon/manifest.json.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;

// Only these public paths are served; everything else (src/, scripts/, node_modules/...) is hidden.
const PUBLIC = [/^\/manifest\.json$/, /^\/providers\/[^/]+\.js$/, /^\/addon\//, /^\/Assets\//, /^\/assets\//];

const MIME = {
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === "IPv4" && !iface.internal) out.push(iface.address);
    }
  }
  return out.length ? out : ["localhost"];
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (_) {
    res.writeHead(400); return res.end("Bad request");
  }
  if (urlPath === "/") urlPath = "/manifest.json";

  const filePath = path.join(ROOT, urlPath);
  if (!filePath.startsWith(ROOT + path.sep) || !PUBLIC.some((re) => re.test(urlPath))) {
    res.writeHead(404); return res.end("Not found");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : data);
    console.log(`${req.method} ${urlPath} 200`);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`\n🚀 Serving tamil-nuvio-provider on port ${PORT}\n`);
  for (const ip of lanAddresses()) {
    console.log(`   Providers: http://${ip}:${PORT}/manifest.json`);
    console.log(`   Catalogs:  http://${ip}:${PORT}/addon/manifest.json\n`);
  }
});
