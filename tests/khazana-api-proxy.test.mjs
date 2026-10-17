import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const file = readFileSync(new URL("../app/api/infinity-tree/route.ts", import.meta.url), "utf8");
const output = ts.transpileModule(file, {
  fileName: "route.ts",
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true
});
assert.deepEqual((output.diagnostics || []).filter((x) => x.category === ts.DiagnosticCategory.Error), []);
const { GET } = await import("data:text/javascript;base64," +
  Buffer.from(output.outputText).toString("base64"));

const BATCH = "6779345c20fa0756e4a7fd08";
const S = "62cd3a992a17bc0011863993";
const C = "69c27193974b391b3b608def";
const T = "69c271f8e54d683e1f5373fa";
const SUB = "69c271f8aa0b51efbae5f478";
const base = "https://study.pwmax.live/api/infinity-tree";
const href = (extra = {}) => new Request(base + "?" + new URLSearchParams({
  batchId: BATCH, level: "contents", subjectId: S, chapterId: C,
  topicId: T, subTopicId: SUB, ...extra
}).toString());
async function withFetch(next, callback) {
  const previous = globalThis.fetch;
  globalThis.fetch = next;
  try { return await callback(); } finally { globalThis.fetch = previous; }
}
const mockJson = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: {"content-type":"application/json"}
});

test("same-origin Khazana proxy passes only validated batch and hierarchy to D1 worker", async () => {
  await withFetch(async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://pwmax.live");
    assert.equal(target.pathname, "/api/infinity-tree");
    assert.equal(target.searchParams.get("batchId"), BATCH);
    assert.equal(target.searchParams.get("subTopicId"), SUB);
    assert.equal(target.searchParams.get("page"), "1");
    assert.equal(target.searchParams.get("authorization"), null);
    assert.deepEqual(options.headers, { accept: "application/json" });
    assert.equal(options.cache, "no-store");
    return mockJson({success:true,source:"penpencil-program-v2",
      items:[{id:"69c27225f59910379c4713f9",title:"Lecture 01",
        duration:"01:01:20",videoUrl:"https://private.example/v",
        fileId:{key:"secret"},url:"https://private.example/file",
        imageUrl:"https://static.pw.live/catalogue.jpg"}]});
  }, async () => {
    const response = await GET(href({token:"token-not-to-forward",secret:"another-secret"}));
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.items[0].title, "Lecture 01");
    assert.equal(payload.items[0].url, "");
    assert.equal(payload.items[0].imageUrl, "https://static.pw.live/catalogue.jpg");
    assert.doesNotMatch(JSON.stringify(payload), /private.example|fileId|videoUrl|secret/);
    assert.match(response.headers.get("cache-control"), /no-store/);
  });
});

test("invalid or unbound hierarchy is rejected before any upstream fetch", async () => {
  await withFetch(async () => { throw Error("Must not fetch"); }, async () => {
    assert.equal((await GET(href({batchId:"invalid"}))).status,400);
    assert.equal((await GET(href({subTopicId:"invalid"}))).status,400);
    assert.equal((await GET(href({page:"-1"}))).status,400);
    assert.equal((await GET(href({level:"unknown"}))).status,400);
  });
});

test("provider errors stay errors and backend messages are bounded, with no sensitive body relay", async () => {
  await withFetch(async () => mockJson({
    success:false,code:"PROVIDER_ACCESS_DENIED",
    message:"Permission denied",token:"private-credential"
  },403),async () => {
    const response=await GET(href());
    const data=await response.json();
    assert.equal(response.status,403);
    assert.equal(data.code,"PROVIDER_ACCESS_DENIED");
    assert.equal(data.message,"Permission denied");
    assert.doesNotMatch(JSON.stringify(data), /private-credential/);
  });
});

test("upstream Infinity 429 returns a bounded Retry-After without relaying secrets", async () => {
  await withFetch(async () => new Response(JSON.stringify({
    success:false,code:"RATE_LIMIT",message:"Upstream rate limit",privateToken:"hidden"
  }), {
    status:429,headers:{"content-type":"application/json","retry-after":"99999",
      "x-private-token":"do-not-forward"}
  }), async () => {
    const response=await GET(href());
    const data=await response.json();
    assert.equal(response.status,429);
    assert.equal(response.headers.get("retry-after"),"120");
    assert.equal(response.headers.get("x-private-token"),null);
    assert.equal(data.code,"RATE_LIMIT");
    assert.doesNotMatch(JSON.stringify(data),/hidden|do-not-forward/);
  });
});

test("missing credentials cause controlled backend error rather than exposing raw fetch state", async () => {
  await withFetch(async () => { throw Error("origin unavailable"); },async () => {
    const r=await GET(href());
    assert.equal(r.status,502);
    assert.equal((await r.json()).success,false);
  });
});

test("Infinity client calls the new same-origin route; materials stay categorized", () => {
  const client=readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url),"utf8");
  assert.match(client, /fetch\("\/api\/infinity-tree\?"/);
  assert.match(client, /<KhazanaMaterials/);
  assert.match(file,/https:\/\/pwmax.live\/api\/infinity-tree/);
  assert.ok(!file.includes('request.headers.get("authorization")'));
  assert.ok(!file.includes('request.headers.get("cookie")'));
});
