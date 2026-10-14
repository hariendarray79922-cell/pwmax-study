import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sponsor = readFileSync(new URL("../components/QuietSponsoredSlot.tsx", import.meta.url), "utf8");
const batches = readFileSync(new URL("../app/study/batches/page.tsx", import.meta.url), "utf8");
const contact = readFileSync(new URL("../app/contact/page.tsx", import.meta.url), "utf8");
const donate = readFileSync(new URL("../app/study/donate-batch/page.tsx", import.meta.url), "utf8");
const study = readFileSync(new URL("../app/study/page.tsx", import.meta.url), "utf8");
const key = readFileSync(new URL("../app/key/page.tsx", import.meta.url), "utf8");

test("Batches renders a labelled, manual sponsor slider in the existing banner location", () => {
  assert.match(batches, /<QuietSponsoredSlot placement="batches" variant="slider" \/>/);
  assert.match(sponsor, /aria-roledescription="carousel"/);
  assert.match(sponsor, /aria-label="Previous sponsor"/);
  assert.match(sponsor, /aria-label="Next sponsor"/);
  assert.match(sponsor, /Show " \+ item.label/);
  assert.doesNotMatch(sponsor, /setInterval|location\.assign|window\.open/);
  assert.match(sponsor, /Display banner/);
  assert.match(sponsor, /Native sponsor/);
});

test("Age selection defaults closed and prevents under-18 ad-network requests", () => {
  assert.match(sponsor, /type AgeBand = "adult" \| "minor" \| null/);
  assert.match(sponsor, /const \[ageBand, setAgeBand\] = useState<AgeBand>\(null\)/);
  assert.match(sponsor, /ageBand !== "adult"/);
  assert.match(sponsor, /ageBand === "minor"/);
  assert.match(sponsor, /I am 18 or older/);
  assert.match(sponsor, /Under 18/);
  assert.match(sponsor, /savedAt/);
  assert.match(sponsor, /AGE_TTL/);
  assert.match(sponsor, /localStorage\.removeItem\(AGE_KEY\)/);
  assert.match(sponsor, /sandbox="allow-scripts allow-same-origin"/);
  assert.doesNotMatch(sponsor, /allow-popups|popunder|POPUNDER_SRC/);
});

test("Ads remain optional, lazy and controlled by the admin public switch", () => {
  assert.match(sponsor, /config\?\.ads\?\.enabled === true/);
  assert.match(sponsor, /IntersectionObserver/);
  assert.match(sponsor, /visible \? \(/);
  assert.match(sponsor, /SPONSORED · OPTIONAL/);
  assert.match(sponsor, /Hide this sponsor/);
  assert.match(sponsor, /Change age choice/);
  assert.match(sponsor, /VPS_BASE/);
  assert.match(sponsor, /FALLBACK_BASE/);
});

test("Contact and Donate retain one quiet slot, Study and Get Key keep the ad-free layout", () => {
  assert.match(contact, /<QuietSponsoredSlot placement="contact" \/>/);
  assert.match(donate, /<QuietSponsoredSlot placement="donate" \/>/);
  assert.doesNotMatch(study, /QuietSponsoredSlot|stage-data\.pwmax\.live\/v1\/studyelite-ads/);
  assert.doesNotMatch(key, /QuietSponsoredSlot|stage-data\.pwmax\.live\/v1\/studyelite-ads/);
  assert.match(key, /\/api\/study-access\/verify/);
  assert.match(key, /\/api\/access\/start/);
});
