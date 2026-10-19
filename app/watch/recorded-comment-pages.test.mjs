import test from "node:test";
import assert from "node:assert/strict";
import {recordedCommentCursor,recordedCommentsHasMore,mergeRecordedCommentPages} from "./recorded-comment-pages.mjs";

const a="aaaaaaaaaaaaaaaaaaaaaaaa",b="bbbbbbbbbbbbbbbbbbbbbbbb",
  c="cccccccccccccccccccccccc";

test("select oldest provider ID even when the rows arrive chronologically",()=>{
  assert.equal(recordedCommentCursor([
    {_id:a,createdAt:"2026-10-15T10:00:00Z"},
    {_id:b,createdAt:"2026-10-15T11:00:00Z"}]),a);
  assert.equal(recordedCommentCursor([{_id:a},{_id:b}]),b);
  assert.equal(recordedCommentCursor([{message:"no provider ID"}]),"");
});
test("cursor-less pages can still paginate using page size or explicit flags",()=>{
  assert.equal(recordedCommentsHasMore({paginate:{limit:2}},[{text:"a"},{text:"b"}],2),true);
  assert.equal(recordedCommentsHasMore({paginate:{limit:2}},[{text:"a"}],1),true);
  assert.equal(recordedCommentsHasMore({paginate:{hasMore:true,limit:20}},[{text:"a"}],1),true);
  assert.equal(recordedCommentsHasMore({paginate:{hasNextPage:false,limit:2}},[{text:"a"},{text:"b"}],2),false);
  assert.equal(recordedCommentsHasMore({paginate:{totalCount:50,limit:20}},[{text:"a"}],20),true);
});
test("merges old OR newly arrived comments in timestamp order without duplicates",()=>{
  const existing=[{id:b,sortTs:200,text:"middle"},{id:c,sortTs:300,text:"newest"}];
  const result=mergeRecordedCommentPages(existing,[{id:a,sortTs:100,text:"old"},{id:b,sortTs:200,text:"duplicate"}]);
  assert.deepEqual(result.map(row=>row.id),[c,b,a]);
  const newer=mergeRecordedCommentPages(result,[{id:"d",sortTs:400,text:"later"}]);
  assert.deepEqual(newer.map(row=>row.id),["d",c,b,a]);
});
test("pagination is bounded and falls back to provider order when timestamps absent",()=>{
  const merged=mergeRecordedCommentPages([{id:"present"}],[{id:"older"}],2);
  assert.deepEqual(merged.map(x=>x.id),["present","older"]);
  assert.equal(mergeRecordedCommentPages([{id:"present"}],[{id:"older"}],1).length,1);
});

test("bounded cache still reveals freshly requested older or newer pages",()=>{
  const before=[{id:"b",sortTs:200},{id:"c",sortTs:300}];
  assert.deepEqual(mergeRecordedCommentPages(before,[{id:"a",sortTs:100}],2)
    .map(x=>x.id),["b","a"]);
  assert.deepEqual(mergeRecordedCommentPages(before,[{id:"d",sortTs:400}],2)
    .map(x=>x.id),["d","c"]);
});

test("PW captured API format: twenty newest-first comments, totalCount zero, cursor chain",()=>{
  const page1=Array.from({length:20},(_,i)=>({
    _id:(1000-i).toString(16).padStart(24,"0"),
    createdAt:new Date(Date.UTC(2026,9,16,12,0,0)-i*60000).toISOString()
  }));
  const page2=Array.from({length:20},(_,i)=>({
    _id:(980-i).toString(16).padStart(24,"0"),
    createdAt:new Date(Date.UTC(2026,9,16,11,40,0)-i*60000).toISOString()
  }));
  const cursor=recordedCommentCursor(page1);
  assert.equal(cursor,page1[19]._id);
  assert.equal(recordedCommentCursor(page2),page2[19]._id);
  assert.equal(recordedCommentsHasMore({success:true,paginate:{totalCount:0,limit:20}},page1,20),true);
  const previous=page1.map(row=>({id:row._id,sortTs:Date.parse(row.createdAt)}));
  const incoming=page2.map(row=>({id:row._id,sortTs:Date.parse(row.createdAt)}));
  const combined=mergeRecordedCommentPages(previous,incoming);
  assert.equal(combined.length,40);
  assert.equal(combined[0].id,page1[0]._id);
  assert.equal(combined[39].id,page2[19]._id);
});

test("short nonempty PW page never prematurely hides Load More when totalCount=0",()=>{
 assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},[{_id:"abc"}],65),true);
 assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},[],66),false);
 assert.equal(recordedCommentsHasMore({paginate:{hasMore:false,limit:20}},[{_id:"abc"}],65),false);
});
