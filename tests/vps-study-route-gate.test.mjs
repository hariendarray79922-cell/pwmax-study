import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const middleware = read("middleware.ts");
const key = read("app/key/page.tsx");
const verify = read("app/api/study-access/verify/route.ts");
const study = read("app/study/page.tsx");

test("sitewide route gate is disabled until VPS secret and smoke checks", () => {
 assert.match(middleware, /PWMAX_STUDY_GATE_ENABLED === "1"/);
 assert.match(middleware, /export async function middleware/);
 assert.match(middleware, /stage-data.pwmax.live\/v1\/study-access\/verify/);
 assert.match(middleware, /method: "POST"/);
 assert.match(middleware, /cache: "no-store"/);
 assert.match(middleware, /EXEMPT.test\(path\)/);
 assert.match(middleware, /ASSETS.test\(path\)/);
 assert.match(middleware, /destination|target.pathname = needsKey/);
 assert.match(middleware, /"\/key" : "\/access-unavailable"/);
 assert.match(middleware, /searchParams.set\("next"/);
 assert.doesNotMatch(middleware, /pwmax.live\/api\/access\/verify|localStorage/);
});
test("key verifies with VPS only and supports admin-configured hours",()=>{
 assert.match(key, /fetch\("\/api\/study-access\/verify"/);
 assert.match(key, /keyTtlHours/);
 assert.match(key, /window.open\("about:blank", "_blank"\)/);
 assert.match(key, /\/api\/access\/start/);
 assert.match(key, /target.origin !== "https:\/\/studyelite.shop"/);
 assert.match(key, /target.pathname !== "\/access\/start"/);
 assert.match(verify, /VPS_VERIFY/);
 assert.match(verify, /expiresAt/);
 assert.match(verify, /"Cache-Control":"private, no-store"/);
 assert.match(verify,/PWMAX_STUDY_GATE_ENABLED === "1"/);
 assert.match(verify,/VPS_VERIFY : "https:\/\/pwmax.live\/api\/access\/verify"/);
});
test("Study page has no injected ad slots or mandatory ad clicks",()=>{
 assert.doesNotMatch(study,/StudyVpsAds/);
 assert.doesNotMatch(middleware,/ads\.studyelite.shop|Google Drive/);
});
