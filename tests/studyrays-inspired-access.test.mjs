import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const key=readFileSync(new URL("../app/key/page.tsx",import.meta.url),"utf8");

test("Study key page displays true configured duration, not fixed 24 hours",()=>{
 assert.match(key,/value\.ads\.keyTtlHours/);
 assert.match(key,/setHours\(/);
 assert.match(key,/Free study access for \{hours\} hours/);
 assert.match(key,/Complete \{steps\} reading steps/);
 assert.match(key,/How it works/);
 assert.match(key,/GET FREE ACCESS/);
 assert.match(key,/No ad clicks, purchases or Google searches are required|You never need to click ads, search Google/);
});
test("only server-approved StudyElite URL opens in a separate tab",()=>{
 assert.match(key,/window\.open\("about:blank", "_blank"\)/);
 assert.match(key,/target\.origin !== "https:\/\/studyelite\.shop"/);
 assert.match(key,/target\.pathname !== "\/access\/start"/);
 assert.match(key,/credentials: "include"/);
 assert.match(key,/fetch\("\/api\/access\/start"/);
 assert.match(key,/fetch\("\/api\/study-access\/verify"/);
 assert.match(key,/window\.location\.replace\(safeNext\(\)\)/);
 assert.doesNotMatch(key,/localStorage|trackImpression|adImpression/);
});
test("failed key verification cannot grant access or create a new session",()=>{
 assert.match(key,/disabled=\{busy \|\| stage === "checking" \|\| stage === "failed"\}/);
 assert.match(key,/stage === "failed" \? <button/);
 assert.match(key,/r\.status !== 401/);
 assert.match(key,/body\?\.valid === true/);
});