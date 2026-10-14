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

test("batches page uses one optional five-slide sponsored carousel", () => {
  assert.match(batches, /<QuietSponsoredSlot placement="batches" variant="slider"\s*\/>/);
  assert.doesNotMatch(batches, /<BannerSlider|tryStaticBannerIndex|\/api\/banners|setBanners\(/);
});

test("Contact and Donate get one sponsor below primary support controls", () => {
  assert.equal((contact.match(/<QuietSponsoredSlot placement="contact"\s*\/>/g) || []).length, 1);
  assert.equal((donate.match(/<QuietSponsoredSlot placement="donate"\s*\/>/g) || []).length, 1);
  assert.ok(contact.indexOf('<QuietSponsoredSlot placement="contact"') > contact.indexOf("Contact on Telegram"));
  assert.ok(donate.indexOf('<QuietSponsoredSlot placement="donate"') > donate.indexOf("Contact on Telegram"));
});

test("sponsors load only if Admin ads are enabled and the placement is near viewport", () => {
  assert.match(slot, /fetch\("\/api\/access-config"/);
  assert.match(slot, /config\?\.ads\?\.enabled === true/);
  assert.match(slot, /if \(!enabled \|\| hidden\) return null/);
  assert.match(slot, /IntersectionObserver/);
  assert.match(slot, /FIRST_VIEW_DWELL_MS = 7000/);
  assert.match(slot, /sourceBySlide\[index\] \|\| "vps"/);
  assert.match(slot, /mounted && visible/);
  assert.match(slot, /loading=\{selectedSlide \? "eager" : "lazy"\}/);
  assert.match(slot, /approvedSponsorFrame\(format as ApprovedFormat\)/);
  assert.match(slot, /SPONSORED · OPTIONAL/);
  assert.match(slot, /sandbox=\{sourceMode === "direct" \? "allow-scripts" : "allow-scripts allow-same-origin"\}/);
  assert.doesNotMatch(slot, /allow-popups|window\.open|popunder|top-navigation|document\.write/);
});

test("no ad frames inside Study homepage, lecture player, or Get Key", () => {
  for (const source of [study, watch, key]) {
    assert.doesNotMatch(source, /QuietSponsoredSlot|studyelite-ads\/ad-|ads\.studyelite\.shop\/ad-|<iframe[^>]+Advertisement/);
  }
});

test("Get Key avoids duplicate tickets and automatically rechecks on returning to the tab", () => {
  assert.match(key, /stage === "waiting"/);
  assert.match(key, /openedTab\.current\.focus\(\)/);
  assert.match(key, /window\.addEventListener\("focus", onReturn\)/);
  assert.match(key, /checkAccess\(true\)/);
  assert.match(key, /SECURE \{hours\}-HOUR ACCESS/);
  assert.match(key, /target\.origin !== "https:\/\/studyelite\.shop"/);
});
