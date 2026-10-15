import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inspectManualMpd, compareManualDrmIdentifiers, MAX_MANUAL_MPD_CHARS } from "../lib/manual-mpd-inspector.mjs";

const mpd = `<?xml version="1.0"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"
  xmlns:cenc="urn:mpeg:cenc:2013" type="static">
  <Period>
    <AdaptationSet>
      <ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011"
        cenc:default_KID="01234567-89ab-cdef-0123-456789abcdef"/>
      <ContentProtection>
        <cenc:pssh>QUJDRA==</cenc:pssh>
      </ContentProtection>
      <BaseURL>video/</BaseURL>
      <SegmentTemplate media="seg-$Number$.m4s" initialization="init.mp4"/>
      <Representation id="v1"/>
      <Representation id="v2"/>
    </AdaptationSet>
  </Period>
</MPD>`;

test("Parses a local DASH MPD and identifies declared metadata", () => {
  const result = inspectManualMpd(mpd);
  assert.equal(result.ok, true);
  assert.equal(result.presentation, "static/recorded");
  assert.equal(result.periods, 1);
  assert.equal(result.adaptationSets, 1);
  assert.equal(result.representations, 2);
  assert.equal(result.contentProtections, 2);
  assert.equal(result.segmentTemplates, 1);
  assert.equal(result.baseUrlCount, 1);
  assert.equal(result.absoluteBaseUrlCount, 0);
  assert.equal(result.kidCount, 1);
  assert.equal(result.psshCount, 1);
  assert.deepEqual(result.pssh, ["QUJDRA=="]);
});

test("Manual KID/PSSH values are compared but not passed to a player", () => {
  const result = inspectManualMpd(mpd);
  assert.deepEqual(compareManualDrmIdentifiers(result,
    "0123456789ABCDEF0123456789ABCDEF", "QUJDRA=="),
    { kid: "matches", pssh: "matches" });
  assert.equal(compareManualDrmIdentifiers(result,
    "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF", "Rk9P").kid, "does-not-match");
});

test("Rejects unsupported HLS and potential XML entity expansion", () => {
  assert.equal(inspectManualMpd("#EXTM3U\n#EXT-X-VERSION:3").ok, false);
  assert.match(inspectManualMpd("<!DOCTYPE x [<!ENTITY foo 'bar'>]><MPD/>").message, /DOCTYPE/);
});

test("Limits pasted MPD size", () => {
  assert.equal(inspectManualMpd("<MPD>" + "x".repeat(MAX_MANUAL_MPD_CHARS) + "</MPD>").ok, false);
});

test("The UI is opt-in; manual diagnostic sends headers only after a click and cannot load DRM keys", () => {
  const component = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");
  const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
  assert.match(watch, /const manualMpdFlow = search\.get\("manualMpd"\) === "1"/);
  assert.match(watch, /manualMpdFlow && manualDeviceChoice === null && <ManualMpdInspector/);
  assert.match(watch, /onReviewComplete=\{onManualReviewComplete\}/);
  assert.match(component, /file\.text\(\)/);
  assert.match(component, /inspectManualMpd\(xml\)/);
  assert.match(component, /sendManualForResolverReview/);
  assert.match(component, /manualMetadata: "1"/);
  assert.match(component, /"x-pwmax-manual-kid": normalizedKid/);
  assert.match(component, /"x-pwmax-manual-pssh": normalizedPssh/);
  assert.doesNotMatch(component, /get-otp|clearKeys|localStorage|sessionStorage|navigator\.sendBeacon|player\.load/);
});
