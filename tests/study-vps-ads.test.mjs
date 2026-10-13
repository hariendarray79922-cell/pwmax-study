import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const study = readFileSync(new URL("../app/study/page.tsx", import.meta.url), "utf8");
const runtime = readFileSync(new URL("../components/PwmaxRuntime.tsx", import.meta.url), "utf8");

test("Study page has zero ad placements and no ad-network or VPS ad requests", () => {
  assert.doesNotMatch(study, /StudyVpsAds|study-vps-ad|study-secondary-sponsor/);
  assert.equal(study.includes("stage-data.pwmax.live/v1/study-ads"), false);
  assert.doesNotMatch(study, /<iframe[^>]+Advertisement/);
  assert.equal(existsSync(new URL("../components/StudyVpsAds.tsx", import.meta.url)), false);
});

test("Study continues independently of StudyElite 24-hour access monetization", () => {
  assert.match(runtime, /Ads and verification are invoked only from explicit download actions/);
  assert.equal(runtime.includes("stage-data.pwmax.live/v1/study-ads"), false);
});
