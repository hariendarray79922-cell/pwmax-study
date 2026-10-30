// Public metadata-only Batch Archive CDN. Never use this path for paid media,
// student status, test-start/submit/review, Notes or DPP download URLs.
// Custom R2 domain must be explicitly configured; no default DNS probe.
const ID=/^[a-f0-9]{24}$/;
const SOURCE="pwmax-batch-all-public-v1";
const ROOT="BATCH(ALL)";
const MAX_RESPONSE_BYTES=3_000_000;

type R2Snapshot = {
  state:"LIVE"|"END";
  description:{success:true;data:Record<string,unknown>};
  subjects:{success:true;batchId:string;items:Record<string,unknown>[]};
  tests?:{success:true;batchId:string;tests:Record<string,unknown>[]};
  infinity?:{success:true;batchId:string;level:"overview";items:Record<string,unknown>[]};
};

function configuredBase() {
  const value=String(process.env.NEXT_PUBLIC_BATCH_ALL_CDN_BASE||"").trim();
  if(!value)return "";
  try {
    const uri=new URL(value);
    if(uri.protocol!=="https:" || !uri.hostname.endsWith(".pwmax.live") ||
      uri.username || uri.password || uri.search || uri.hash || uri.pathname!=="/")return "";
    return uri.origin;
  }catch{return ""}
}
const name=(v:unknown,max=240)=>typeof v==="string"?v.trim().slice(0,max):"";
const goodItem=(v:unknown)=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const goodImage=(v:unknown)=>/^https:\/\/static\.pw\.live\//.test(name(v,500))
  ?name(v,500):"";
function validatePublicSnapshot(raw:unknown,batchId:string):R2Snapshot|null {
  if(!ID.test(batchId)||!goodItem(raw))return null;
  const value=raw as Record<string,any>;
  if(value.success!==true||value.source!==SOURCE||value.schemaVersion!==1||
    value.batchId!==batchId||!["LIVE","END"].includes(value.state))return null;
  if(!goodItem(value.description)||!goodItem(value.description.data)||
     !goodItem(value.subjects)||value.subjects.batchId!==batchId||
     !Array.isArray(value.subjects.items))return null;

  const d=value.description.data as Record<string,unknown>;
  if(d.id!==batchId || !name(d.name,160) || !name(d.description,160000))return null;
  const desc={id:batchId,batchId,
    name:name(d.name,160),title:name(d.title||d.name,160),
    description:name(d.description,160000),
    shortDescription:name(d.shortDescription||d.description,160000),
    language:name(d.language,40),imageUrl:goodImage(d.imageUrl),
    startDate:name(d.startDate,40),endDate:name(d.endDate,40),
    subtitle:name(d.subtitle,300),exam:name(d.exam,80)};
  const seen=new Set<string>();
  if(!value.subjects.items.length||value.subjects.items.length>250)return null;
  const subjects=value.subjects.items.map((entry:unknown)=>{
    if(!goodItem(entry))return null;
    const r=entry as Record<string,unknown>;
    const id=name(r.id,24),subName=name(r.name,180);
    if(!ID.test(id)||!subName||seen.has(id))return null;
    seen.add(id);
    return {id,subjectId:id,batchSubjectId:id,name:subName,title:subName,
      subject:name(r.subject||subName,180),slug:name(r.slug,180),
      displayOrder:Number.isSafeInteger(r.displayOrder)?r.displayOrder:0,
      tagCount:Number.isSafeInteger(r.tagCount)?r.tagCount:0,
      lectureCount:Number.isSafeInteger(r.lectureCount)?r.lectureCount:0,
      isResources:r.isResources===true};
  });
  if(subjects.some(x=>x===null))return null;
  const output:R2Snapshot={state:value.state,
    description:{success:true,data:desc},
    subjects:{success:true,batchId,items:subjects as Record<string,unknown>[]}};

  if(value.state==="LIVE"){
    // LIVE must never contain pre-archived Tests or Infinity.
    if("tests" in value || "infinity" in value)return null;
    return output;
  }
  if(!goodItem(value.tests)||value.tests.batchId!==batchId||
    !Array.isArray(value.tests.items)||!goodItem(value.infinity)||
    value.infinity.batchId!==batchId||value.infinity.level!=="overview"||
    !Array.isArray(value.infinity.items))return null;
  if(value.tests.items.length>5000||value.infinity.items.length>250)return null;
  const testsAvailable=value.tests.success===true;
  const infinityAvailable=value.infinity.success===true;
  if(!testsAvailable&&!infinityAvailable)return output;
  const testIds=new Set<string>();
  const tests=value.tests.items.map((entry:unknown)=>{
    if(!goodItem(entry))return null;
    const r=entry as Record<string,unknown>;
    const id=name(r.id,24),title=name(r.name||r.title,180);
    if(!ID.test(id)||!title||testIds.has(id))return null;
    testIds.add(id);
    const nonnegative=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0?Number(v):0;
    return {id,_id:id,testId:id,name:title,title,
      totalQuestions:nonnegative(r.totalQuestions),totalMarks:nonnegative(r.totalMarks),
      maxDuration:nonnegative(r.maxDuration),startTime:name(r.startTime,40),
      endTime:name(r.endTime,40),type:name(r.type,50),categoryName:name(r.categoryName,100)};
  });
  if(tests.some(x=>x===null))return null;
  const infinity=value.infinity.items.map((entry:unknown)=>{
    if(!goodItem(entry))return null;
    const r=entry as Record<string,unknown>;
    const id=name(r.id,24),title=name(r.title,200);
    if(!ID.test(id)||!title)return null;
    return {id,title,subtitle:name(r.subtitle,280),type:name(r.type,60),
      section:name(r.section,80),imageUrl:goodImage(r.imageUrl),
      fallbackImageUrl:goodImage(r.fallbackImageUrl)};
  });
  if(infinity.some(x=>x===null))return null;
  // A batch switches to END when its dated course ends. If the public
  // Test/Infinity source is temporarily unavailable, only the missing tab
  // uses its existing API fallback; never pretend an empty list was fetched.
  if(testsAvailable)output.tests={success:true,batchId,
    tests:tests as Record<string,unknown>[]};
  if(infinityAvailable)output.infinity={success:true,batchId,level:"overview",
    items:infinity as Record<string,unknown>[]};
  return output;
}

