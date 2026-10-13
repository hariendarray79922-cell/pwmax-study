import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const study = readFileSync(new URL("../app/study/page.tsx", import.meta.url), "utf8");
const ads = readFileSync(new URL("../components/StudyVpsAds.tsx", import.meta.url), "utf8");

test("exactly five real ad opportunities appear only on study homepage", () => {
  assert.match(study, /import StudyVpsAds from/);
  assert.equal((study.match(/<StudyVpsAds area=/g) || []).length, 2);
  const slotNames = [...ads.matchAll(/"(banner-top|banner-inline|native-one|native-two|mobile)"/g)].map(x=>x[1]);
  assert.deepEqual(new Set(slotNames), new Set(["banner-top","banner-inline","native-one","native-two","mobile"]));
  assert.match(ads, /stage-data.pwmax.live\/v1\/study-ads/);
  assert.doesNotMatch(ads, /pwmax.live\/api\/settings\/ads/);
  assert.doesNotMatch(ads, /pwmax.live\/api\/access/);
});

test("ads don't synthesize views or block study when unavailable", () => {
  assert.match(ads, /IntersectionObserver/);
  assert.match(ads, /entry.isIntersecting/);
  assert.match(ads, /sandbox="allow-scripts allow-same-origin/);
  assert.match(ads, /if \(!enabled\) return null/);
  assert.match(ads, /Never delay or block study on ad outages/);
  assert.doesNotMatch(ads, /(?:adImpression|trackImpression|refreshAds|location.reload|setInterval)/);
});
