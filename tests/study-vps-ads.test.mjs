import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const study=readFileSync(new URL("../app/study/page.tsx",import.meta.url),"utf8");
const sponsor=readFileSync(new URL("../components/StudyQuietSponsor.tsx",import.meta.url),"utf8");
const sponsorCSS=readFileSync(new URL("../components/StudyQuietSponsor.module.css",import.meta.url),"utf8");
const runtime=readFileSync(new URL("../components/PwmaxRuntime.tsx",import.meta.url),"utf8");
const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");

test("one optional sponsored unit appears after classes and before Community",()=>{
  assert.equal((study.match(/<StudyQuietSponsor\s*\/>/g)||[]).length,1);
  const ad=study.indexOf("<StudyQuietSponsor />");
  assert.ok(ad>study.indexOf("View All Subjects"));
  assert.ok(ad<study.indexOf("Join Our Community"));
  assert.match(study,/data-vps-study-ads="ready-v1"/);
  assert.doesNotMatch(watch,/StudyQuietSponsor|stage-data\.pwmax\.live\/v1\/studyelite-ads/);
});

test("sponsor is lazy, optional and controlled by existing admin setting",()=>{
  assert.match(sponsor,/fetch\("\/api\/access-config"/);
  assert.match(sponsor,/settings\?\.ads\?\.enabled === true/);
  assert.match(sponsor,/IntersectionObserver/);
  assert.match(sponsor,/loading="lazy"/);
  assert.match(sponsor,/Sponsored advertisement/);
  assert.match(sponsor,/sandbox="allow-scripts allow-same-origin"/);
  assert.doesNotMatch(sponsor,/allow-popups|allow-top-navigation|position:\s*fixed|postMessage\([^\n]+\*"/);
  assert.match(sponsor,/VPS_ORIGIN = "https:\/\/stage-data\.pwmax\.live"/);
  assert.match(sponsor,/FALLBACK_ORIGIN = "https:\/\/ads\.studyelite\.shop"/);
  assert.match(sponsor,/event\.source !== frameRef\.current\?\.contentWindow/);
  assert.match(sponsor,/event\.data\?\.type === "se-ad-ready"/);
  assert.match(sponsor,/delivery === "vps"\) \{/);
  assert.match(sponsor,/setDelivery\("unavailable"\)/);
});

test("only one non-sticky ad format appears, with small mobile banner",()=>{
  assert.match(sponsor,/format === "mobile" \? "ad-mobile\.html" : "ad-banner\.html"/);
  assert.match(sponsor,/max-width: 640px/);
  assert.match(sponsorCSS,/\.desktop\{[^}]*width:300px/);
  assert.match(sponsorCSS,/\.mobile\{[^}]*width:320px/);
  assert.doesNotMatch(sponsorCSS,/position:\s*(fixed|sticky)|z-index:\s*\d+/);
  assert.doesNotMatch(runtime,/ads\.studyelite\.shop|v1\/studyelite-ads/);
  assert.match(runtime,/No ads or verification are injected globally/);
});
