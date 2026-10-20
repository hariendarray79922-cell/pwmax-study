import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
const assessment=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");

test("Solution video uses exact question and verified Review proxy, never guessed lecture ID",()=>{
 assert.match(watch,/\/api\/testdpp-solution-video-url\?/);
 assert.match(watch,/x-pwmax-review-proof/);
 assert.match(watch,/proxy\.pwmax\.live\/stream\//);
 assert.match(assessment,/questionId: question\.id/);
 assert.match(watch,/sourceUrl: s\(search\.get\("sourceUrl"\)\)/);
});

test("Normal lectures retain signed video resolver in its own unconditional React effect",()=>{
 assert.match(watch,/useEffect\(\(\) => \{\s*if \(params\.sourceUrl\) return;/);
 assert.match(watch,/fetch\(`\/api\/get-video-url\?/);
 assert.match(watch,/credentials: 'include'/);
 assert.match(watch,/const direct = directWatchUrl\(params\.sourceUrl\)/);
});
