import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("Live HLS preflight explicitly requests direct transport from the resolver", () => {
  const begin = watch.indexOf("async function identifyVideoSource()");
  const end = watch.indexOf("void identifyVideoSource()", begin);
  assert.ok(begin > -1 && end > begin);
  const preflight = watch.slice(begin, end);
  assert.ok(preflight.includes("const requestedContainer = playbackKind === 'live' ? 'HLS' : 'DASH'"));
  assert.ok(preflight.includes("if (playbackKind === 'live' && requestedContainer === 'HLS') qs.set('liveMode', '1')"));
});

test("Live HLS selected-container fetch passes flag; recorded HLS never does", () => {
  const begin = watch.indexOf("async function requestContainer(");
  const end = watch.indexOf("async function preFetchUrl()", begin);
  assert.ok(begin > -1 && end > begin);
  const selected = watch.slice(begin, end);
  assert.ok(selected.includes("if (playbackKind === 'live' && container === 'HLS') qs.set('liveMode', '1')"));
  assert.equal((watch.match(/qs\.set\('liveMode', '1'\)/g) || []).length, 2);
});

test("Live direct media playback does not append start to third-party signed URLs", () => {
  assert.ok(watch.includes("if (!permittedByOwner) return raw;"));
  assert.ok(watch.includes("videoPayload?.data?.ownedMedia === true"));
  assert.ok(watch.includes("videoPayload?.data?.allowLiveManifestStart === true"));
  assert.ok(watch.includes("ensureLiveEventStart(proxyUrl, effectiveLiveStartMs, mayAppendOwnedHlsStart)"));
  assert.ok(watch.includes("ensureLiveEventStart(u, effectiveLiveStartMs, mayAppendOwnedHlsStart)"));
});

test("Existing access and official YouTube routes remain", () => {
  assert.ok(watch.includes("https://pwmax.live/key?next="));
  assert.ok(watch.includes("media.kind === 'youtube'"));
  assert.ok(watch.includes("new shaka.Player()"));
});
