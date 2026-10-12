import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parsePublicNoticeHead,tryPublicNoticeHeadR2} from "../lib/public-notice-head-r2.ts";

const B="a".repeat(24), ID="b".repeat(24), HASH="c".repeat(64);
const valid=()=>({success:true,source:"pwmax-public-notice-head-r2-v1",batchId:B,
  kind:"notices-head",latestId:ID,count:1,meta:{version:1,hash:HASH}});
test("Public notice index contains no title, attachment, personal data or URLs",()=>{
 const x=parsePublicNoticeHead(valid(),B);
 assert.deepEqual(x,{batchId:B,latestId:ID});
 assert.equal(parsePublicNoticeHead({...valid(),batchId:"d".repeat(24)},B),null);
 assert.equal(parsePublicNoticeHead({...valid(),heading:"private classroom code"},B),null);
 assert.equal(parsePublicNoticeHead({...valid(),latestId:"invalid"},B),null);
 assert.equal(parsePublicNoticeHead({...valid(),meta:{version:1,hash:"broken"}},B),null);
});
test("Public R2 HIT bypasses API and VPS with no credentials; 404 safely returns null",async()=>{
 const original=globalThis.fetch;
 const calls=[];
 try{
  globalThis.fetch=async (url,options)=>{
    calls.push([url,options]);return {ok:true,json:async()=>valid()};
  };
  const x=await tryPublicNoticeHeadR2(B);
  assert.equal(x.latestId,ID);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],"https://stage-r2.pwmax.live/public/metadata/"+B+"/notices-head.json");
  assert.equal(calls[0][1].credentials,"omit");
  globalThis.fetch=async()=>({ok:false,status:404});
  assert.equal(await tryPublicNoticeHeadR2(B),null);
 }finally{globalThis.fetch=original;}
});
test("Study homepage retains old non-credentialed API fallback when R2 notice pointer is absent",()=>{
 const source=readFileSync(new URL("../app/study/page.tsx",import.meta.url),"utf8");
 const start=source.indexOf("const refreshHead = async");
 const end=source.indexOf("const initialHeadTimer",start);
 const window=source.slice(start,end);
 assert.match(window,/tryPublicNoticeHeadR2\(batchId\)/);
 assert.match(window,/\/api\/batch-announcements\?batchId=/);
 assert.match(window,/credentials: "omit"/);
});
