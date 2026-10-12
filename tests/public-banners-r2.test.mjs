import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePublicBannerIndex, tryStaticBannerIndex } from "../lib/public-banners-r2.ts";
const base="https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/";
const example=()=>({success:true,source:"pwmax-public-banners-r2-v1",
 items:[{key:"banners/one.jpg",url:base+"banners/one.jpg"}],
 count:1,meta:{version:1,hash:"a".repeat(64)}});
test("Accept only static public banner R2 URLs, no private links",()=>{
 assert.equal(parsePublicBannerIndex(example()).items.length,1);
 assert.equal(parsePublicBannerIndex({...example(),items:[{...example().items[0],url:"https://evil.example/leak"}]}),null);
 assert.equal(parsePublicBannerIndex({...example(),items:[{...example().items[0],token:"secret"}]}),null);
 assert.equal(parsePublicBannerIndex({...example(),items:[{key:"banners/a.mp4",url:base+"banners/a.mp4"}]}),null);
 assert.equal(parsePublicBannerIndex({...example(),items:[example().items[0],example().items[0]],count:2}),null);
});

test("R2 banner index fetch never uses cookies, VPS or Worker; API fallback on 404",async()=>{
 const prev=globalThis.fetch;
 try {
  let num=0;
  globalThis.fetch=async(uri,init)=>{
   num++;assert.equal(String(uri),"https://stage-r2.pwmax.live/public/metadata/banners.json");
   assert.equal(init.credentials,"omit");assert.equal(init.cache,"default");
   return new Response(JSON.stringify(example()),{status:200});
  };
  assert.equal((await tryStaticBannerIndex()).items.length,1);
  assert.equal(num,1);
  globalThis.fetch=async()=>new Response("",{status:404});
  assert.equal(await tryStaticBannerIndex(),null);
 }finally{globalThis.fetch=prev;}
});

test("Batch gallery keeps legacy API as safe fallback and banner first-item logic",()=>{
 const src=readFileSync(new URL("../app/study/batches/page.tsx",import.meta.url),"utf8");
 assert.match(src,/tryStaticBannerIndex\(controller.signal\)/);
 assert.match(src,/if \(!payload\) \{/);
 assert.match(src,/fetch\("\/api\/banners"/);
 assert.match(src,/visibleBanners\.slice\(1\)/);
});
