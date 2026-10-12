// Share the same opt-in toggle as the verified batch-subjects preview.
function subjectsPilotEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const mode = new URLSearchParams(window.location.search).get("publicSubjectsPilot");
    const key = "pwmax:public-subjects-pilot:v1";
    if (mode === "1") window.sessionStorage.setItem(key,"1");
    if (mode === "0") window.sessionStorage.removeItem(key);
    return window.sessionStorage.getItem(key) === "1";
  } catch { return false; }
}

const ID=/^[a-f0-9]{24}$/;
const TYPES=new Set(["UNITS","STUDY_MATERIAL"]);
const PRIVATE_KEY=/(answerkey|solution|fileurl|videourl|pdfurl|password|authorization|token|private)/i;

function counts(v: unknown): number {
  const n=Number(v);
  return Number.isSafeInteger(n)&&n>=0&&n<=1_000_000?n:0;
}

function publicTopics(payload: unknown, batch: string, subject: string, kind: string) {
  if(!payload||typeof payload!=="object"||Array.isArray(payload))return null;
  const raw=payload as Record<string,unknown>;
  if(raw.success!==true||raw.batchId!==batch||raw.subjectId!==subject||raw.batchTagType!==kind
    ||raw.hasMore===true)return null;
  const rows=Array.isArray(raw.items)?raw.items:raw.data;
  if(!Array.isArray(rows)||!rows.length||rows.length>100)return null;
  const data: Array<Record<string,unknown>>=[];
  const seen=new Set<string>();
  for(const input of rows){
    if(!input||typeof input!=="object"||Array.isArray(input))return null;
    const row=input as Record<string,unknown>;
    const id=String(row._id||row.id||"");
    const name=typeof row.name==="string"?row.name.trim().slice(0,200):"";
    if(!ID.test(id)||!name||seen.has(id))return null;
    seen.add(id);
    for(const key of Object.keys(row))if(PRIVATE_KEY.test(key))return null;
    data.push({
      _id:id,id,name,
      slug:typeof row.slug==="string"?row.slug.slice(0,200):"",
      type:typeof row.type==="string"?row.type.slice(0,60):"",
      typeId:typeof row.typeId==="string"?row.typeId.slice(0,50):"",
      displayOrder:counts(row.displayOrder),
      notes:counts(row.notes),exercises:counts(row.exercises),
      videos:counts(row.videos),lectureVideos:counts(row.lectureVideos)
    });
  }
  return {success:true,batchId:batch,subjectId:subject,batchTagType:kind,
    data,items:data,count:data.length,page:1,hasMore:false,nextPage:null};
}

export async function tryPublicTopicsPilot(path: string, signal?: AbortSignal) {
  if(!subjectsPilotEnabled())return null;
  const url=new URL(path,"https://pwmax.local");
  if(url.pathname!=="/api/subject-topics")return null;
  const batch=url.searchParams.get("batchId")||"";
  const subject=url.searchParams.get("batchSubjectId")||url.searchParams.get("subjectId")||"";
  const kind=url.searchParams.get("batchTagType")||"";
  if(!ID.test(batch)||!ID.test(subject)||!TYPES.has(kind))return null;
  // Do not intercept non-first or truncated pages. Existing API handles pagination.
  if((url.searchParams.get("page")||"1")!=="1")return null;
  if(Number(url.searchParams.get("limit")||100)<100)return null;
  const suffix=batch+"/"+subject+"/"+kind+".json";
  const locations=[
    "https://stage-r2.pwmax.live/public/topics/"+suffix,
    "https://stage-data.pwmax.live/v1/topics/"+suffix
  ];
  for(const location of locations){
    if(signal?.aborted)return null;
    try{
      const r=await fetch(location,{signal,method:"GET",credentials:"omit",cache:"no-cache",
        headers:{Accept:"application/json"}});
      if(!r.ok)continue;
      const payload=await r.json().catch(()=>null);
      const accepted=publicTopics(payload,batch,subject,kind);
      if(accepted)return accepted;
    }catch{
      if(signal?.aborted)return null;
    }
  }
  // Always leave the original API as a safe fallback.
  return null;
}
