import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const inspector = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");

test("manualMpd mode is explicit and blocks normal modal until Send succeeds", () => {
  assert.match(watch, /const manualMpdFlow = search\.get\("manualMpd"\) === "1" && !params\.sourceUrl/);
  assert.match(watch, /const manualWaitingForReview = manualMpdFlow &&/);
  assert.match(watch, /manualDeviceChoice === null \|\| manualDeviceChoice === 'pending'/);
  assert.match(watch, /manualDeviceChoice === null && !manualMpdFlow && playbackKind === 'recorded'/);
  assert.match(watch, /manualDeviceChoice === 'pending'/);
});

test("manual mode prevents initial authorized media fetch and Shaka bootstrap", () => {
  assert.match(watch, /if \(manualMpdFlow \|\| manualDeviceChoice !== null \|\| params\.sourceUrl/);
  assert.match(watch, /if \(manualWaitingForReview \|\| !params\.parentId \|\| !params\.childId/);
  assert.match(watch, /if \(manualWaitingForReview \|\| playbackDeviceMode === 'pending' \|\| !videoPayload\) return/);
  assert.match(watch, /if \(playbackKind !== 'live' \|\| manualMpdFlow \|\| manualDeviceChoice !== null/);
  assert.match(watch, /\{!manualWaitingForReview && !isYoutubeVideo &&/);
});

test("Send button is visible above optional MPD upload and outside collapsed details", () => {
  const firstField = inspector.indexOf("<strong>1. KID");
  const secondField = inspector.indexOf("<strong>2. PSSH");
  const sendButton = inspector.indexOf("Send KID/PSSH to resolver (diagnostic only)");
  const optional = inspector.indexOf("<summary");
  assert.ok(firstField >= 0 && firstField < secondField);
  assert.ok(secondField < sendButton && sendButton < optional);
  assert.match(inspector, /<details /);
  assert.match(inspector, /sendManualForResolverReview/);
  assert.match(inspector, /onReviewComplete\(enteredSignedMpd\)/);
  assert.match(inspector, /zIndex: 2147483000/);
  assert.match(inspector, /Use KID \+ PSSH from uploaded MPD/);
  assert.match(inspector, /aria-modal="true"/);
});

test("device modal triggers only on successful manual Send and uses fresh entitled media requests", () => {
  assert.match(inspector, /response\.ok && diagnostic\?\.mode === "manual-input-diagnostic-only"/);
  assert.match(watch, /onReviewComplete=\{onManualReviewComplete\}/);
  assert.match(watch, /selectManualDevice\("DASH"\)/);
  assert.match(watch, /selectManualDevice\("HLS"\)/);
  assert.match(watch, /const order: Array<'DASH' \| 'HLS'>/);
  assert.match(watch, /manualDeviceChoice === 'DASH' \|\| manualDeviceChoice === 'HLS'/);
  assert.match(watch, /fetch\(\x60\/api\/get-video-url\?\$\{qs\.toString\(\)\}\x60/);
});

test("normal Watch without manualMpd remains selectable and unchanged", () => {
  assert.match(watch, /manualDeviceChoice === null && !manualMpdFlow && playbackKind === 'recorded'/);
  assert.match(watch, /manualMpdFlow && manualDeviceChoice === null && <ManualMpdInspector/);
  assert.doesNotMatch(watch, /manualPssh:\s*|manualKid:\s*|clearKeys:\s*\[\.\.\.manual/);
});
