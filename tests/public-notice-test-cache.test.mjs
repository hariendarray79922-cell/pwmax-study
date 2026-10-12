import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const study=readFileSync(new URL("../app/study/page.tsx",import.meta.url),"utf8");
const batch=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");

test("Announcement head/page 1 use stable shared URLs, no timestamp cache busters",()=>{
 const notificationUrls=study.split("\\n").filter(line=>line.includes("/api/batch-announcements?batchId="));
 const head=notificationUrls.find(line=>line.includes("&page=1&limit=1"));
 const page=notificationUrls.find(line=>line.includes("&page=1&limit=80"));
 assert.ok(head&&page,"notification head/page URLs found");
 assert.ok(!head[0].includes("_ts=")&&!page[0].includes("_ts="));
 assert.match(head[0],/page=1/);
 assert.match(page[0],/page=1/);
 const window=study.slice(study.indexOf("const refreshHead = async"),study.indexOf("const initialHeadTimer"));
 assert.match(window,/cache: "default"/);
 const popup=study.slice(study.indexOf("const cached = readStudyAnnouncementCache(cleanBatchId)"),study.indexOf("const items = fresh.length"));
 assert.match(popup,/cache: "default"/);
});

test("Test listing and other shared metadata use direct public API while private routes stay on existing origin",()=>{
 const match=batch.match(/const PUBLIC_CACHE_PATHS = new Set\(\[([\s\S]*?)\]\);/);
 assert.ok(match);
 assert.match(match[1],/\/api\/batch-tests/);
 assert.match(match[1],/\/api\/batch-subjects/);
 assert.match(match[1],/\/api\/batch-announcements/);
 for(const path of ["/api/gettestjson","/api/test-status","/api/dpp-status","/api/tracker","/api/auth","/api/get-video-url"]){
  assert.ok(!match[1].includes(path),"private route must stay outside public allowlist: "+path);
 }
 assert.match(batch,/cache: publicRequest \? "default" : "no-store"/);
});
