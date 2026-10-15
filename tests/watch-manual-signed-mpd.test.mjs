import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inspector = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");
const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("Manual signed URL field appears before Send and stays local until explicit user action", () => {
  const signedField = inspector.indexOf("3. Signed master.mpd URL (optional)");
  const button = inspector.indexOf("Send KID/PSSH to resolver (diagnostic only)");
  assert.ok(signedField > 0 && signedField < button);
  assert.match(inspector, /maxLength=\{6000\}/);
  assert.match(inspector, /const \[signedMpdUrl, setSignedMpdUrl\] = useState\(""\)/);
  assert.match(inspector, /"x-pwmax-manual-signed-url": enteredSignedMpd/);
  assert.match(inspector, /if \(response\.ok && diagnostic\?\.mode === "manual-input-diagnostic-only"/);
  assert.match(inspector, /diagnostic\?\.manualSignedUrlStatus === "valid-for-lecture"/);
  assert.match(inspector, /onReviewComplete\(enteredSignedMpd\)/);
  assert.doesNotMatch(inspector, /localStorage|sessionStorage|window\.location\.searchParams\.set\("signed/);
});

test("Device chooser securely retains URL in memory and only sends to authorized DASH request", () => {
  assert.match(watch, /const manualSignedMpdRef = useRef\(""\)/);
  assert.match(watch, /function onManualReviewComplete\(authorizedSignedMpd: string\)/);
  assert.match(watch, /manualSignedMpdRef\.current = authorizedSignedMpd/);
  assert.match(watch, /manualSignedMpdRef\.current = ""/);
  assert.match(watch, /container === 'DASH' && manualDeviceChoice === 'DASH'/);
  assert.match(watch, /qs\.set\('manualSignedPlayback', '1'\)/);
  assert.match(watch, /headers: \{ 'x-pwmax-manual-signed-url': signedMpdForThisLesson \}/);
  assert.doesNotMatch(watch, /qs\.set\('manualSignedUrl'/);
  assert.match(watch, /selectManualDevice\("DASH"\)/);
  assert.match(watch, /selectManualDevice\("HLS"\)/);
});

test("Only provider-issued CloudFront signed MPD URL is accepted locally", () => {
  assert.match(inspector, /candidate\.hostname\.endsWith\("\.cloudfront\.net"\)/);
  assert.match(inspector, /candidate\.searchParams\.get\("Signature"\)/);
  assert.match(inspector, /candidate\.searchParams\.get\("Key-Pair-Id"\)/);
  assert.match(inspector, /candidate\.searchParams\.get\("Policy"\)/);
  assert.match(inspector, /candidate\.searchParams\.get\("Expires"\)/);
});

test("PSSH/KID never become decryption keys and signed URL is not shown in results", () => {
  assert.match(inspector, /manualSignedUrlStatus/);
  assert.match(inspector, /setSignedMpdUrl\(""\)/);
  assert.doesNotMatch(inspector, /get-otp|clearKeys|navigator\.sendBeacon|console\.log\(signedMpdUrl/);
});
