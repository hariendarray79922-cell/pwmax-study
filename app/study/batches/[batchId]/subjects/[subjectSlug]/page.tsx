"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Params = Record<string, string | string[]>;
type TabKey = "chapters" | "study-material" | "digital-books";
type TopicItem = { id:string; title:string; lectureDone:number; lectureTotal:number; dppDone:number; dppTotal:number; raw:any };
type BookItem = { id:string; title:string; imageUrl:string; url:string; raw:any };
type CacheRow<T> = { at:number; data:T };

const PAGE_CACHE_TTL = 30 * 60 * 1000;
const topicCache = new Map<string, CacheRow<TopicItem[]>>();
const bookCache = new Map<string, CacheRow<BookItem[]>>();
const SESSION_CACHE_PREFIX = "pwmax_subject_v2";

function readSessionCache<T>(key:string):CacheRow<T>|null{
  if(typeof window==="undefined") return null;
  try{
    const storageKey=`${SESSION_CACHE_PREFIX}:${key}`;
    const raw=window.sessionStorage.getItem(storageKey);
    if(!raw) return null;
    const parsed=JSON.parse(raw) as CacheRow<T>;
    if(!parsed || !Number.isFinite(Number(parsed.at)) || Date.now()-Number(parsed.at)>=PAGE_CACHE_TTL){
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    return parsed;
  }catch{return null}
}
function writeSessionCache<T>(key:string,data:T){
  if(typeof window==="undefined") return;
  try{window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}:${key}`,JSON.stringify({at:Date.now(),data}))}catch{}
}

function firstText(...values:any[]){
  for(const value of values){
    if(value===0) return "0";
    if(value==null) continue;
    if(typeof value==="string" || typeof value==="number"){
      const s=String(value).trim(); if(s) return s;
    } else if(typeof value==="object"){
      const s=String(value?.name ?? value?.title ?? value?.label ?? value?.value ?? "").trim(); if(s) return s;
    }
  }
  return "";
}
function n(...values:any[]){ for(const v of values){ const x=Number(v); if(Number.isFinite(x)&&x>=0) return Math.floor(x) } return 0 }
function param(params:Params,key:string){ const v=params?.[key]; return Array.isArray(v)?(v[0]||""):String(v||"") }
function cleanId(raw:any){ return firstText(raw?._id,raw?.id,raw?.tagId,raw?.topicId,raw?.chapterId,raw?.slug) }
function pretty(slug:string){ try{return decodeURIComponent(slug).replace(/[-_]+/g," ").replace(/\b\w/g,m=>m.toUpperCase())}catch{return slug} }

function extractArray(payload:any):any[]{
  const seen=new Set<any>();
  function walk(v:any,depth=0):any[]{
    if(depth>7||v==null) return [];
    if(Array.isArray(v)) return v;
    if(typeof v!=="object"||seen.has(v)) return [];
    seen.add(v);
    for(const k of ["data","items","results","topics","books","chapters"]){ if(Array.isArray(v?.[k])) return v[k] }
    for(const child of Object.values(v)){ if(Array.isArray(child)&&child.length) return child }
    for(const child of Object.values(v)){ if(child&&typeof child==="object"){ const found=walk(child,depth+1); if(found.length) return found } }
    return [];
  }
  return walk(payload);
}

function topicCounts(raw:any){
  const srcs=[raw,raw?.counts,raw?.count,raw?.stats,raw?.statistics,raw?.contentCounts,raw?.contentCount,raw?.progress,raw?.completion,raw?.meta].filter(Boolean);
  let lectureTotal=0,lectureDone=0,dppTotal=0,dppDone=0;
  for(const s of srcs){
    lectureTotal=Math.max(lectureTotal,n(s?.lectureCount,s?.lecturesCount,s?.lectureTotal,s?.totalLectures,s?.totalLecture,s?.classesCount,s?.totalClasses,s?.videoCount,Array.isArray(s?.lectures)?s.lectures.length:undefined));
    lectureDone=Math.max(lectureDone,n(s?.completedLectures,s?.lectureCompleted,s?.completedLectureCount,s?.watchedLectures,s?.watchedLectureCount,s?.lectureProgress?.completed));
    dppTotal=Math.max(dppTotal,n(s?.dppCount,s?.dppsCount,s?.dppTotal,s?.totalDpp,s?.totalDPP,s?.totalDpps,s?.exerciseCount,s?.totalExercises,Array.isArray(s?.dpps)?s.dpps.length:undefined,Array.isArray(s?.exercises)?s.exercises.length:undefined));
    dppDone=Math.max(dppDone,n(s?.completedDpp,s?.completedDPP,s?.dppCompleted,s?.completedDppCount,s?.attemptedDpp,s?.attemptedDPP,s?.exerciseCompleted));
  }
  return {lectureDone,lectureTotal,dppDone,dppTotal};
}
function normalizeTopic(raw:any,index:number):TopicItem{
  return {id:cleanId(raw)||`topic-${index+1}`,title:firstText(raw?.name,raw?.title,raw?.topic,raw?.tagName,raw?.topicName,raw?.chapterName,raw?.displayName,raw?.label,`Chapter ${index+1}`),...topicCounts(raw),raw};
}
function normalizeBook(raw:any,index:number):BookItem{
  return {id:cleanId(raw)||`book-${index+1}`,title:firstText(raw?.name,raw?.title,raw?.bookName,raw?.displayName,`Digital Book ${index+1}`),imageUrl:firstText(raw?.imageUrl,raw?.coverImageUrl,raw?.thumbnail,raw?.image,raw?.cover),url:firstText(raw?.url,raw?.bookUrl,raw?.pdfUrl,raw?.fileUrl,raw?.downloadUrl),raw};
}
async function fetchJson(url:string,signal?:AbortSignal){
  const r=await fetch(url,{credentials:"include",cache:"no-store",signal}); let p:any=null; try{p=await r.json()}catch{}
  if(!r.ok) throw new Error(firstText(p?.message,p?.error,`Request failed (${r.status})`)); return p;
}

function Icon({name}:{name:string}){
  const c={width:20,height:20,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,strokeLinecap:"round" as const,strokeLinejoin:"round" as const,"aria-hidden":true};
  if(name==="study") return <svg {...c}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z"/></svg>;
  if(name==="batches") return <svg {...c}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>;
  if(name==="my") return <svg {...c}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>;
  if(name==="telegram") return <svg {...c}><path d="M22 2 9.5 14.5"/><path d="m22 2-7 20-5.5-7.5L2 9z"/></svg>;
  if(name==="heart") return <svg {...c}><path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/></svg>;
  if(name==="test") return <svg {...c}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2"/></svg>;
  if(name==="cap") return <svg {...c}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/><path d="M21 8v6"/></svg>;
  return <svg {...c}><path d="M4 5h16v14H4z"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16c.8-2 4.2-2 5 0M14 9h3M14 13h3"/></svg>;
}

function Sidebar({open,close}:{open:boolean;close:()=>void}){
  const path=usePathname();
  const items=[
    ["/study","Study","study"],["/study/batches","Batches","batches"],["/study/my-batches","My Batches","my"],
    ["https://t.me/pw_max_official","Join Telegram","telegram"],["/study/donate","Donate Batch","heart"],["/study/tests","Test Series","test"],["/study/contact","Contact Us","contact"]
  ];
  return <><button className={`backdrop ${open?"show":""}`} onClick={close} aria-label="Close menu"/><aside className={`side ${open?"open":""}`}><div className="brand"><img src="/logo.png" alt="PW MAX"/><strong>PW MAX</strong><span className="brand-cap"><Icon name="cap"/></span></div><nav>{items.map(([href,label,icon])=>{
    const ext=href.startsWith("http"); const active=!ext && (path===href || (href==="/study/batches"&&path.startsWith("/study/batches/")));
    return ext?<a key={label} href={href} target="_blank" rel="noreferrer"><Icon name={icon}/><span>{label}</span></a>:<Link key={label} href={href} className={active?"active":""} onClick={close}><Icon name={icon}/><span>{label}</span></Link>;
  })}</nav></aside></>;
}

function Shell({children,onBack}:{children:ReactNode;onBack:()=>void}){
  const [menu,setMenu]=useState(false); const [online,setOnline]=useState(true);
  useEffect(()=>{const u=()=>setOnline(navigator.onLine);u();window.addEventListener("online",u);window.addEventListener("offline",u);return()=>{window.removeEventListener("online",u);window.removeEventListener("offline",u)}},[]);
  return <div className="app"><Sidebar open={menu} close={()=>setMenu(false)}/><div className="main"><header className="top"><button className="hamb" onClick={()=>setMenu(true)}>☰</button><button className="back" onClick={onBack}>‹ <span>Back</span></button><div className="right"><span className={`online ${online?"":"off"}`}><i/>{online?"Online":"Offline"}</span><strong>PW MAX</strong><span className="avatar">PM</span></div></header><main className="content">{children}</main></div></div>;
}

function TopicSkeleton(){return <div className="topic-card skeleton-card"><div className="sk tag"/><div className="sk title"/><div className="sk meta"/></div>}

export default function SubjectPage(){
  const router=useRouter(); const params=useParams<Params>(); const batchId=param(params,"batchId"); const subjectSlug=param(params,"subjectSlug"); const subjectName=useMemo(()=>pretty(subjectSlug),[subjectSlug]);
  const [tab,setTab]=useState<TabKey>("chapters"); const [topics,setTopics]=useState<TopicItem[]>([]); const [materials,setMaterials]=useState<TopicItem[]>([]); const [books,setBooks]=useState<BookItem[]>([]);
  const [loading,setLoading]=useState<Record<TabKey,boolean>>({chapters:true,"study-material":false,"digital-books":false}); const [loaded,setLoaded]=useState<Record<TabKey,boolean>>({chapters:false,"study-material":false,"digital-books":false}); const [error,setError]=useState<Record<TabKey,string>>({chapters:"","study-material":"","digital-books":""});
  const ctrls=useRef<Partial<Record<TabKey,AbortController>>>({});
  const patch=useCallback((k:TabKey,p:Partial<{loading:boolean;loaded:boolean;error:string}>)=>{if(p.loading!==undefined)setLoading(s=>({...s,[k]:p.loading!}));if(p.loaded!==undefined)setLoaded(s=>({...s,[k]:p.loaded!}));if(p.error!==undefined)setError(s=>({...s,[k]:p.error!}))},[]);

  const loadTopics=useCallback(async(k:"chapters"|"study-material",force=false)=>{
    if(!batchId||!subjectSlug)return; const tag=k==="study-material"?"STUDY_MATERIAL":"UNITS"; const key=`${batchId}|${subjectSlug}|${tag}`;
    const memory=topicCache.get(key);
    const c=!force && memory && Date.now()-memory.at<PAGE_CACHE_TTL ? memory : (!force ? readSessionCache<TopicItem[]>(`topics:${key}`) : null);
    if(c){topicCache.set(key,c);k==="chapters"?setTopics(c.data):setMaterials(c.data);patch(k,{loading:false,loaded:true,error:""});return}
    ctrls.current[k]?.abort(); const ctl=new AbortController(); ctrls.current[k]=ctl; patch(k,{loading:true,error:""});
    try{const q=new URLSearchParams({batchId,subjectSlug,batchTagType:tag,page:"1",limit:"100"}); const p=await fetchJson(`/api/subject-topics?${q}`,ctl.signal); const items=extractArray(p).map(normalizeTopic); topicCache.set(key,{at:Date.now(),data:items}); writeSessionCache(`topics:${key}`,items); k==="chapters"?setTopics(items):setMaterials(items); patch(k,{loading:false,loaded:true,error:""})}
    catch(e:any){if(e?.name!=="AbortError")patch(k,{loading:false,loaded:true,error:firstText(e?.message,"Could not load subject")})}
  },[batchId,subjectSlug,patch]);

  const loadBooks=useCallback(async(force=false)=>{
    if(!batchId||!subjectSlug)return; const key=`${batchId}|${subjectSlug}|books`;
    const memory=bookCache.get(key);
    const c=!force && memory && Date.now()-memory.at<PAGE_CACHE_TTL ? memory : (!force ? readSessionCache<BookItem[]>(`books:${key}`) : null);
    if(c){bookCache.set(key,c);setBooks(c.data);patch("digital-books",{loading:false,loaded:true,error:""});return}
    ctrls.current["digital-books"]?.abort(); const ctl=new AbortController(); ctrls.current["digital-books"]=ctl; patch("digital-books",{loading:true,error:""});
    try{const q=new URLSearchParams({batchId,subjectSlug,page:"1",limit:"50"});const p=await fetchJson(`/api/digital-books?${q}`,ctl.signal);const items=extractArray(p).map(normalizeBook);bookCache.set(key,{at:Date.now(),data:items});writeSessionCache(`books:${key}`,items);setBooks(items);patch("digital-books",{loading:false,loaded:true,error:""})}
    catch(e:any){if(e?.name!=="AbortError")patch("digital-books",{loading:false,loaded:true,error:firstText(e?.message,"Could not load digital books")})}
  },[batchId,subjectSlug,patch]);

  useEffect(()=>{if(!batchId||!subjectSlug)return;setTopics([]);setMaterials([]);setBooks([]);setLoaded({chapters:false,"study-material":false,"digital-books":false});setLoading({chapters:true,"study-material":false,"digital-books":false});setError({chapters:"","study-material":"","digital-books":""});void loadTopics("chapters",false);return()=>Object.values(ctrls.current).forEach(c=>c?.abort())},[batchId,subjectSlug,loadTopics]);
  useEffect(()=>{if(tab==="chapters"&&!loaded.chapters&&!loading.chapters)void loadTopics("chapters");if(tab==="study-material"&&!loaded["study-material"]&&!loading["study-material"])void loadTopics("study-material");if(tab==="digital-books"&&!loaded["digital-books"]&&!loading["digital-books"])void loadBooks()},[tab,loaded,loading,loadTopics,loadBooks]);
  useEffect(()=>{if(!loaded.chapters||loaded["study-material"])return;const t=window.setTimeout(()=>void loadTopics("study-material"),350);return()=>clearTimeout(t)},[loaded,loadTopics]);

  const openTopic=(item:TopicItem)=>router.push(`/study/batches/${encodeURIComponent(batchId)}/subjects/${encodeURIComponent(subjectSlug)}/${encodeURIComponent(item.id)}`,{scroll:false});
  const list=tab==="study-material"?materials:topics;

  return <Shell onBack={()=>router.back()}><section className="subject-page" data-pw-version="subject-slug-v2-reload-sidebar-16px">
    <div className="subject-name"><span>Subject</span><h1>{subjectName}</h1></div>
    <div className="tabs"><button className={tab==="chapters"?"active":""} onClick={()=>setTab("chapters")}>Chapters</button><button className={tab==="study-material"?"active":""} onClick={()=>setTab("study-material")}>Study Material</button><button className={tab==="digital-books"?"active":""} onClick={()=>setTab("digital-books")}>Digital Books</button></div><div className="divider"/>
    {tab!=="digital-books"?<section className="area">{loading[tab]||!loaded[tab]?<div className="topic-grid">{Array.from({length:6}).map((_,i)=><TopicSkeleton key={i}/>)}</div>:error[tab]?<div className="state"><strong>Could not load.</strong><span>{error[tab]}</span><button onClick={()=>void loadTopics(tab as any,true)}>Retry</button></div>:list.length===0?<div className="state">No {tab==="chapters"?"chapters":"study material"} available yet.</div>:<div className="topic-grid">{list.map((item,i)=><button type="button" className="topic-card" key={`${item.id}-${i}`} onClick={()=>openTopic(item)}><span className="chapter-tag">CH - {String(i+1).padStart(2,"0")}</span><div className="topic-main"><h2 title={item.title}>{item.title}</h2><span className="arrow">›</span></div><p className="topic-meta">Lecture: <strong>{item.lectureDone}</strong>/{item.lectureTotal}<span>•</span>DPP: <strong>{item.dppDone}</strong>/{item.dppTotal}</p></button>)}</div>}</section>:<section className="area">{loading["digital-books"]||!loaded["digital-books"]?<div className="book-grid">{Array.from({length:6}).map((_,i)=><div className="book-card skeleton-card" key={i}><div className="sk book"/><div className="sk book-title"/></div>)}</div>:error["digital-books"]?<div className="state"><strong>Could not load digital books.</strong><span>{error["digital-books"]}</span><button onClick={()=>void loadBooks(true)}>Retry</button></div>:books.length===0?<div className="state">No digital books available yet.</div>:<div className="book-grid">{books.map(b=><a key={b.id} className="book-card" href={b.url||"#"} target={b.url?"_blank":undefined} rel={b.url?"noreferrer":undefined} onClick={e=>{if(!b.url)e.preventDefault()}}><div className="book-cover">{b.imageUrl?<img src={b.imageUrl} alt="" loading="lazy" decoding="async"/>:<span>📘</span>}</div><h2>{b.title}</h2></a>)}</div>}</section>}
  </section><style jsx global>{`
    :root{--bg:#f7f9fc;--panel:#fff;--text:#171a1f;--muted:#6b7280;--line:#e1e5ea;--brand:#5b50f6}
    *{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}button{font:inherit;color:inherit}a{color:inherit;text-decoration:none}
    .app{min-height:100vh;background:#fff}.side{position:fixed;inset:0 auto 0 0;z-index:40;width:218px;border-right:1px solid #dfe3e8;background:#fff}.brand{height:56px;padding:0 14px;display:flex;align-items:center;gap:9px;border-bottom:1px solid #e4e7eb;font-size:14.5px}.brand img{width:32px;height:32px;object-fit:contain}.brand span{margin-left:auto}.side nav{display:grid;gap:2px;padding:9px 6px}.side nav a{min-height:38px;padding:0 12px;display:flex;align-items:center;gap:10px;border-radius:7px;font-size:12.5px;font-weight:500}.side nav a.active{background:#252a31;color:#fff}.main{min-height:100vh;margin-left:218px}.top{height:56px;padding:0 16px 0 20px;position:sticky;top:0;z-index:30;display:flex;align-items:center;border-bottom:1px solid #dfe3e8;background:rgba(255,255,255,.97);backdrop-filter:blur(8px)}.back,.hamb{border:0;background:transparent;cursor:pointer}.back{display:flex;align-items:center;gap:7px;font-size:12px}.hamb{display:none;font-size:20px}.right{margin-left:auto;display:flex;align-items:center;gap:10px}.right strong{font-size:11px}.online{min-height:25px;padding:0 8px;display:inline-flex;align-items:center;gap:5px;border:1px solid #bbf7d0;border-radius:999px;background:#f0fdf4;color:#166534;font-size:9px;font-weight:700}.online i{width:6px;height:6px;border-radius:50%;background:#22c55e}.online.off{border-color:#fecaca;background:#fff1f2;color:#b91c1c}.online.off i{background:#ef4444}.avatar{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:#f1f5f9;font-size:10px;font-weight:700}.content{min-height:calc(100vh - 56px);background:#fff}.subject-page{min-height:calc(100vh - 56px);background:#fff}.subject-name{display:none}
    .tabs{height:64px;display:flex;align-items:flex-end;gap:32px;overflow-x:auto;scrollbar-width:none;border:0;padding:0 2px}.tabs::-webkit-scrollbar{display:none}.tabs button{height:64px;padding:0 0 20px;position:relative;border:0;background:transparent;color:#737373;font-size:16px;font-weight:500;cursor:pointer;white-space:nowrap}.tabs button.active{color:var(--brand);font-weight:650}.tabs button.active:after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;border-radius:4px 4px 0 0;background:var(--brand)}.divider{height:1px;background:#e3e5e8}.area{padding:36px 0 50px}.topic-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.topic-card{min-width:0;min-height:118px;padding:15px 14px;display:flex;flex-direction:column;align-items:stretch;text-align:left;border:1px solid #e1e3e6;border-radius:12px;background:#fff;cursor:pointer;transition:.15s}.topic-card:hover{border-color:#d4d7dc;box-shadow:0 4px 14px rgba(15,23,42,.06);transform:translateY(-1px)}.chapter-tag{width:max-content;padding:2px 4px;border-radius:3px;background:#f3f6ff;color:#1664e8;font-size:12px;line-height:16px;font-weight:700}.topic-main{margin-top:11px;display:flex;align-items:center;gap:10px}.topic-main h2{min-width:0;margin:0;flex:1;overflow:hidden;color:#1b1d22;font-size:20px;line-height:26px;font-weight:650;white-space:nowrap;text-overflow:ellipsis}.arrow{flex:0 0 auto;color:#777;font-size:31px;line-height:20px;font-weight:300}.topic-meta{margin:11px 0 0;display:flex;align-items:center;gap:5px;color:#747474;font-size:13px;line-height:18px}.topic-meta strong{color:#292929;font-weight:700}.book-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}.book-card{min-width:0;padding:12px;border:1px solid #e1e3e6;border-radius:12px;background:#fff}.book-cover{aspect-ratio:4/5;display:grid;place-items:center;overflow:hidden;border-radius:8px;background:#f5f7fa;font-size:42px}.book-cover img{width:100%;height:100%;object-fit:contain}.book-card h2{margin:11px 2px 2px;font-size:13px;line-height:18px;font-weight:700}.state{min-height:120px;padding:24px;display:grid;place-items:center;gap:8px;border:1px dashed #d7dce2;border-radius:12px;color:#667085;text-align:center;font-size:13px}.state button{min-height:34px;padding:0 15px;border:0;border-radius:6px;background:#111827;color:#fff;font-size:11px;font-weight:700;cursor:pointer}.skeleton-card{pointer-events:none}.sk{border-radius:5px;background:linear-gradient(90deg,#f1f4f7 25%,#e7ebf0 37%,#f1f4f7 63%);background-size:400% 100%;animation:shimmer 1.2s ease infinite}.sk.tag{width:52px;height:18px}.sk.title{width:76%;height:21px;margin-top:15px}.sk.meta{width:50%;height:13px;margin-top:14px}.sk.book{width:100%;aspect-ratio:4/5}.sk.book-title{width:78%;height:14px;margin-top:12px}@keyframes shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}.backdrop{display:none;position:fixed;inset:0;z-index:39;border:0;background:rgba(15,23,42,.38)}
    @media(min-width:901px){.tabs,.area{padding-left:2px;padding-right:2px}}
    @media(max-width:1100px){.topic-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.book-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
    @media(max-width:900px){.side{transform:translateX(-102%);transition:transform .2s}.side.open{transform:translateX(0)}.backdrop.show{display:block}.main{margin-left:0}.hamb{display:block;margin-right:9px}.top{padding-left:11px}.content{padding:0 12px}.tabs{gap:24px}.area{padding-top:24px}}
    @media(max-width:680px){.right strong{display:none}.topic-grid{grid-template-columns:1fr}.book-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.tabs{height:58px;gap:26px}.tabs button{height:58px;padding-bottom:17px;font-size:14px}.topic-card{min-height:108px;padding:13px}.topic-main h2{font-size:17px;line-height:22px}.topic-meta{font-size:12px}}
    @media(max-width:430px){.online{display:none}.content{padding:0 10px}.book-grid{gap:10px}}

    /* v2: refresh-safe cache + 16px sidebar */
    .brand{font-size:16px!important;font-weight:700!important}
    .brand strong{font-size:16px!important;font-weight:750!important;letter-spacing:-.01em}
    .brand-cap{margin-left:auto!important;display:grid!important;place-items:center!important;color:#111827!important}
    .brand-cap svg{width:20px!important;height:20px!important;stroke-width:2!important}
    .side nav{gap:3px!important;padding:10px 7px!important}
    .side nav a{min-height:42px!important;padding:0 12px!important;gap:11px!important;font-size:16px!important;line-height:20px!important;font-weight:550!important}
    .side nav a svg{width:20px!important;height:20px!important;min-width:20px!important;stroke-width:2!important}
    .side nav a.active{font-weight:650!important}
    .back{font-size:14px!important;font-weight:500!important}
    @media(max-width:900px){.side nav a{min-height:43px!important;font-size:16px!important}.brand strong{font-size:16px!important}}
  `}</style></Shell>;
}
