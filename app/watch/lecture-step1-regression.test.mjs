import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const begin = watch.indexOf("// STEP 1 only: on lecture entry");
const end = watch.indexOf("const liveLeaderboardScopeRef", begin);
const step1 = begin >= 0 && end > begin ? watch.slice(begin, end) : "";

test("Step 1 remains an independent schedule-details metadata request", () => {
  assert.ok(step1, "Step 1 effect must remain present");
  assert.match(step1, /batchId:\s*parentId,\s*subjectId,\s*scheduleId:\s*childId/);
  assert.match(step1, /fetch\(`\/api\/lecture-step1-details\?\$\{query\.toString\(\)\}`/);
  assert.match(step1, /credentials:\s*"include",\s*cache:\s*"no-store"/);
  assert.match(step1, /const validId = \(value: string\) => \/\^\[a-f0-9\]\{24\}\$\/i\.test\(value\)/);
});

test("Step 1 does not expose or inject upstream credentials into player requests", () => {
  assert.doesNotMatch(step1, /(?:authorization|bearer|x-pw-api-token|penpencil-token)/i);
  assert.doesNotMatch(step1, /setVideoPayload|setPlaybackDeviceMode|requestContainer\(/);
  assert.match(step1, /Step 2 is not implemented/);
});

test("existing video resolver remains separate from Step 1", () => {
  assert.match(watch, /\/api\/get-video-url/);
  assert.match(watch, /const signedDirectHlsRootUrl/);
  assert.doesNotMatch(step1, /get-hls-key|enc\.key/);
});
