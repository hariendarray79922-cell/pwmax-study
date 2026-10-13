import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const study = readFileSync(new URL("../app/study/page.tsx", import.meta.url), "utf8");
const ads = readFileSync(new URL("../components/StudyVpsAds.tsx", import.meta.url), "utf8");
const runtime = readFileSync(new URL("../components/PwmaxRuntime.tsx", import.meta.url), "utf8");

test("Study home uses two secondary spots, with no ads injected into player or tests", () => {
  assert.match(study, /import StudyVpsAds from/);
  assert.equal((study.match(/<StudyVpsAds area=/g) || []).length, 2);
  assert.match(study, /<StudyVpsAds area="inline" \/>/);
  assert.match(study, /<StudyVpsAds area="footer" \/>/);
  assert.match(ads, /inline: "banner-top"/);
  assert.match(ads, /footer: "native-one"/);
  assert.doesNotMatch(ads, /"banner-inline"|"native-two"|"mobile"/);
  assert.match(ads, /stage-data.pwmax.live\/v1\/study-ads/);
  assert.doesNotMatch(ads, /pwmax.live\/api\/access/);
});
test("Study placements are lazy, dismissible and never force impressions", () => {
  assert.match(ads, /IntersectionObserver/);
  assert.match(ads, /entry.isIntersecting/);
  assert.match(ads, /loading="lazy"/);
  assert.match(ads, /Hide for this tab/);
  assert.match(ads, /sessionStorage.setItem\(DISMISSED_KEY/);
  assert.match(ads, /if \(!enabled \|\| dismissed\) return null/);
  assert.match(ads, /Never delay or block study on ad outages/);
  assert.doesNotMatch(ads, /(?:trackImpression|refreshAds|location.reload|setInterval)/);
  assert.match(runtime, /Ads and verification are invoked only from explicit download actions/);
});