// Single R2 GET shared by batch identity resolution and tab hydration.
// Successful entries stay in memory for 2 min; short negative caching prevents
// immediate duplicate 404/CORS probes before the old API fallback.
const stored=new Map<string,{at:number;value:R2Snapshot|null}>();
const inflight=new Map<string,Promise<R2Snapshot|null>>();
export async function tryBatchAllR2(batchId:string,signal?:AbortSignal)
  :Promise<R2Snapshot|null> {
  const base=configuredBase();
  if(!base||!ID.test(batchId)||signal?.aborted)return null;
  const key=base+"/"+batchId;
  const previous=stored.get(key);
  if(previous && Date.now()-previous.at<(previous.value?120000:30000))
    return previous.value;
  let work=inflight.get(key);
  if(!work) {
    const url=base+"/"+encodeURIComponent(ROOT)+"/by-id/"+batchId+".json";
    work=(async()=>{
      try {
        const response=await fetch(url,{method:"GET",credentials:"omit",
          cache:"default",headers:{Accept:"application/json"}});
        if(!response.ok || !(response.headers.get("content-type")||"")
          .toLowerCase().includes("json"))return null;
        const bytes=Number(response.headers.get("content-length")||0);
        if(bytes>MAX_RESPONSE_BYTES)return null;
        const raw=await response.text();
        if(raw.length>MAX_RESPONSE_BYTES)return null;
        return validatePublicSnapshot(JSON.parse(raw),batchId);
      }catch{return null}
    })();
    inflight.set(key,work);
    void work.then(value=>{
      if(stored.size>24)stored.delete(stored.keys().next().value!);
      stored.set(key,{at:Date.now(),value});
    }).finally(()=>inflight.delete(key));
  }
  const record=await work;
  return signal?.aborted?null:record;
}

// Exported for focused local and CI fixture tests.
export {validatePublicSnapshot};
