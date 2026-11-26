import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  liveChatQuery,liveChatWebSocketUrl,liveChatFallbackQuery,
  requestLiveChatTicket,connectLiveChatSocket
} from "./live-chat-connection.mjs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const chat=readFileSync(new URL("./LiveChatControls.tsx",import.meta.url),"utf8");
const reactions=readFileSync(new URL("./LiveReactions.tsx",import.meta.url),"utf8");
const B="a".repeat(24), S="b".repeat(24), U="c".repeat(24);

test("Live Chat IDs, ticket and WebSocket URL are scoped to one lecture",async()=>{
  assert.equal(liveChatQuery({batchId:"bad",scheduleId:S}),null);
  const qs=liveChatQuery({batchId:B,scheduleId:S,subjectId:U});
  assert.equal(qs.get("feed"),"live");
  assert.equal(qs.get("subjectId"),U);
  const url=liveChatWebSocketUrl(qs);
  assert.equal(new URL(url).origin,"wss://pwmax.live");
  assert.equal(new URL(url).pathname,"/api/lecture-aux-live");
  assert.equal(new URL(url).searchParams.get("batchId"),B);
  const scoped=liveChatFallbackQuery(qs,"chat");
  assert.equal(scoped.get("scope"),"chat");
  assert.equal(qs.has("scope"),false);
  const seen=[];
  const ticket=await requestLiveChatTicket(qs,{fetcher:async (path,options)=>{
    seen.push({path,options});
    return {ok:true,json:async()=>({success:true,ticket:"test.jwt.value"})};
  }});
  assert.equal(ticket,"test.jwt.value");
  assert.match(seen[0].path,/\/api\/lecture-aux-ticket\?/);
  assert.equal(seen[0].options.credentials,"include");
  const socket=connectLiveChatSocket(qs,ticket,class {
    constructor(address,protocols){this.address=address;this.protocols=protocols;}
  });
  assert.equal(socket.address,url);
  assert.deepEqual(socket.protocols,["pwmax-live-aux-v1","ticket.test.jwt.value"]);
});

test("Live Chat ticket rejects failed response and unsafe protocol value",async()=>{
  const qs=liveChatQuery({batchId:B,scheduleId:S});
  await assert.rejects(
    requestLiveChatTicket(qs,{fetcher:async()=>({ok:false,json:async()=>({success:false})})}),
    /LIVE_TICKET_UNAVAILABLE/
  );
  await assert.rejects(
    requestLiveChatTicket(qs,{fetcher:async()=>({ok:true,json:async()=>({success:true,ticket:"invalid ticket"})})}),
    /LIVE_TICKET_UNAVAILABLE/
  );
  assert.throws(()=>connectLiveChatSocket(qs,"invalid,ticket",class {}),/LIVE_SOCKET_INVALID_INPUT/);
});

test("Watch uses isolated Live Chat/Reaction modules and preserves Poll + Recorded paths",()=>{
  assert.match(watch,/from "\.\/LiveChatControls"/);
  assert.match(watch,/from "\.\/live-chat-connection\.mjs"/);
  assert.match(watch,/connectLiveChatSocket\(qs,ticket\)/);
  assert.match(watch,/<LiveChatControls/);
  assert.match(watch,/onReact=\{sendLocalReaction\}/);
  assert.match(chat,/<LiveReactions emojis=\{emojis\} counts=\{counts\} onReact=\{onReact\}/);
  assert.match(reactions,/onClick=\{\(\)=>onReact\(emoji\.key,emoji\.label\)\}/);
  assert.match(reactions,/onClick=\{\(\)=>onReact\("TEXT:CLEAR","Clear"\)\}/);
  assert.match(watch,/fetch\('\/api\/lecture-polls\?' \+ q\.toString\(\)/);
  assert.match(watch,/feed:"comments"/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
});
