import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const publisher = readFileSync(new URL("../components/approvedSponsorFrame.ts", import.meta.url), "utf8");
const slot = readFileSync(new URL("../components/QuietSponsoredSlot.tsx", import.meta.url), "utf8");

test("Uses existing publisher creative scripts without popunders or redirect tricks", () => {
  for (const id of [
    "c29342bd2847c3cb172a07f38d3dbdf8",
    "5e2c2c9e460fce17ed8914acfb5f31ee",
    "481fd4124c430b4324ee4d2d83175202",
    "18/4c/d0/184cd05ac2fc78fadb6da614916bdbb9.js",
  ]) assert.ok(publisher.includes(id), id);
  assert.match(publisher, /Record<ApprovedFormat, string>/);
  assert.doesNotMatch(publisher, /POPUNDER_SRC|location\.assign|window\.open|document\.write/);
});

test("Each visible gallery unit runs in an isolated iframe once", () => {
  assert.match(slot, /srcDoc=\{sourceMode === "direct" \? approvedSponsorFrame\(format as ApprovedFormat\) : undefined\}/);
  assert.match(slot, /sandbox="allow-scripts"/);
  assert.doesNotMatch(slot, /allow-same-origin|allow-popups|allow-top-navigation/);
  assert.match(slot, /if \(!isGallery \|\| ageBand !== "adult" \|\| hidden \|\| !holder\.current\) return/);
  assert.match(slot, /mountedSlides\.includes\(index\)/);
  assert.match(slot, /setMountedSlides\(previous => Array\.from\(new Set\(\[\.\.\.previous, \.\.\.indexes\]\)\)\)/);
});

test("Approved gallery positions make no promise of five paid impressions", () => {
  const gallery = slot.match(/const CONTACT_DONATE_SLIDES: Slide\[\] = \[([^]*?)\];/);
  assert.ok(gallery);
  assert.equal((gallery[1].match(/format: /g) || []).length, 2);
  assert.doesNotMatch(gallery[1], /format: "(?:banner|mobile)"/);
  assert.match(slot, /Valid paid impressions depend on advertiser fill and network validation/);
  assert.doesNotMatch(slot, /location\.reload|document\.write/);
});
