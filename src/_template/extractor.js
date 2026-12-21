/**
 * Extractor Logic
 * Parses HTML/JSON to find playable video streams.
 */

import cheerio from "cheerio-without-node-native";
import { fetchText, getTmdbDetails, HEADERS } from "./http.js";

/**
 * @returns {Promise<Array<{name: string, title: string, url: string, quality: string, headers?: object, provider: string}>>}
 */
export async function extractStreams(tmdbId, mediaType, season, episode) {
  // 1. Resolve the title from TMDB
  // const details = await getTmdbDetails(tmdbId, mediaType);
  // const title = details.title || details.name;

  // 2. Search the site and fetch the watch page
  // const html = await fetchText(`https://example.com/?s=${encodeURIComponent(title)}`);

  // 3. Parse with Cheerio
  // const $ = cheerio.load(html);
  // const videoUrl = $("video source").attr("src");

  // 4. Return only direct, playable streams (m3u8 / mp4 / mkv), never embed pages
  // if (videoUrl) {
  //   return [{
  //     name: "Template",
  //     title: "1080p Stream",
  //     url: videoUrl,
  //     quality: "1080p",
  //     headers: HEADERS,
  //     provider: "template",
  //   }];
  // }

  return [];
}
