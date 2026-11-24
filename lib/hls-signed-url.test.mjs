import test from "node:test";
import assert from "node:assert/strict";
import { ensureLiveEventStart, inheritCloudFrontAuthParams } from "./hls-signed-url.mjs";

const signedRoot =
  "https://cdn.example.test/live/index.m3u8?Policy=abc%2B123%3D&Signature=sig_456&Key-Pair-Id=K123";

test("adds the class start epoch only for explicitly permitted live web HLS", () => {
  const signedRoot =
    "https://cdn.example.test/live/index.m3u8?Policy=abc&Signature=sig_456&Key-Pair-Id=K123";
  const result = new URL(ensureLiveEventStart(signedRoot, 1793018700000, false, true));
  assert.equal(result.searchParams.get("start"), "1793018700");
  assert.equal(result.searchParams.get("Signature"), "sig_456");
  assert.equal(ensureLiveEventStart(signedRoot, 1793018700000), signedRoot);
});

test("does not replace an existing start epoch or mutate non-HLS URLs", () => {
  const existing = "https://cdn.example.test/live/index.m3u8?start=1793018700&Signature=sig_456";
  assert.equal(ensureLiveEventStart(existing, 1793019900000, false, true), existing);
  const mpd = "https://cdn.example.test/live/index.mpd?Signature=sig_456";
  assert.equal(ensureLiveEventStart(mpd, 1793018700000, false, true), mpd);
});

test("inherits CloudFront credentials onto a same-origin child playlist", () => {
  const result = new URL(inheritCloudFrontAuthParams(
    "https://cdn.example.test/live/index_6.m3u8",
    signedRoot
  ));
  assert.equal(result.pathname, "/live/index_6.m3u8");
  assert.equal(result.searchParams.get("Policy"), "abc+123=");
  assert.equal(result.searchParams.get("Signature"), "sig_456");
  assert.equal(result.searchParams.get("Key-Pair-Id"), "K123");
});

test("preserves child query params while inheriting signed credentials", () => {
  const result = new URL(inheritCloudFrontAuthParams(
    "https://cdn.example.test/live/chunk.m4s?part=7",
    signedRoot
  ));
  assert.equal(result.searchParams.get("part"), "7");
  assert.equal(result.searchParams.get("Signature"), "sig_456");
});

test("does not leak credentials to a different CDN origin", () => {
  const child = "https://other.example.test/live/index_6.m3u8";
  assert.equal(inheritCloudFrontAuthParams(child, signedRoot), child);
});

test("does not overwrite a child's own signature", () => {
  const child = "https://cdn.example.test/live/index_6.m3u8?Signature=childSig";
  const result = new URL(inheritCloudFrontAuthParams(child, signedRoot));
  assert.equal(result.searchParams.get("Signature"), "childSig");
  assert.equal(result.searchParams.get("Key-Pair-Id"), "K123");
});

test("does nothing when the root URL is not CloudFront-signed", () => {
  const child = "https://cdn.example.test/live/index_6.m3u8";
  assert.equal(
    inheritCloudFrontAuthParams(child, "https://cdn.example.test/live/index.m3u8?token=abc"),
    child
  );
});

test("recorded same-directory policy signs child manifest and segment", () => {
  for (const path of ["/live/index_1.m3u8", "/live/seg_001.m4s", "/live/enc.key"]) {
    const child = "https://cdn.example.test" + path;
    const url = new URL(inheritCloudFrontAuthParams(child, signedRoot, true));
    assert.equal(url.searchParams.get("Signature"), "sig_456");
    assert.equal(url.searchParams.get("Key-Pair-Id"), "K123");
  }
});

test("recorded same-directory policy does not leak signing to other lecture folders", () => {
  const outside = [
    "https://cdn.example.test/another-lecture/segment.m4s",
    "https://cdn.example.test/live2/segment.m4s",
    "https://different-cdn.example.test/live/segment.m4s"
  ];
  for (const uri of outside) {
    assert.equal(inheritCloudFrontAuthParams(uri, signedRoot, true), uri);
  }
});

test("existing live policy retains same-origin inheritance for compatible provider paths", () => {
  const child = "https://cdn.example.test/secondary-playlist/index.m3u8";
  const result = new URL(inheritCloudFrontAuthParams(child, signedRoot));
  assert.equal(result.searchParams.get("Signature"), "sig_456");
});
