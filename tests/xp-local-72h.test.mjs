import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { awardAssessmentXp, fetchXpProfile, flushXpQueue, pendingWatchXp,
 readXpSnapshot, recordActivePlayback, syncXpSnapshot,
 logoutAndClearPwmax } from "../lib/pwmax-xp.ts";

const oldWindow=globalThis.window, oldFetch=globalThis.fetch, oldNow=Date.now;
const oldCustom=globalThis.CustomEvent, oldDocument=globalThis.document;
const rows=new Map();
let calls=[], redirected="";
function bootstrap() {
  rows.clear();calls=[];redirected="";
  const localStorage={
    getItem:k=>rows.get(k)??null,
    setItem:(k,v)=>rows.set(k,String(v)),
    removeItem:k=>rows.delete(k),clear:()=>rows.clear(),
    get length(){return rows.size},
    key:i=>Array.from(rows.keys())[i]??null
  };
  globalThis.window={
    localStorage,sessionStorage:{clear:()=>{}},location:{replace:x=>redirected=x},
    dispatchEvent:()=>{},addEventListener:()=>{},removeEventListener:()=>{}
  };
  globalThis.document={cookie:""};
  globalThis.CustomEvent=class {constructor(type,options){this.type=type;this.detail=options?.detail}};
  Date.now=()=>1_900_000_000_000;
  globalThis.fetch=async url=>{calls.push(String(url));throw Error("Unexpected XP network call")};
}
test.after(()=>{
 globalThis.window=oldWindow;globalThis.fetch=oldFetch;
 globalThis.CustomEvent=oldCustom;globalThis.document=oldDocument;Date.now=oldNow;
});
test("existing 72h XP migrates exactly once to permanent local total",()=>{
 bootstrap();
 rows.set("pwmax:xp:snapshot:v1",JSON.stringify({total:40,name:"Student"}));
 rows.set("pwmax:xp:watch-queue:v1",JSON.stringify([{id:"a",watch:{v:{minutes:2}}}]));
 rows.set("pwmax:xp:local-ledger:v2",JSON.stringify({v:2,history:{},
   assessments:[{localAward:3}]}));
 assert.equal(readXpSnapshot().total,47);
 assert.equal(rows.has("pwmax:xp:watch-queue:v1"),false);
 assert.equal(readXpSnapshot().total,47);
 assert.equal(JSON.parse(rows.get("pwmax:xp:local-ledger:v2")).assessments.length,0);
 assert.equal(calls.length,0);
});
test("2 XP for one full active video minute, persistent beyond 3 days; cap remains",()=>{
 bootstrap();syncXpSnapshot(10);
 for(let i=0;i<9;i++)assert.equal(recordActivePlayback("video:class",6,1),0);
 assert.equal(recordActivePlayback("video:class",6,1),2);
 assert.equal(readXpSnapshot().total,12);
 Date.now=()=>1_900_000_000_000+90*24*3600*1000;
 assert.equal(recordActivePlayback("video:class",6,1),0);
 assert.equal(readXpSnapshot().total,12);
 assert.equal(pendingWatchXp(),0);
 assert.equal(calls.length,0);
});
test("first verified Test/DPP earns 3 per correct, distinct repeat earns once, no POST",async()=>{
 bootstrap();syncXpSnapshot(100);
 const first=await awardAssessmentXp({contentType:"test",contentId:"test1",
  results:[{questionId:"Q1",correct:true},{questionId:"Q2",correct:true},{questionId:"Q3",correct:false}]});
 assert.equal(first.awarded,6);
 const repeat=await awardAssessmentXp({contentType:"test",contentId:"test1",
  results:[{questionId:"Q1",correct:true}]});
 assert.equal(repeat.awarded,1);
 const repeatAgain=await awardAssessmentXp({contentType:"test",contentId:"test1",
  results:[{questionId:"Q1",correct:true}]});
 assert.equal(repeatAgain.awarded,0);
 const dpp=await awardAssessmentXp({contentType:"dpp",contentId:"test1",
  results:[{questionId:"Q1",correct:true}]});
 assert.equal(dpp.awarded,3);
 assert.equal(readXpSnapshot().total,110);
 assert.equal(calls.length,0);
});
test("no timed or forced sync, no profile GET, even many months later",async()=>{
 bootstrap();
 syncXpSnapshot(0);
 await awardAssessmentXp({contentType:"test",contentId:"test",results:[{questionId:"q",correct:true}]});
 Date.now=()=>1_900_000_000_000+365*24*3600*1000;
 assert.equal(await flushXpQueue({force:true}),0);
 const profile=await fetchXpProfile();
 assert.equal(profile.snapshot.total,3);
 assert.equal(calls.length,0);
});
test("logout keeps device XP and caps but removes unrelated local data",async()=>{
 bootstrap();
 syncXpSnapshot(5,"Student");
 for(let i=0;i<10;i++)recordActivePlayback("video:one",6,120);
 rows.set("session-private-data","should-clear");
 globalThis.fetch=async url=>{calls.push(String(url));return {ok:true}};
 await logoutAndClearPwmax();
 assert.deepEqual(calls,["/api/auth/logout?next=/"]);
 assert.equal(readXpSnapshot().total,7);
 assert.equal(readXpSnapshot().name,"PW MAX User");
 assert.equal(rows.has("session-private-data"),false);
 assert.ok(rows.has("pwmax:xp:active-seconds:v1:video:one"));
 assert.ok(redirected.includes("/api/auth/logout"));
});
test("watch proof gating and verified test preview still required",()=>{
 const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
 const tests=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
 assert.match(watch,/recordActivePlayback\(contentId, elapsed, durationMinutes\)/);
 assert.match(watch,/document.visibilityState !== "visible"/);
 assert.match(watch,/video.paused \|\| video.ended \|\| video.seeking/);
 const verified=tests.indexOf("if (verified) {",tests.indexOf("const exactResult = resultSummary"));
 const award=tests.indexOf("await awardAssessmentXp(",verified);
 assert.ok(verified>=0&&award>verified);
});
