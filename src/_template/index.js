/**
 * Template Provider
 * Main entry point. Copy src/_template to src/<id>/, then run `node build.js <id>`.
 */

import { extractStreams } from "./extractor.js";

/**
 * Main function called by Nuvio
 * @param {string} tmdbId - TMDB ID of the media
 * @param {string} mediaType - "movie" or "tv"
 * @param {number} season - Season number (for TV)
 * @param {number} episode - Episode number (for TV)
 * @returns {Promise<Array>} List of stream objects
 */
async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    console.log(`[Template] Request: ${mediaType} ${tmdbId} S:${season || "-"} E:${episode || "-"}`);
    return await extractStreams(tmdbId, mediaType, season, episode);
  } catch (error) {
    console.error(`[Template] Error: ${error.message}`);
    return [];
  }
}

module.exports = { getStreams };
