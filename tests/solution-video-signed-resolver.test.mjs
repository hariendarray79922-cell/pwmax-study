import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
const assessment=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");

test("solution video with stable media IDs goes through normal authorized DASH resolver",()=>{
 assert.match(assessment,/watch\.set\("parentId", stableParentId\)/);
 assert.match(assessment,/watch\.set\("childId", stableChildId\)/);
 assert.match(assessment,/\^\[a-f0-9\]\{24\}\$/i);
 assert.match(watch,/s\(search\.get\("source"\)\) === "test-solution"/);
 assert.match(watch,/sourceUrl: \(/);
 assert.match(watch,/\.mpd/);
 assert.match(watch,/fetch\(`\/api\/get-video-url\?/);
 assert.match(watch,/credentials: 'include'/);
});

test("YouTube or a solution lacking trusted stable media IDs keeps existing direct player path",()=>{
 assert.match(watch,/\) \? "" : s\(search\.get\("sourceUrl"\)\)/);
 assert.match(watch,/const direct = directWatchUrl\(params\.sourceUrl\)/);
 assert.match(watch,/direct\.youtube/);
 assert.doesNotMatch(assessment,/watch\.set\("parentId", testId\)/);
});
