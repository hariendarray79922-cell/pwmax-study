import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const key=readFileSync(new URL("../app/key/page.tsx",import.meta.url),"utf8");
const proxy=readFileSync(new URL("../app/api/[...path]/route.ts",import.meta.url),"utf8");
const study=readFileSync(new URL("../app/study/page.tsx",import.meta.url),"utf8");

test("Study key page opens safe StudyElite verification in a new tab and rechecks on return",()=>{
 assert.match(key,/window.open\("about:blank", "_blank"\)/);
 assert.match(key,/\/api\/access\/start/);
 assert.match(key,/\/api\/study-access\/verify/);
 assert.match(key,/\/api\/access-config/);
 assert.match(key,/target.origin !== "https:\/\/studyelite.shop"/);
 assert.match(key,/target.pathname !== "\/access\/start"/);
 assert.match(key,/window.location.replace\(safeNext\(\)\)/);
 assert.match(key,/window.addEventListener\("focus", onReturn\)/);
 assert.match(key,/openedTab\.current\.focus\(\)/);
});
test("API proxy accepts only true Study same-origin launch and retains saved state cookies",()=>{
 assert.match(proxy,/browserOrigin !== "https:\/\/study.pwmax.live"/);
 assert.match(proxy,/headers.set\("origin", "https:\/\/pwmax.live"\)/);
 assert.match(proxy,/out.set\("cache-control", "no-store"\)/);
 assert.doesNotMatch(proxy,/localStorage/);
});
test("safe rollout does not lock Study pages or inject ads",()=>{
 assert.doesNotMatch(study,/StudyVpsAds/);
 assert.doesNotMatch(study,/study-vps-ad-slot/);
});
