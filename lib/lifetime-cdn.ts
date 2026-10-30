// END-only, direct-R2 lifetime manifest reader.
//
// In the browser: Cloudflare R2 Custom Domain → CDN HIT or R2 origin on MISS.
// Either outcome bypasses the API Worker. A 404 or invalid/incomplete manifest
// falls back to the existing normal /api/db-batch + /api/batch-open requests.
// The Worker only observes that normal fallback, never an extra probe request.
//
// This module deliberately requires a FINAL public manifest. A pending archive
// job or raw batch metadata must never appear to users as "lifetime saved".
import {validatePublicSnapshot} from "./batch-all-r2";

const ID=/^[a-f0-9]{24}$/;
const SOURCE="pwmax-lifetime-end-public-v1";
const ROOT="BATCH(ALL)/lifetime/by-id/";
const MAX_BYTES=3_000_000;
type LifetimeData=NonNullable<ReturnType<typeof validatePublicSnapshot>>;
const settled=new Map<string,{at:number;value:LifetimeData|null}>();
const pending=new Map<string,Promise<LifetimeData|null>>();

export function lifetimeCdnBase() {
  const raw=String(process.env.NEXT_PUBLIC_BATCH_ALL_CDN_BASE||"").trim();
  if(!raw)return "";
  try {
    const url=new URL(raw);
    if(url.protocol!=="https:" || !url.hostname.endsWith(".pwmax.live") ||
      url.username || url.password || url.pathname!=="/" ||
      url.search || url.hash)return "";
    return url.origin;
  }catch{return ""}
}
export function lifetimeCdnUrl(batchId:string):string {
  if(!ID.test(batchId))return "";
  const base=lifetimeCdnBase();
  return base ? base+"/"+ROOT+batchId+".json" : "";
}
export function validateLifetimeManifest(source:unknown,batchId:string):LifetimeData|null {
  if(!ID.test(batchId)||!source||typeof source!=="object"||Array.isArray(source))return null;
  const raw=source as Record<string,unknown>;
  if(raw.source!==SOURCE || raw.schemaVersion!==1 || raw.batchId!==batchId ||
     raw.state!=="END" || raw.complete!==true || raw.public===false)return null;
  // Only the explicitly allowlisted public metadata makes it to React state;
  // paid media URLs, student attempt data and unpublished detail fields from
  // future versions cannot be copied from public R2 unfiltered.
  const result=validatePublicSnapshot(raw.metadata,batchId);
  if(!result||result.state!=="END"||!result.tests||!result.infinity ||
     (raw.metadata as Record<string,unknown>)?.complete!==true)return null;
  return result;
}

export async function tryLifetimeR2(batchId:string,signal?:AbortSignal)
  :Promise<LifetimeData|null> {
  const url=lifetimeCdnUrl(batchId);
  if(!url || signal?.aborted)return null;
  const prior=settled.get(url);
  if(prior && Date.now()-prior.at<(prior.value?5*60_000:30_000))
    return prior.value;
  let work=pending.get(url);
  if(!work){
    work=(async()=>{
      try {
        const response=await fetch(url,{
          method:"GET",credentials:"omit",cache:"default",
          headers:{Accept:"application/json"}
        });
        if(!response.ok || !(response.headers.get("content-type")||"")
          .toLowerCase().includes("json"))return null;
        if(Number(response.headers.get("content-length")||0)>MAX_BYTES)return null;
        const text=await response.text();
        if(text.length>MAX_BYTES)return null;
        return validateLifetimeManifest(JSON.parse(text),batchId);
      }catch{return null}
    })();
    pending.set(url,work);
    void work.then(value=>{
      if(settled.size>32)settled.delete(settled.keys().next().value!);
      settled.set(url,{at:Date.now(),value});
    }).finally(()=>pending.delete(url));
  }
  const value=await work;
  return signal?.aborted?null:value;
}
