// Production-safe READ ONLY smoke suite. No logins, test start/resume/submit,
// student data mutation, video/watch, media streaming or background load testing.
import { writeFileSync } from "node:fs";
const SITE="https://study.pwmax.live";
const API="https://pwmax.live";
const R2="https://stage-r2.pwmax.live";
const B="6779346f920e596fe7f0e247";
const S="69bebcb933cb41ec09dfcc85";
const T="69ccc6b5a01f2569524bfa61";
const TEST="6ac9e534702cc20972fdf6b4";
const rows=[];
let errors=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(url,opts={}){
  let last;
  for(let attempt=0;attempt<2;attempt++){
    try {
      const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(24000),headers:{Accept:"application/json, text/html, */*",...(opts.headers||{})},...opts});
      const body=await res.text();
      return {res,body, json:()=>{try{return JSON.parse(body)}catch{return null}}};
    }catch(e){last=e;await sleep(450)}
  }
  throw last;
}
async function check(name,fn,{optional=false}={}){
  const started=Date.now();
  try{
    const details=await fn();
    rows.push({name,result:"PASS",durationMs:Date.now()-started,...details});
    console.log("NONVIDEO_PASS "+JSON.stringify(rows.at(-1)));
  }catch(e){
    rows.push({name,result:optional?"UNVERIFIED":"FAIL",durationMs:Date.now()-started,reason:String(e?.message||e).slice(0,300)});
    if(!optional)errors++;
    console.log((optional?"NONVIDEO_UNVERIFIED ":"NONVIDEO_FAIL ")+JSON.stringify(rows.at(-1)));
  }
}
const ensure=(value,label)=>{if(!value)throw Error(label)};
const jsonOkay=(r,label)=>{const d=r.json();ensure(r.res.status===200,label+": HTTP "+r.res.status);ensure(d&&d.success===true,label+": missing success JSON");return d};
const itemCount=d=>["items","subjects","topics","tests","chapters","data"].map(k=>Array.isArray(d?.[k])?d[k].length:0).reduce((a,b)=>Math.max(a,b),0);

