// Usage: node scripts/test/test-provider.js <provider> <tmdbId> <movie|tv> [season] [episode]
// Example: node scripts/test/test-provider.js animesalt 31910 tv 1 1
const path = require("path");
const [name, tmdbId, type = "tv", season, episode] = process.argv.slice(2);
if (!name || !tmdbId) {
  console.error("Usage: node scripts/test/test-provider.js <provider> <tmdbId> <movie|tv> [season] [episode]");
  process.exit(1);
}
const { getStreams } = require(path.join(__dirname, "..", "..", "providers", name + ".js"));
getStreams(tmdbId, type, season && +season, episode && +episode)
  .then((s) => console.log(JSON.stringify(s, null, 2)))
  .catch((e) => { console.error(e); process.exit(1); });
