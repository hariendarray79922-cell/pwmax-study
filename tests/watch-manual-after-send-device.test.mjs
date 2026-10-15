import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const inspector = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");

test("Only a successful redacted resolver review opens the device chooser", () => {
  assert.match(inspector, /response\.ok && diagnostic\?\.mode === "manual-input-diagnostic-only"/);
  assert.match(inspector, /diagnostic\?\.kidFormat === "valid"/);
  assert.match(inspector, /diagnostic\?\.psshFormat === "valid-base64-shape"/);
  assert.match(inspector, /body\?\.data\?\.mpdPreflight === "skipped-worker-only"/);
  assert.match(inspector, /onReviewComplete\(enteredSignedMpd\)/);
  assert.match(watch, /manualMpdFlow && manualDeviceChoice === null && <ManualMpdInspector/);
  assert.doesNotMatch(inspector, /get-otp|clearKeys|player\.load|decryptVideo\(/i);
});

test("Manual completion enters a pending choice and does not inject user values", () => {
  assert.match(watch, /const \[manualDeviceChoice, setManualDeviceChoice\]/);
  assert.match(watch, /function onManualReviewComplete\(authorizedSignedMpd: string\) \{/);
  assert.match(watch, /setVideoPayload\(null\);\s*setError\(""\);\s*setPlaybackDeviceMode\('pending'\);\s*setManualDeviceChoice\('pending'\)/);
  assert.match(watch, /onReviewComplete=\{onManualReviewComplete\}/);
  assert.match(watch, /manualDeviceChoice === 'pending' \? 'Manual review complete/);
});

test("DASH and HLS buttons select the requested device via a fresh authorized fetch", () => {
  assert.match(watch, /selectManualDevice\("DASH"\)/);
  assert.match(watch, /selectManualDevice\("HLS"\)/);
  assert.match(watch, /function selectManualDevice\(mode: 'DASH' \| 'HLS'\)/);
  assert.match(watch, /manualDeviceChoice === 'DASH' \|\| manualDeviceChoice === 'HLS'/);
  assert.match(watch, /const order: Array<'DASH' \| 'HLS'>/);
  assert.match(watch, /manualDeviceChoice === 'DASH'\)\) \{\s*qs\.set\('dashProbe', '1'\)/);
  assert.match(watch, /playbackKind === 'live' && container === 'HLS'\) qs\.set\('liveMode', '1'\)/);
  assert.match(watch, /fetch\(\x60\/api\/get-video-url\?\$\{qs\.toString\(\)\}\x60/);
});

test("Manual state blocks background HLS auto-selection and recorded normal flow is preserved", () => {
  assert.match(watch, /playbackKind !== 'live' \|\| manualMpdFlow \|\| manualDeviceChoice !== null/);
  assert.match(watch, /manualDeviceChoice !== null \|\| params\.sourceUrl/);
  assert.match(watch, /manualDeviceChoice === 'pending'\) return/);
  assert.match(watch, /manualDeviceChoice === null && !manualMpdFlow && playbackKind === 'recorded'/);
  assert.match(watch, /setManualDeviceChoice\(null\)/);
  assert.doesNotMatch(watch, /manualKid:|manualPssh:|clearKeys:\s*\[\.\.\.manual/);
});