for(const path of ["/study","/profile","/tracker","/study/batches","/study/mybatches","/study/test-series","/study/books","/study/donate-batch","/contact"]){
  await check("Live HTML "+path,async()=>{
    const r=await request(SITE+path,{headers:{Accept:"text/html"}});
    ensure(r.res.status===200,"HTTP "+r.res.status);
    ensure(/<!doctype html|<html/i.test(r.body),"No HTML document");
    ensure(!/application\/problem\+json/i.test(r.res.headers.get("content-type")||""),"Error document");
    return {status:r.res.status,bytes:r.body.length};
  });
}
await check("Homepage intentional redirect",async()=>{
 const r=await request(SITE+"/",{headers:{Accept:"text/html"}});
 ensure([200,301,302,303,307,308].includes(r.res.status),"Unexpected root HTTP "+r.res.status);
 if(r.res.status!==200){const location=r.res.headers.get("location")||"";ensure(!!location&&(!location.startsWith("http")||new URL(location).hostname.endsWith("pwmax.live")),"Unsafe root redirect");}
 return{status:r.res.status,locationPath:(r.res.headers.get("location")||"").slice(0,80)};
});
await check("Study JS/CSS bundles download",async()=>{
 const page=await request(SITE+"/study",{headers:{Accept:"text/html"}});
 const assets=[...page.body.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m=>m[1]);
 const unique=[...new Set(assets)].slice(0,6);
 ensure(unique.length>=2,"No Next.js static chunks in HTML");
 for(const item of unique){
  const r=await request(SITE+item);
  ensure(r.res.status===200,"Missing static asset "+item+": "+r.res.status);
  ensure(r.body.length>100,"Empty static asset "+item);
 }
 return {bundlesChecked:unique.length};
});
await check("Live batch subjects have content",async()=>{
 const r=await request(API+"/api/batch-subjects?batchId="+B);
 const d=jsonOkay(r,"batch subjects");
 ensure(itemCount(d)>0,"Subjects empty");
 return{items:itemCount(d),etag:!!r.res.headers.get("etag")};
});
await check("Live chapter topics have content",async()=>{
 const url=API+"/api/subject-topics?batchId="+B+"&batchSubjectId="+S+"&batchTagType=UNITS&page=1&limit=80";
 const r=await request(url);const d=jsonOkay(r,"subject topics");
 ensure(itemCount(d)>0,"Chapters empty");
 return{items:itemCount(d),snapshot:r.res.headers.get("x-pwmax-chapter-snapshot-ttl")};
});
await check("Live chapter contents metadata (no media downloads)",async()=>{
 const url=API+"/api/topic-contents?batchId="+B+"&batchSubjectId="+S+"&tagId="+T+"&contentType=CHAPTER_ALL&page=1&limit=5";
 const r=await request(url);const d=jsonOkay(r,"chapter contents");
 ensure(d.groups&&typeof d.groups==="object","Missing content groups");
 for(const key of ["LECTURES","NOTES","DPP_PDF","DPP_QUIZ"])ensure(Array.isArray(d.groups[key]),"Missing "+key);
 return{groupCounts:Object.fromEntries(["LECTURES","NOTES","DPP_PDF","DPP_QUIZ"].map(x=>[x,d.groups[x].length]))};
});
await check("Live Test Series list nonempty",async()=>{
 const r=await request(API+"/api/batch-tests?batchId="+B);const d=jsonOkay(r,"batch tests");
 ensure(itemCount(d)>0,"Tests list empty");
 return{items:itemCount(d),etag:!!r.res.headers.get("etag")};
});
await check("Live Test Series syllabus/instructions available",async()=>{
 const r=await request(API+"/api/test-instructions?batchId="+B+"&testId="+TEST);const d=jsonOkay(r,"test instructions");
 ensure(String(d.syllabusHtml||d.instructionsHtml||"").trim().length>0,"Instructions empty");
 return{chars:String(d.syllabusHtml||d.instructionsHtml||"").length};
});
await check("Live digital books endpoint",async()=>{
 const r=await request(API+"/api/digital-books?batchId="+B+"&batchSubjectId="+S);const d=jsonOkay(r,"digital books");
 return{items:itemCount(d)};
},{optional:true});
await check("Live announcements endpoint",async()=>{
 const r=await request(API+"/api/batch-announcements?batchId="+B+"&page=1&limit=5");const d=jsonOkay(r,"announcements");
 return{items:itemCount(d)};
},{optional:true});
await check("Private Test/DPP review MUST reject guests",async()=>{
 const r=await request(API+"/api/gettestjson?batchId=676e5677418e84037bd6247c&testId=6973ac8686ba0af49154a04e&source=batch&mode=review");
 ensure([401,403].includes(r.res.status),"Review guest status "+r.res.status+" (expected 401/403)");
 ensure(!/public/.test(r.res.headers.get("cache-control")||""),"Private response has public caching");
 return{status:r.res.status};
});
await check("Public R2 Test list and approved schema",async()=>{
 const r=await request(R2+"/public/metadata/"+B+"/tests.json");ensure(r.res.status===200,"R2 status "+r.res.status);
 const d=r.json();
 ensure(d?.success===true&&d?.source==="pwmax-public-test-list-r2-v1","Wrong R2 source/schema");
 ensure(Array.isArray(d.items)&&d.items.length>0,"R2 tests list empty");
 return{items:d.items.length,edgeCache:r.res.headers.get("cf-cache-status")};
});
await check("Public R2 approved Test/DPP synthetic fixture has NO answers",async()=>{
 const id="aaaaaaaaaaaaaaaaaaaaaaaa",batch="bbbbbbbbbbbbbbbbbbbbbbbb";
 for(const kind of ["test","dpp"]){
  const r=await request(R2+"/public/assessments/"+batch+"/"+kind+"/"+id+".json");
  ensure(r.res.status===200,kind+" R2 status "+r.res.status);
  const d=r.json();ensure(d?.success===true&&d?.answerKeyReady===false,kind+" not sanitized");
  ensure(Array.isArray(d.data?.q)&&d.data.q.length>0,kind+" no questions");
  ensure(!/correctAnswer|correctOption|answerKey|solutionByLanguage/.test(JSON.stringify(d.data)),kind+" answer leak");
 }
 return{fixturesChecked:2};
});
await check("R2 CDN repeated read cache health",async()=>{
 const url=R2+"/public/metadata/"+B+"/tests.json";
 const statuses=[];
 for(let i=0;i<4;i++){const r=await request(url);ensure(r.res.status===200,"R2 read failed");statuses.push(r.res.headers.get("cf-cache-status")||"unknown")}
 ensure(statuses.some(s=>["HIT","REVALIDATED","UPDATING"].includes(s)),"No CDN HIT observed: "+statuses.join(","));
 return{statuses};
},{optional:true});
await check("Study private API proxy rejects protected guest review",async()=>{
 const r=await request(SITE+"/api/gettestjson?batchId=676e5677418e84037bd6247c&testId=6973ac8686ba0af49154a04e&source=batch&mode=review");
 ensure([401,403].includes(r.res.status),"Study proxy guest review HTTP "+r.res.status);
 ensure(!/public/.test(r.res.headers.get("cache-control")||""),"Private proxy response public cached");
 return{status:r.res.status};
});
const summary={checked:rows.length,passed:rows.filter(r=>r.result==="PASS").length,failed:errors,unverified:rows.filter(r=>r.result==="UNVERIFIED").length,scope:"read-only; public features only; no video, no account login, no test start/submit",results:rows};
writeFileSync(process.env.NONVIDEO_QA_OUTPUT||"nonvideo-live-qa.json",JSON.stringify(summary,null,2));
console.log("NONVIDEO_SUMMARY "+JSON.stringify({checked:summary.checked,passed:summary.passed,failed:summary.failed,unverified:summary.unverified}));
if(errors)process.exitCode=1;
