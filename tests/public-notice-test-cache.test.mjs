import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const study=readFileSync(new URL("../app/study/page.tsx",import.meta.url),"utf8");
const batch=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");

test("Announcement head/page 1 use stable shared URLs, no timestamp cache busters",()=>{
 const notificationUrls=study.split("\n").filter(line=>line.includes("/api/batch-announcements?batchId="));
 const head=notificationUrls.find(line=>line.includes("&page=1&limit=1"));
 const page=notificationUrls.find(line=>line.includes("&page=1&limit=80"));
 assert.ok(head&&page,"notification head/page URLs found");
 assert.ok(!head.includes("_ts=")&&!page.includes("_ts="));
 assert.match(head,/page=1/);
 assert.match(page,/page=1/);
 const window=study.slice(study.indexOf("const refreshHead = async"),study.indexOf("const initialHeadTimer"));
 assert.match(window,/cache: "default"/);
 const popup=study.slice(study.indexOf("const cached = readStudyAnnouncementCache(cleanBatchId)"),study.indexOf("const items = fresh.length"));
 assert.match(popup,/cache: "default"/);
});

test("Only CORS-approved public metadata goes direct; Test list remains on proxy",()=>{
 const match=batch.match(/const PUBLIC_CACHE_PATHS = new Set\(\[([\s\S]*?)\]\);/);
 assert.ok(match);
 assert.doesNotMatch(match[1],/\/api\/batch-tests/);
 assert.match(match[1],/\/api\/batch-subjects/);
 assert.match(match[1],/\/api\/batch-announcements/);
 for(const path of ["/api/gettestjson","/api/test-status","/api/dpp-status","/api/tracker","/api/auth","/api/get-video-url"]){
  assert.ok(!match[1].includes(path),"private route must stay outside public allowlist: "+path);
 }
 assert.match(batch,/cache: publicRequest \? "default" : "no-store"/);
});


test("Test Series is intentionally Coming Soon without any external iframe",()=>{
 const source=readFileSync(new URL("../app/study/test-series/page.tsx",import.meta.url),"utf8");
 const placeholder=readFileSync(new URL("../components/FeatureComingSoon.tsx",import.meta.url),"utf8");
 assert.match(source,/FeatureComingSoon/);
 assert.match(source,/title="Test Series"/);
 assert.doesNotMatch(source,/<iframe|test\.pwthor\.live/);
 assert.match(placeholder,/Coming Soon/);
 assert.match(placeholder,/href="\/study"/);
});
