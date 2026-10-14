import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const publisher = readFileSync(new URL("../components/approvedSponsorFrame.ts", import.meta.url), "utf8");
const slot = readFileSync(new URL("../components/QuietSponsoredSlot.tsx", import.meta.url), "utf8");

test("uses only the four publisher creatives already approved in StudyElite", () => {
  for (const id of [
    "c29342bd2847c3cb172a07f38d3dbdf8",
    "5e2c2c9e460fce17ed8914acfb5f31ee",
    "481fd4124c430b4324ee4d2d83175202",
    "18/4c/d0/184cd05ac2fc78fadb6da614916bdbb9.js",
  ]) assert.ok(publisher.includes(id), id);
  assert.match(publisher, /Record<ApprovedFormat, string>/);
  assert.match(publisher, /<!doctype html>/);
  assert.doesNotMatch(publisher, /POPUNDER_SRC|location\.assign|window\.open|document\.write/);
});

test("active adult sponsor uses approved script document with origin isolation", () => {
  assert.match(slot, /srcDoc=\{sourceMode === "direct" \? approvedSponsorFrame\(format as ApprovedFormat\) : undefined\}/);
  assert.match(slot, /sandbox="allow-scripts"/);
  assert.doesNotMatch(slot, /allow-same-origin|allow-popups|allow-top-navigation/);
  assert.match(slot, /if \(!enabled \|\| ageBand !== "adult" \|\| !visible \|\| hidden\) return/);
  assert.match(slot, /mountedSlides\.includes\(index\)/);
  assert.match(slot, /VPS_BASE/);
  assert.match(slot, /FALLBACK_BASE/);
});

test("five-slide UI remains ad-honest and does not reload creatives on every timer tick", () => {
  assert.match(slot, /SLIDE_INTERVAL_MS = 1000/);
  assert.match(slot, /mountedSlides\.includes\(index\)/);
  assert.match(slot, /NOT A PAID AD/);
  assert.doesNotMatch(slot, /setInterval\([^]*?location\.reload/);
});
