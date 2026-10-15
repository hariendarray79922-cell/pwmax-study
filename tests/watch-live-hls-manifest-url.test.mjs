import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

const helper = watch.match(/function ensureLiveEventStart\(url: string, startMs: number, permittedByOwner = false\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(helper, "Live HLS manifest URL helper not found");
const jsHelper = helper.replace(
  "url: string, startMs: number, permittedByOwner = false",
  "url, startMs, permittedByOwner = false"
);
const ensureLiveEventStart = new Function("s", jsHelper + "\nreturn ensureLiveEventStart;")(
  (value) => String(value ?? "").trim()
);

const startMs = 1792060266000;

test("Proxy HLS manifest is not mutated on live without provider opt-in", () => {
  const proxy = "https://proxy.pwmax.live/stream/opaque-token/index.m3u8";
  assert.equal(ensureLiveEventStart(proxy, startMs), proxy);
  assert.equal(ensureLiveEventStart(proxy, startMs, false), proxy);
});

test("CloudFront-style signed manifest retains its exact query when not opted in", () => {
  const media = "https://licensed.example.org/index.m3u8?Policy=private&Signature=secret&Key-Pair-Id=id";
  assert.equal(ensureLiveEventStart(media, startMs), media);
});

test("Recorded and DASH URLs remain unchanged", () => {
  assert.equal(ensureLiveEventStart("https://media.example.org/live/master.mpd", startMs, true),
    "https://media.example.org/live/master.mpd");
  assert.equal(ensureLiveEventStart("https://media.example.org/master.m3u8", NaN, true),
    "https://media.example.org/master.m3u8");
});

test("Explicit owned stream manifest opt-in preserves intended start semantics", () => {
  const url = "https://licensed.example.org/live/index.m3u8";
  const expected = url + "?start=1792060266";
  assert.equal(ensureLiveEventStart(url, startMs, true), expected);
  assert.equal(ensureLiveEventStart(expected, startMs, true), expected);
});

test("Only backend-declared owned media can opt into query modification", () => {
  assert.match(watch, /videoPayload\?\.data\?\.ownedMedia === true/);
  assert.match(watch, /videoPayload\?\.data\?\.allowLiveManifestStart === true/);
  assert.match(watch, /ensureLiveEventStart\(proxyUrl, effectiveLiveStartMs, mayAppendOwnedHlsStart\)/);
  assert.match(watch, /ensureLiveEventStart\(u, effectiveLiveStartMs, mayAppendOwnedHlsStart\)/);
  assert.doesNotMatch(watch, /ensureLiveEventStart\(proxyUrl, effectiveLiveStartMs\)/);
});
