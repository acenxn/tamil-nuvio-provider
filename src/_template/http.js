/**
 * HTTP Utilities
 * Network requests and shared headers. Nuvio provides a global fetch().
 */

export const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  // Add "Referer" / "Origin" here if the site requires them.
};

const TMDB_KEY = "YOUR_TMDB_API_KEY";
// Some ISPs (e.g. Jio) block api.themoviedb.org, so try api.tmdb.org first.
const TMDB_HOSTS = ["https://api.tmdb.org/3", "https://api.themoviedb.org/3"];

/**
 * Fetch text content from a URL
 * @param {string} url
 * @param {object} options
 */
export async function fetchText(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return await response.text();
}

/**
 * Fetch JSON content from a URL
 * @param {string} url
 * @param {object} options
 */
export async function fetchJson(url, options = {}) {
  return JSON.parse(await fetchText(url, options));
}

/**
 * Look up TMDB details ("movie" or "tv") with host fallback.
 * @param {string} tmdbId
 * @param {string} mediaType
 */
export async function getTmdbDetails(tmdbId, mediaType) {
  const kind = mediaType === "tv" ? "tv" : "movie";
  let lastError;
  for (const host of TMDB_HOSTS) {
    try {
      return await fetchJson(`${host}/${kind}/${tmdbId}?api_key=${TMDB_KEY}`);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}
