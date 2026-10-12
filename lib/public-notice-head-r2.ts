// A public notification bell needs only the most recent *ID*.
// Never publish or request announcement text, class links, files, or students.
const HEX=/^[0-9a-f]{24}$/;
const PREFIX="https://stage-r2.pwmax.live/public/metadata/";
export function parsePublicNoticeHead(payload:unknown,batchId:string){
  if(!HEX.test(batchId)||!payload||typeof payload!=="object"||Array.isArray(payload))return null;
  const row=payload as Record<string,unknown>;
  const allowed=["success","source","batchId","kind","latestId","count","meta"];
  if(Object.keys(row).some(k=>!allowed.includes(k))||
    row.success!==true||row.source!=="pwmax-public-notice-head-r2-v1"||
    row.batchId!==batchId||row.kind!=="notices-head"||
    typeof row.latestId!=="string"||(row.latestId!==""&&!HEX.test(row.latestId))||
    !Number.isSafeInteger(row.count)||Number(row.count)<0||Number(row.count)>100||
    !row.meta||typeof row.meta!=="object"||Array.isArray(row.meta))return null;
  const meta=row.meta as Record<string,unknown>;
  if(meta.version!==1||typeof meta.hash!=="string"||!/^[a-f0-9]{64}$/.test(meta.hash))return null;
  return {batchId,latestId:row.latestId};
}
export async function tryPublicNoticeHeadR2(batchId:string,signal?:AbortSignal){
  if(!HEX.test(batchId)||signal?.aborted)return null;
  try{
    const res=await fetch(PREFIX+batchId+"/notices-head.json",{
      method:"GET",credentials:"omit",cache:"default",
      headers:{Accept:"application/json"},signal
    });
    if(!res.ok)return null;
    return parsePublicNoticeHead(await res.json().catch(()=>null),batchId);
  }catch{return null;}
}
