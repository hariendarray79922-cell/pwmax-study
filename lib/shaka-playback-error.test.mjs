import test from "node:test";
import assert from "node:assert/strict";
import { describeShakaPlaybackError } from "./shaka-playback-error.mjs";

test("HLS 401 identifies authorization instead of suggesting CORS bypass", () => {
  const error = { code: 1001, data: ["https://api.example.test/get-hls-key?secret=never-print", 401] };
  const text = describeShakaPlaybackError(error, "HLS");
  assert.match(text, /HLS.*authentication failed.*401/i);
  assert.doesNotMatch(text, /secret|never-print|api\.example/i);
});

test("HLS 403 reports provider denial and avoids leaking the requested URL", () => {
  const text = describeShakaPlaybackError({
    detail: { code: 1001, data: ["https://example.test/enc.key?Signature=hidden", 403] }
  }, "HLS");
  assert.match(text, /access was denied.*403/i);
  assert.doesNotMatch(text, /Signature|hidden|example\.test/);
});

test("DASH 401 also respects upstream authorization", () => {
  assert.match(describeShakaPlaybackError({ code: 1001, data: ["ignored", 401] }, "DASH"), /^Video authentication failed/);
});

test("HTTP errors and network failures are diagnosed without guessing", () => {
  assert.equal(describeShakaPlaybackError({ code: 1001, data: ["ignored", 502] }, "HLS"), "Stream request failed (HTTP 502).");
  assert.match(describeShakaPlaybackError({ code: 1002, data: ["signed-URL"] }, "HLS"), /Shaka 1002/);
  assert.equal(describeShakaPlaybackError({ code: 9999, data: ["ignored", 401] }, "HLS"), null);
});
