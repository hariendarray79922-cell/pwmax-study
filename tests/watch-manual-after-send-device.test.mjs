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
  assert.match(inspector, /onReviewComplete\(\)/);
  assert.match(watch, /manualMpdFlow && manualDeviceChoice === null && <ManualMpdInspector/);
  assert.doesNotMatch(inspector, /get-otp|clearKeys|player\.load|decryptVideo\(/i);
});

test("Manual completion enters a pending choice and does not inject user values", () => {
  assert.match(watch, /const \[manualDeviceChoice, setManualDeviceChoice\]/);
  assert.match(watch, /function onManualReviewComplete\(\) \{/);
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

test("normal recorded HLS button invalidates old DASH probe and sends selected HLS request", () => {
  assert.match(watch, /function selectRecordedDevice\(mode: 'DASH' \| 'HLS'\)/);
  assert.match(watch, /if \(mode === 'HLS'\) signedDashProbeRef\.current = null/);
  assert.match(watch, /selectRecordedDevice\("HLS"\)/);
  assert.match(watch, /selectRecordedDevice\("DASH"\)/);
  assert.match(watch, /videoContainerType: container,/);
  assert.match(watch, /if \(container === 'DASH' && cached && cached\.key === mediaKey/);
  assert.match(watch, /fetch\(\x60\/api\/get-video-url\?\$\{qs\.toString\(\)\}\x60/);
});

test("recorded signed HLS child requests inherit CloudFront auth only on direct delivery", () => {
  assert.match(watch, /const signedDirectHlsRootUrl =\s*playbackDeviceMode === 'HLS' &&\s*videoPayload\?\.data\?\.deliveryMode === 'direct'/);
  assert.match(watch, /inheritCloudFrontAuthParams\(\s*uri, signedDirectHlsRootUrl, playbackKind === 'recorded'/);
  assert.match(watch, /playbackKind === 'live' && playbackDeviceMode === 'HLS'/);
});

test("recorded HLS requires actual m3u8 path rather than false HLS label on MPD", () => {
  assert.match(watch, /const genuineHls = \/\\.m3u8/);
  assert.match(watch, /playbackKind === 'live' && declared\.includes\('hls'\)/);
  assert.match(watch, /if \(payload\?\.success && rawUrl && \(container !== 'HLS' \|\| genuineHls\)\)/);
});
