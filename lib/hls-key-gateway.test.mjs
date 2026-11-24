import test from "node:test";
import assert from "node:assert/strict";
import { rewriteProviderHlsKeyUri } from "./hls-key-gateway.mjs";

const ctx = {
  origin: "https://study.pwmax.live",
  batchId: "6779346f920e596fe7f0e247",
  scheduleId: "6b00607ce491ddd4a87198dd"
};
const keyUri = "https://api.penpencil.co/v1/videos/get-hls-key?videoKey=300f1f85-49de-426e-90bf-fef84a0888b1&key=enc.key";

test("authorized gateway routing only changes exact HLS key URLs", () => {
  const result = rewriteProviderHlsKeyUri(keyUri, ctx);
  const u = new URL(result);
  assert.equal(u.origin, "https://study.pwmax.live");
  assert.equal(u.pathname, "/api/hls-key");
  assert.equal(u.searchParams.get("batchId"), ctx.batchId);
  assert.equal(u.searchParams.get("scheduleId"), ctx.scheduleId);
  assert.equal(u.searchParams.get("key"), "enc.key");
  assert.equal(u.searchParams.get("videoKey"), "300f1f85-49de-426e-90bf-fef84a0888b1");
  assert.equal(u.searchParams.size, 4);
  assert.doesNotMatch(result, /authorization|bearer|token/i);
});

test("non-key HLS media and DASH media stay unchanged", () => {
  for (const uri of [
    "https://media.example/master.m3u8",
    "https://media.example/000.ts",
    "https://media.example/master.mpd",
    "https://api.penpencil.co/v1/videos/other?videoKey=300f1f85-49de-426e-90bf-fef84a0888b1",
    keyUri.replace("enc.key", "other.key")
  ]) assert.equal(rewriteProviderHlsKeyUri(uri, ctx), uri);
});

test("cross-domain and malformed inputs never get rewritten", () => {
  for (const uri of [
    keyUri.replace("api.penpencil.co", "api.penpencil.co.attacker.invalid"),
    keyUri.replace("https://", "http://"),
    keyUri.replace("300f1f85-49de-426e-90bf-fef84a0888b1", "invalid"),
    "/v1/videos/get-hls-key?key=enc.key",
  ]) assert.equal(rewriteProviderHlsKeyUri(uri, ctx), uri);
  assert.equal(rewriteProviderHlsKeyUri(keyUri, { ...ctx, batchId: "bad" }), keyUri);
  assert.equal(rewriteProviderHlsKeyUri(keyUri, { ...ctx, origin: "http://study.pwmax.live" }), keyUri);
});

test("never forwards provider query credentials or unknown parameters", () => {
  const u = new URL(keyUri);
  u.searchParams.set("Authorization", "do-not-forward");
  u.searchParams.set("Signature", "do-not-forward");
  const output = rewriteProviderHlsKeyUri(u.toString(), ctx);
  assert.ok(output.includes("/api/hls-key?"));
  assert.doesNotMatch(output, /do-not-forward|signature|authorization/i);
});
