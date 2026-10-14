import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const sponsor = read("../components/QuietSponsoredSlot.tsx");
const batches = read("../app/study/batches/page.tsx");
const contact = read("../app/contact/page.tsx");
const donate = read("../app/study/donate-batch/page.tsx");
const study = read("../app/study/page.tsx");
const key = read("../app/key/page.tsx");

test("Batches no longer renders the five-slide ad carousel", () => {
  assert.doesNotMatch(batches, /<QuietSponsoredSlot/);
});

test("Contact and Donate display approved naturally viewable ad positions, not forced impressions", () => {
  assert.match(contact, /<QuietSponsoredSlot placement="contact" variant="gallery"\s*\/>/);
  assert.match(donate, /<QuietSponsoredSlot placement="donate" variant="gallery"\s*\/>/);
  assert.match(sponsor, /data-ad-opportunities=\{isGallery \? CONTACT_DONATE_SLIDES\.length : undefined\}/);
  assert.match(sponsor, /CONTACT_DONATE_SLIDES/);
  assert.match(sponsor, /Off-screen iframes are not preloaded/);
  assert.match(sponsor, /Valid paid impressions depend on advertiser fill and network validation/);
  assert.match(sponsor, /rootMargin: "80px 0px"/);
});

test("18+ age choice is necessary and minors never load external sponsor content", () => {
  assert.match(sponsor, /type AgeBand = "adult" \| "minor" \| null/);
  assert.match(sponsor, /const \[ageBand, setAgeBand\] = useState<AgeBand>\(null\)/);
  assert.match(sponsor, /ageBand !== "adult"/);
  assert.match(sponsor, /ageBand === "minor"/);
  assert.match(sponsor, /I am 18 or older/);
  assert.match(sponsor, /Under 18/);
  assert.match(sponsor, /savedAt/);
  assert.match(sponsor, /AGE_TTL/);
  assert.match(sponsor, /sandbox="allow-scripts"/);
  assert.doesNotMatch(sponsor, /allow-popups|POPUNDER_SRC/);
});

test("The sponsored gallery does not block Study or Get Key", () => {
  assert.doesNotMatch(study, /QuietSponsoredSlot|stage-data\.pwmax\.live\/v1\/studyelite-ads/);
  assert.doesNotMatch(key, /QuietSponsoredSlot|stage-data\.pwmax\.live\/v1\/studyelite-ads/);
  assert.match(key, /\/api\/study-access\/verify/);
});
