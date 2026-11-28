import test from "node:test";
import assert from "node:assert/strict";
import { archivedPublicBatchDescription } from "../lib/public-archive-cdn.ts";

const ID = "a".repeat(24);
const name = "Lakshya NEET 2027";
const root = name + "(" + ID + ")/";
const realFetch = globalThis.fetch;
const responses = [];
function mock(items) {
  responses.length = 0;
  responses.push(...items);
  globalThis.fetch = async () => {
    const item = responses.shift();
    if (!item) throw Error("Unexpected network request");
    return new Response(JSON.stringify(item), {
      status:200, headers:{"content-type":"application/json"}
    });
  };
}
test.afterEach(() => { globalThis.fetch = realFetch; });
test("approved batch metadata is read from CDN only", async() => {
  mock([
    {batchId:ID,batchName:name,root},
    {schemaVersion:1,success:true,source:"pwmax-approved-description-v1",
     batchId:ID,data:{id:ID,batchId:ID,name}}
  ]);
  const result = await archivedPublicBatchDescription(ID);
  assert.equal(result?.source,"pwmax-r2-cdn-approved-description-v1");
  assert.equal(result?.data?.name,name);
  assert.equal(responses.length,0);
});
test("wrong batch identity is not trusted", async() => {
  mock([{batchId:ID,batchName:name,root},
    {schemaVersion:1,success:true,source:"pwmax-approved-description-v1",
      batchId:"b".repeat(24),data:{id:ID,batchId:ID,name}}]);
  assert.equal(await archivedPublicBatchDescription(ID),null);
});
test("no registry falls back to other sources",async() => {
  globalThis.fetch = async()=>new Response("",{status:404});
  assert.equal(await archivedPublicBatchDescription(ID),null);
});
test("unsafe registry path cannot select arbitrary objects",async() => {
  mock([{batchId:ID,batchName:name,root:"../../secret/"}]);
  assert.equal(await archivedPublicBatchDescription(ID),null);
});
