import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const start = source.indexOf("const mayRenewMedia =");
const end = source.indexOf("// Preserve the exact media URL returned by the authorized resolver.",start);
assert.ok(start > 0 && end > start, "renewal block missing");
const renewal = source.slice(start,end);

test("autorenewal requests same lecture, mode and fresh reqTime with session cookies", () => {
  assert.match(renewal,/fetch\('https:\/\/api-v2\.pwmax\.live\/api\/resolver\?'\s*\+\s*qs\.toString\(\)/);
  assert.match(renewal,/videoContainerType: playbackDeviceMode/);
  assert.match(renewal,/batchId: params.parentId/);
  assert.match(renewal,/subjectId: params.subjectId/);
  assert.match(renewal,/scheduleId: effectiveScheduleId/);
  assert.match(source,/const effectiveScheduleId = resolvedScheduleId \|\| params\.childId/);
  assert.match(renewal,/signal: mediaRenewalAbort\.signal/);
  assert.match(renewal,/reqTime: String\(Date.now\(\)\)/);
  assert.match(renewal,/playbackKind === 'live'/);
  assert.match(renewal,/credentials: 'include'/);
  assert.match(renewal,/cache: 'no-store'/);
  assert.match(renewal,/msUntilRenewal\(currentExpiryMs\)/);
});

test("refresh changes only authorization and never restarts or seeks Shaka", () => {
  assert.doesNotMatch(renewal,/(?:setVideoPayload|player\.load|destroyPlayer|video\.currentTime|\.seek\()/);
  assert.match(source,/rewriteMediaRequestForRenewal\(/);
  assert.match(source,/previousMediaRoots\.push\(nextRoot\)/);
  assert.match(source,/await player\.load\(proxyUrl\);[\s\S]{0,80}scheduleMediaRenewal\(\)/);
  assert.match(source,/mediaRenewalAbort\?\.abort\(\)/);
});

test("access and session rejection stop automatic retries", () => {
  assert.match(renewal,/\[401, 403, 429\]\.includes\(response.status\)/);
  assert.match(renewal,/renewalStopped = true/);
  assert.doesNotMatch(renewal,/Signature=|Key-Pair-Id=|Policy=/);
});
