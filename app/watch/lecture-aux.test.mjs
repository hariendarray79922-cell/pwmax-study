import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const runtime = readFileSync(new URL("../../components/PwmaxRuntime.tsx", import.meta.url), "utf8");

test("Watch uses only the playback resolver for application API calls", () => {
  const calls = [...watch.matchAll(/\bfetch\s*\(\s*([^,]+)/g)];
  assert.ok(calls.length > 0);
  for (const [, target] of calls) {
    assert.match(target, /^['"`]https:\/\/api-v2\.pwmax\.live\/api\/resolver\?/);
  }
  assert.doesNotMatch(watch, /WebSocket|EventSource|lecture-aux|live-reactions|live-poll|proxy-hls-key|resolver\/comments|testdpp-solution-video-url|ManualMpdInspector|study-vps-metadata/);
  assert.match(runtime, /if \(isWatch\) return;[\s\S]*fetch\(/);
});

test("recorded resources are bundled with playback and live polling stays off", () => {
  assert.match(watch, /applyResources\(rawJson\)/);
  assert.match(watch, /applyResources\(payload\)/);
  assert.match(watch, /if \(playbackKind !== "recorded"\) return;[\s\S]+setLecturePolls\(polls\)/);
  assert.match(watch, /<LecturePollPanel[\s\S]*live=\{false\}/);
});

test("Ask AI is available in both toolbars and opens a clean external URL", () => {
  assert.equal(watch.match(/\{askButton\}/g)?.length, 2);
  assert.match(watch, /navigator\.clipboard\.writeText\(aiPrompt\)/);
  assert.match(watch, /href="https:\/\/chatgpt\.com\/" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(watch, /chatgpt\.com\/\?/);
});
