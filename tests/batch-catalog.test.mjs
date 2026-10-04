import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

let serial = 0;
const originalFetch = globalThis.fetch;
const payload = {success:true,schemaVersion:1,revision:'fixture-v1',total:2,items:[{id:'batch-a',name:'Alpha'},{id:'batch-b',name:'Beta'}]};
async function fresh() {
  return import(pathToFileURL(resolve('lib/batch-catalog.ts')).href + '?test=' + (++serial));
}
test('one catalogue download serves repeat consumers without any batch API request', async () => {
  const urls=[];
  globalThis.fetch=async url=>{urls.push(url);return Response.json(payload);};
  try {
    const {loadBatchCatalogue}=await fresh();
    const first=await loadBatchCatalogue();
    const second=await loadBatchCatalogue();
    assert.equal(first.total,2);assert.deepEqual(first.items,second.items);
    assert.equal(urls.length,1);assert.equal(urls[0],'https://catalog.pwmax.live/batches.json');
  } finally {globalThis.fetch=originalFetch;}
});
test('aborting one render does not cancel another consumer of the same download', async () => {
  let finish;
  let calls=0;
  globalThis.fetch=async()=>{calls++;await new Promise(resolve=>{finish=resolve;});return Response.json(payload);};
  try {
    const {loadBatchCatalogue}=await fresh();
    const controller=new AbortController();
    const first=loadBatchCatalogue(controller.signal);
    const rejected=assert.rejects(first,{name:'AbortError'});
    const second=loadBatchCatalogue();
    await new Promise(resolve=>setImmediate(resolve));
    controller.abort();finish();
    await rejected;assert.equal((await second).total,2);assert.equal(calls,1);
  } finally {globalThis.fetch=originalFetch;}
});
test('partial or duplicate catalogue is rejected and static mirror is used', async () => {
  let calls=0;
  globalThis.fetch=async()=>Response.json(++calls===1?{...payload,items:[{id:'same'},{id:'same'}]}:payload);
  try {
    const {loadBatchCatalogue}=await fresh();
    assert.equal((await loadBatchCatalogue()).total,2);assert.equal(calls,2);
  } finally {globalThis.fetch=originalFetch;}
});
test('an incomplete snapshot never becomes a successful cached catalogue', async () => {
  let calls=0;
  globalThis.fetch=async()=>{calls++;return Response.json({...payload,total:17519});};
  try {
    const {loadBatchCatalogue}=await fresh();
    await assert.rejects(loadBatchCatalogue(),/Unable to load/);assert.equal(calls,2);
  } finally {globalThis.fetch=originalFetch;}
});
