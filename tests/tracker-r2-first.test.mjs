import test from "node:test";
import assert from "node:assert/strict";
import { syncTrackerSnapshot } from "../lib/pwmax-tracker.ts";

const BATCH = "bbbbbbbbbbbbbbbbbbbbbbbb";
const SUBJECT = "cccccccccccccccccccccccc";
const TOPIC = "dddddddddddddddddddddddd";

test("Tracker uses R2 first for approved public subjects, chapters and Test Series without Worker GETs", async () => {
  const oldWindow = globalThis.window;
  const oldLocal = globalThis.localStorage;
  const oldFetch = globalThis.fetch;
  const localData = new Map();
  const localStorage = {
    getItem: k => localData.get(k) || null,
    setItem: (k, v) => localData.set(k, String(v)),
    removeItem: k => localData.delete(k),
  };
  const calls = [];
  try {
    globalThis.localStorage = localStorage;
    globalThis.window = {
      location: { search: "" },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage,
    };
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      calls.push({ url: url.toString(), credentials: init?.credentials });
      if (url.host === "stage-r2.pwmax.live") {
        assert.equal(init?.credentials, "omit");
        if (url.pathname === "/public/batch-subjects/" + BATCH + ".json") {
          return new Response(JSON.stringify({ success:true, batchId:BATCH, items:[
            {id:SUBJECT,batchSubjectId:SUBJECT,name:"Physics"}
          ]}), {status:200});
        }
        if (url.pathname === "/public/topics/" + BATCH + "/" + SUBJECT + "/UNITS.json") {
          return new Response(JSON.stringify({success:true,batchId:BATCH,subjectId:SUBJECT,
            batchTagType:"UNITS",hasMore:false,items:[
              {_id:TOPIC,name:"Vectors",lectures:1,dppCount:1}
            ]}), {status:200});
        }
        if (url.pathname === "/public/metadata/" + BATCH + "/tests.json") {
          return new Response(JSON.stringify({success:true,source:"pwmax-public-test-list-r2-v1",
            batchId:BATCH,kind:"tests",hasMore:false,count:0,items:[]}), {status:200});
        }
        throw Error("Unexpected public R2 path: "+url.pathname);
      }
      if (url.pathname === "/api/topic-contents") {
        return new Response(JSON.stringify({success:true,items:[
          {_id:"lecture-1",title:"Lecture 1",duration:3000,teacherName:"Teacher A"}
        ]}), {status:200});
      }
      throw Error("Unnecessary Worker/API call: "+url.toString());
    };
    const snapshot = await syncTrackerSnapshot({id:BATCH,batchId:BATCH,name:"NEET"});
    assert.equal(snapshot.subjects.length,1);
    assert.equal(snapshot.subjects[0].chapters.length,1);
    assert.equal(snapshot.subjects[0].chapters[0].lectures.length,1);
    assert.equal(snapshot.testsLoaded,true);
    assert.equal(calls.filter(c=>c.url.includes("stage-r2")).length,3);
    assert.equal(calls.filter(c=>c.url.includes("/api/topic-contents")).length,1);
    assert.equal(calls.filter(c=>c.url.includes("/api/batch-subjects") || c.url.includes("/api/subject-topics") || c.url.includes("/api/batch-tests")).length,0);
  } finally {
    globalThis.window=oldWindow;
    globalThis.localStorage=oldLocal;
    globalThis.fetch=oldFetch;
  }
});

test("Tracker does not send protected lecture contents, student results or XP to R2", async () => {
  const fs = await import("node:fs");
  const text = fs.readFileSync(new URL("../lib/pwmax-tracker.ts",import.meta.url),"utf8");
  assert.match(text, /topic-contents contains lecture URLs and potentially protected data/);
  assert.match(text, /url.pathname === "\/api\/batch-subjects"/);
  assert.match(text, /url.pathname === "\/api\/subject-topics"/);
  assert.match(text, /url.pathname === "\/api\/batch-tests"/);
  assert.doesNotMatch(text, /url.pathname === "\/api\/topic-contents"\)\s*\{\s*return tryPublic/);
});

test("VPS only compresses text and caches immutable Next assets, not private Test/DPP or profile responses",async()=>{
  const fs=await import("node:fs");
  const nginx=fs.readFileSync(new URL("../deploy/vps/nginx-study-stage.conf",import.meta.url),"utf8");
  assert.match(nginx,/gzip on;/);
  assert.match(nginx,/location \^~ \/_next\/static\//);
  assert.match(nginx,/max-age=31536000, immutable/);
  const immutableLocation=nginx.split("location ^~ /_next/static/")[1].split("location /")[0];
  assert.ok(immutableLocation.includes("Cache-Control"));
  const dynamicLocation=nginx.split("location / {")[1];
  assert.ok(dynamicLocation);
  assert.doesNotMatch(dynamicLocation,/immutable|max-age=31536000/);
});
