import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { awardAssessmentXp, flushXpQueue, pendingWatchXp, readXpSnapshot,
  recordActivePlayback, syncXpSnapshot, XP_SYNC_INTERVAL_MS } from "../lib/pwmax-xp.ts";

const oldWindow=globalThis.window, oldNavigator=globalThis.navigator;
const oldFetch=globalThis.fetch, oldNow=Date.now, oldCustom=globalThis.CustomEvent;
const rows=new Map();
let calls=[];
function bootstrap() {
  rows.clear();calls=[];
  globalThis.window={localStorage:{
    getItem:(k)=>rows.get(k)??null,
    setItem:(k,v)=>rows.set(k,String(v)),
    removeItem:k=>rows.delete(k),clear:()=>rows.clear()
  },dispatchEvent:()=>{},addEventListener:()=>{},removeEventListener:()=>{}};
  globalThis.navigator={onLine:true};
  globalThis.CustomEvent=class {constructor(type,options){this.type=type;this.detail=options?.detail}};
  Date.now=()=>1_900_000_000_000;
  globalThis.fetch=async()=>{calls.push("unexpected");throw Error("Should not request Worker before 3 days")};
}
test.after(()=>{
  globalThis.window=oldWindow;
  globalThis.navigator=oldNavigator;
  globalThis.fetch=oldFetch;
  globalThis.CustomEvent=oldCustom;
  Date.now=oldNow;
});
test("2 XP after 60 active video seconds; no XP for partial minute and no immediate Worker calls",()=>{
  bootstrap();
  syncXpSnapshot(10);
  for(let i=0;i<9;i++)assert.equal(recordActivePlayback("video:batch:class",6,60),0);
  assert.equal(readXpSnapshot().total,10);
  assert.equal(recordActivePlayback("video:batch:class",6,60),2);
  assert.equal(readXpSnapshot().total,12);
  assert.equal(pendingWatchXp(),2);
  assert.equal(calls.length,0);
});
test("verified first Test/DPP correct answers earn 3 XP each locally, no POST",async()=>{
  bootstrap();
  syncXpSnapshot(100);
  const result=await awardAssessmentXp({contentType:"test",contentId:"NEET_TEST_1",
    results:[{questionId:"Q1",correct:true},{questionId:"Q2",correct:true},{questionId:"Q3",correct:false}]});
  assert.equal(result.awarded,6);
  assert.equal(result.totalXp,106);
  assert.equal(calls.length,0);
  const again=await awardAssessmentXp({contentType:"test",contentId:"NEET_TEST_1",
    results:[{questionId:"Q1",correct:true},{questionId:"Q2",correct:false}]});
  assert.equal(again.awarded,1); // Preserve server's lower reattempt XP policy.
  const dpp=await awardAssessmentXp({contentType:"dpp",contentId:"NEET_TEST_1",
    results:[{questionId:"Q1",correct:true}]});
  assert.equal(dpp.awarded,3); // Exact kind scope prevents Test/DPP collisions.
  assert.equal(readXpSnapshot().total,110);
  assert.equal(await flushXpQueue(),0);
  assert.equal(calls.length,0);
});
test("72-hour checkpoint posts video and assessment in ONE Worker request; then no requests",async()=>{
  bootstrap();
  syncXpSnapshot(0);
  recordActivePlayback("video:a:b",60,120); // 6s accepted per call, intentionally incomplete
  for(let i=0;i<10;i++)recordActivePlayback("video:unique",6,120);
  await awardAssessmentXp({contentType:"dpp",contentId:"dpp-one",results:[{questionId:"Q1",correct:true}]});
  assert.equal(readXpSnapshot().total,5);
  assert.equal(await flushXpQueue(),0);
  assert.equal(calls.length,0);
  Date.now=()=>1_900_000_000_000+XP_SYNC_INTERVAL_MS+1;
  globalThis.fetch=async(url,opt)=>{
    calls.push({url,body:JSON.parse(opt.body)});
    return {ok:true,json:async()=>({success:true,totalXp:5,awarded:5})};
  };
  assert.equal(await flushXpQueue(),5);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,"/api/xp/award");
  assert.equal(calls[0].body.assessments.length,1);
  assert.equal(calls[0].body.watch.length,1);
  assert.equal(readXpSnapshot().total,5);
  assert.equal(await flushXpQueue(),0);
  assert.equal(calls.length,1);
});
test("server timeout preserves same idempotency requestId and XP until retry",async()=>{
  bootstrap();
  syncXpSnapshot(0);
  await awardAssessmentXp({contentType:"test",contentId:"t",results:[{questionId:"q",correct:true}]});
  Date.now=()=>1_900_000_000_000+XP_SYNC_INTERVAL_MS+1;
  let observed=[];
  globalThis.fetch=async(_,opt)=>{observed.push(JSON.parse(opt.body).requestId);throw Error("network failed");};
  assert.equal(await flushXpQueue(),0);
  assert.equal(readXpSnapshot().total,3);
  globalThis.fetch=async(_,opt)=>{
    observed.push(JSON.parse(opt.body).requestId);
    return {ok:true,json:async()=>({success:true,totalXp:3,awarded:3})};
  };
  assert.equal(await flushXpQueue(),3);
  assert.equal(observed.length,2);
  assert.equal(observed[0],observed[1]);
  assert.equal(readXpSnapshot().total,3);
});
test("watch page checks actual HTML video time; Test award only after verified preview",()=>{
  const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
  const tests=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  assert.match(watch,/recordActivePlayback\(contentId, elapsed, durationMinutes\)/);
  assert.match(watch,/document.visibilityState !== "visible"/);
  assert.match(watch,/video.paused \|\| video.ended \|\| video.seeking/);
  const verified=tests.indexOf("if (verified) {",tests.indexOf("const exactResult = resultSummary"));
  const award=tests.indexOf("await awardAssessmentXp(",verified);
  assert.ok(verified>=0&&award>verified);
});
