// CDN-first public batch metadata ONLY. Never treat CDN as authorization for
// video, paid notes, test attempts, student profile or private resources.
// The lookup uses a FIXED by-id key; R2 has object prefixes, not directories.
const ID=/^[a-f0-9]{24}$/;
const SOURCE="pwmax-batchmetadata-public-v1";
const MAX_RESPONSE_BYTES=3_000_000;

export type PublicBatchMetadata={
  state:"LIVE"|"END";
  batchId:string;
  complete:boolean;
  name:string;
  description:{success:true;data:Record<string,unknown>};
  subjects:{success:true;batchId:string;items:Record<string,unknown>[];subjects:Record<string,unknown>[]};
  tests?:{success:true;batchId:string;items:Record<string,unknown>[];tests:Record<string,unknown>[]};
  testSyllabi:Record<string,string>;
};
const stored=new Map<string,{at:number;value:PublicBatchMetadata|null}>();
const inflight=new Map<string,Promise<PublicBatchMetadata|null>>();

export function publicBatchCdnBase(){
  const raw=String(process.env.NEXT_PUBLIC_BATCH_ALL_CDN_BASE||"").trim();
  try {
    const url=new URL(raw);
    if(url.protocol!=="https:"||url.hostname!=="batch-all.pwmax.live"||
       url.port||url.username||url.password||url.pathname!=="/"||
       url.hash||url.search)return "";
    return url.origin;
  }catch{return ""}
}
export function batchMetadataCdnUrl(id:string){
  if(!ID.test(id))return "";
  const base=publicBatchCdnBase();
  return base?base+"/BATCH(ALL)/by-id/"+id+".json":"";
}
function txt(v:unknown,max=180){
  return typeof v==="string"?v.trim().slice(0,max):"";
}
function natural(v:unknown){
  return typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:0;
}
function goodObj(x:unknown):x is Record<string,unknown>{
  return Boolean(x&&typeof x==="object"&&!Array.isArray(x));
}
export function validateBatchMetadata(doc:unknown,id:string):PublicBatchMetadata|null{
  if(!ID.test(id)||!goodObj(doc)||doc.success!==true||
    doc.source!==SOURCE||doc.schemaVersion!==1||
    doc.batchId!==id||!["LIVE","END"].includes(String(doc.state))||
    doc.description===null||!goodObj(doc.description)||
    !goodObj(doc.description.data)||doc.description.data.id!==id||
    !goodObj(doc.subjects)||doc.subjects.batchId!==id||
    !Array.isArray(doc.subjects.items))return null;

  const d=doc.description.data;
  const name=txt(d.name,160),description=txt(d.description,160000);
  if(!name||!description)return null;

  const subjSeen=new Set<string>();
  const subjects:Record<string,unknown>[]=[];
  for(const item of doc.subjects.items){
    if(!goodObj(item))return null;
    const sid=txt(item.id,24),title=txt(item.name,180);
    if(!ID.test(sid)||!title||subjSeen.has(sid))return null;
    subjSeen.add(sid);
    subjects.push({
      id:sid,batchSubjectId:sid,subjectId:sid,name:title,title,
      slug:txt(item.slug,180),subject:txt(item.subject,180),
      displayOrder:natural(item.displayOrder),
      tagCount:natural(item.tagCount),
      lectureCount:natural(item.lectureCount),
      isResources:item.isResources===true
    });
  }
  if(!subjects.length||subjects.length>250)return null;
  const safeDescription:Record<string,unknown>={
    id,batchId:id,name,description,shortDescription:description,
    title:txt(d.title,160)||name,
    language:txt(d.language,40),subtitle:txt(d.subtitle,300),
    exam:txt(d.exam,80),startDate:txt(d.startDate,40),
    endDate:txt(d.endDate,40)
  };
  const image=txt(d.imageUrl,450);
  if(/^https:\/\/static\.pw\.live\//i.test(image))safeDescription.imageUrl=image;

  const out:PublicBatchMetadata={
    state:doc.state as "LIVE"|"END",batchId:id,complete:false,name,
    description:{success:true,data:safeDescription},
    subjects:{success:true,batchId:id,items:subjects,subjects},
    testSyllabi:{}
  };
  if(doc.tests!==undefined){
    if(!goodObj(doc.tests)||doc.tests.batchId!==id||
       !Array.isArray(doc.tests.items)||doc.tests.items.length>5000)return null;
    const ids=new Set<string>();
    const tests:Record<string,unknown>[]=[];
    for(const row of doc.tests.items){
      if(!goodObj(row))return null;
      const tid=txt(row.id,24),title=txt(row.title||row.name,180);
      if(!ID.test(tid)||!title||ids.has(tid))return null;
      ids.add(tid);
      tests.push({
        id:tid,_id:tid,testId:tid,name:title,title,
        totalQuestions:natural(row.totalQuestions),totalMarks:natural(row.totalMarks),
        maxDuration:natural(row.maxDuration),startTime:txt(row.startTime,40),
        endTime:txt(row.endTime,40),type:txt(row.type,50),
        categoryName:txt(row.categoryName,100)
      });
    }
    out.tests={success:true,batchId:id,items:tests,tests};
    if(doc.testSyllabi!==undefined){
      if(!goodObj(doc.testSyllabi))return null;
      for(const [key,raw] of Object.entries(doc.testSyllabi)){
        if(!ids.has(key)||typeof raw!=="string")continue;
        const value=raw.trim().slice(0,24000);
        if(value&&!/[<>]/.test(value))out.testSyllabi[key]=value;
      }
    }
  }
  if(doc.complete===true){
    if(out.state!=="END"||!out.tests||
       out.tests.items.some(row=>!out.testSyllabi[String(row.id)]))return null;
    out.complete=true;
  }
  return out;
}

export async function tryBatchMetadataR2(id:string,signal?:AbortSignal)
  :Promise<PublicBatchMetadata|null> {
  const url=batchMetadataCdnUrl(id);
  if(!url||signal?.aborted)return null;
  const previous=stored.get(url);
  if(previous&&Date.now()-previous.at<
    (previous.value?5*60_000:30_000))return previous.value;
  let work=inflight.get(url);
  if(!work){
    work=(async()=>{
      try{
        const response=await fetch(url,{
          credentials:"omit",cache:"default",headers:{accept:"application/json"}
        });
        if(!response.ok||!(response.headers.get("content-type")||"")
          .toLowerCase().includes("json"))return null;
        if(Number(response.headers.get("content-length")||0)>MAX_RESPONSE_BYTES)
          return null;
        const body=await response.text();
        if(new TextEncoder().encode(body).length>MAX_RESPONSE_BYTES)return null;
        return validateBatchMetadata(JSON.parse(body),id);
      }catch{return null}
    })();
    inflight.set(url,work);
    void work.then(value=>{
      if(stored.size>32)stored.delete(stored.keys().next().value!);
      stored.set(url,{at:Date.now(),value});
    }).finally(()=>inflight.delete(url));
  }
  const value=await work;
  return signal?.aborted?null:value;
}
