import { loadAll, wordCount, lengthOf } from "./lib.mjs";
import { loadVideos } from "./video-content.mjs";
import { loadGamebooks, gamebookStats } from "./gamebook-content.mjs";

const { stories, articles, dict, errors } = loadAll();
const { videos, errors: videoErrors } = loadVideos();
errors.push(...videoErrors);
const { gamebooks, errors: gamebookErrors } = loadGamebooks();
errors.push(...gamebookErrors);
for (const t of [...stories, ...articles]) {
  if (!Array.isArray(t.paragraphs)) continue;
  const w = wordCount(t.paragraphs);
  console.log(`${t.type.padEnd(7)} ${t.level} ${t.genre.padEnd(9)} ${String(w).padStart(5)}w ${lengthOf(w).padEnd(6)} ${t.id}`);
}
console.log(`dictionary entries: ${Object.keys(dict).length}`);
for (const video of videos) {
  console.log(`video   ${video.level} ${video.durationSeconds}s ${Array.isArray(video.captions) ? video.captions.length : 0} captions ${video.id}`);
}
for (const g of gamebooks) {
  const st = gamebookStats(g);
  console.log(`gamebook ${g.level} ${g.genre.padEnd(9)} ${String(st.words).padStart(5)}w ${st.nodes} scenes ${Object.keys(st.endings).length} endings ${g.id}`);
}
if (errors.length) {
  console.log("\nERRORS:\n" + errors.map((e) => " - " + e).join("\n"));
  process.exit(1);
}
console.log("OK");
