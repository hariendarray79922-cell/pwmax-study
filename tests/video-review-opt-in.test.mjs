import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("Watch only requests opt-in review with explicit videoReview=1 URL switch", () => {
  const entries = watch.match(/if \(new URLSearchParams\(window\.location\.search\)\.get\('videoReview'\) === '1'\) qs\.set\('review', '1'\);/g) || [];
  assert.equal(entries.length, 2, "both initial media probe and selected container request must forward review");
  assert.match(watch, /\/api\/get-video-url/);
  assert.doesNotMatch(watch, /console\.log\(.*videoPayload\.data\.url/);
});
