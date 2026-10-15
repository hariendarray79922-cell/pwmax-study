import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("DASH diagnostic is opt-in and sent in both Watch fetch routes", () => {
  const seen = watch.match(/if \((?:requestedContainer|container) === 'DASH' && search\.get\('dashProbe'\) === '1'\) qs\.set\('dashProbe', '1'\)/g) || [];
  assert.equal(seen.length, 2);
  const preflight = watch.slice(watch.indexOf("async function identifyVideoSource()"), watch.indexOf("void identifyVideoSource()"));
  const secondary = watch.slice(watch.indexOf("async function requestContainer("), watch.indexOf("async function preFetchUrl()"));
  assert.match(preflight, /requestedContainer === 'DASH'/);
  assert.match(secondary, /container === 'DASH'/);
});

test("Diagnostic cannot be enabled by HLS or a normal Watch request", () => {
  assert.match(watch, /playbackDeviceMode === 'DASH' &&/);
  assert.match(watch, /search\.get\('dashProbe'\) === '1' &&/);
  assert.match(watch, /videoPayload\?\.data\?\.mpdPreflight === 'skipped-worker-only'/);
  assert.match(watch, /if \(!dashProbeActive && videoPayload\.data\.hasClearKey/);
});

test("Official license metadata is HTTPS-only in diagnostic", () => {
  assert.match(watch, /new URL\(candidate\)\.protocol === 'https:'/);
  assert.match(watch, /servers: \{ 'com\.widevine\.alpha': officialLicenseUrl \}/);
  assert.doesNotMatch(watch, /manualPssh|manualKid|manualKey|pasteDrm/i);
});

test("Live HLS direct-mode flag and URL preservation remain enabled", () => {
  assert.match(watch, /qs\.set\('liveMode', '1'\)/);
  assert.match(watch, /if \(!permittedByOwner\) return raw/);
});
