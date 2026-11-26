// Live Chat transport only. No recorded, poll-submit or video authorization.
// Ticket is carried via WebSocket subprotocol, never URL or local storage.
const ID=/^[a-f0-9]{24}$/i;
export function liveChatQuery({batchId,scheduleId,subjectId="",videoId=""}){
  if(!ID.test(batchId) || !ID.test(scheduleId)) return null;
  const qs=new URLSearchParams({batchId,scheduleId,page:"1",feed:"live"});
  if(ID.test(subjectId)) qs.set("subjectId",subjectId);
  if(ID.test(videoId)) qs.set("videoId",videoId);
  return qs;
}

export function liveChatWebSocketUrl(query){
  if(!(query instanceof URLSearchParams) ||
     !ID.test(query.get("batchId")||"") ||
     !ID.test(query.get("scheduleId")||"") ||
     query.get("feed")!=="live") return "";
  const url=new URL("wss://pwmax.live/api/lecture-aux-live");
  for(const [key,value] of query) url.searchParams.set(key,value);
  return url.toString();
}

export function liveChatFallbackQuery(query,scope="chat"){
  const copy=new URLSearchParams(query);
  copy.set("scope",scope==="timeline"?"timeline":"chat");
  return copy;
}

export async function requestLiveChatTicket(query,{fetcher=fetch,signal}={}){
  if(!(query instanceof URLSearchParams)) throw Error("INVALID_LIVE_QUERY");
  const response=await fetcher("/api/lecture-aux-ticket?"+query.toString(),{
    credentials:"include",cache:"no-store",signal
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok || data?.success!==true ||
    typeof data.ticket!=="string" || !data.ticket ||
    /[\s,]/.test(data.ticket)) throw Error("LIVE_TICKET_UNAVAILABLE");
  return data.ticket;
}

export function connectLiveChatSocket(query,ticket,Socket=WebSocket){
  const address=liveChatWebSocketUrl(query);
  if(!address || typeof ticket!=="string" || !ticket ||
    /[\s,]/.test(ticket)) throw Error("LIVE_SOCKET_INVALID_INPUT");
  return new Socket(address,["pwmax-live-aux-v1","ticket."+ticket]);
}
