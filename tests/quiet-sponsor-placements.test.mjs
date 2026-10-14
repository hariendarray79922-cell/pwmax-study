import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const slot = read("../components/QuietSponsoredSlot.tsx");
const batches = read("../app/study/batches/page.tsx");
const contact = read("../app/contact/page.tsx");
const donate = read("../app/study/donate-batch/page.tsx");
const key = read("../app/key/page.tsx");
const watch = read("../app/watch/page.tsx");
const study = read("../app/study/page.tsx");

test("Batches has no sponsored banner carousel", () => {
  assert.doesNotMatch(batches, /QuietSponsoredSlot|<BannerSlider/);
});

test("Contact and Donate each show one safe sponsor gallery after support actions", () => {
  assert.equal((contact.match(/<QuietSponsoredSlot placement="contact" variant="gallery"\s*\/>/g) || []).length, 1);
  assert.equal((donate.match(/<QuietSponsoredSlot placement="donate" variant="gallery"\s*\/>/g) || []).length, 1);
  assert.ok(contact.indexOf('<QuietSponsoredSlot placement="contact"') > contact.indexOf("Contact on Telegram"));
  assert.ok(donate.indexOf('<QuietSponsoredSlot placement="donate"') > donate.indexOf("Contact on Telegram"));
  const gallery = slot.match(/const CONTACT_DONATE_SLIDES: Slide\[\] = \[([^]*?)\];/);
  assert.ok(gallery);
  assert.equal((gallery[1].match(/format:/g) || []).length, 2);
  assert.doesNotMatch(gallery[1], /format: "(?:banner|mobile)"/);
  assert.match(gallery[1], /format: "native"/);
  assert.match(gallery[1], /format: "social"/);
});

test("Only age-eligible, viewable positions request approved sponsor units once", () => {
  assert.match(slot, /ageBand !== "adult"/);
  assert.match(slot, /ageBand === "minor"/);
  assert.match(slot, /IntersectionObserver/);
  assert.match(slot, /rootMargin: "80px 0px"/);
  assert.match(slot, /mountedSlides\.includes\(index\)/);
  assert.match(slot, /mounted && \(isGallery \|\| visible\)/);
  assert.match(slot, /approvedSponsorFrame\(format as ApprovedFormat\)/);
  assert.match(slot, /sandbox="allow-scripts"/);
  assert.match(slot, /SPONSORED · OPTIONAL/);
  assert.doesNotMatch(slot, /allow-popups|window\.open|popunder|top-navigation|document\.write/);
});

test("Study, watch and Get Key remain free of sponsor iframe placements", () => {
  for (const source of [study, watch, key]) {
    assert.doesNotMatch(source, /QuietSponsoredSlot|studyelite-ads\/ad-|ads\.studyelite\.shop\/ad-|<iframe[^>]+Advertisement/);
  }
});
