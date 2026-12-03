"use client";

import Link from "next/link";
import StudySidebar from "../../../../../../components/StudySidebar";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Params = Record<string, string | string[]>;
type TabKey = "chapters" | "study-material" | "digital-books";
type TopicItem = { id:string; title:string; lectureDone:number; lectureTotal:number; dppDone:number; dppTotal:number; notesTotal:number; raw:any };
type BookItem = { id:string; bookId:string; title:string; imageUrl:string; url:string; locked:boolean; raw:any };
type NoticeItem = {
  id:string;
  title:string;
  message:string;
  createdAt:string;
  authorName:string;
  imageUrls:string[];
  raw:any;
};
type NoticeCacheData = {
  items:NoticeItem[];
  page:number;
  nextPage:number;
  hasMore:boolean;
};
type SubjectPageMode = "detecting" | "academic" | "feed";

type CapabilityCacheData = {
  mode:"academic"|"feed";
  topics:TopicItem[];
  materials:TopicItem[];
  books:BookItem[];
  notices:NoticeItem[];
  noticePage:number;
  noticeNextPage:number;
  noticeHasMore:boolean;
};

type CacheRow<T> = { at:number; data:T };

const PAGE_CACHE_TTL = 6 * 60 * 60 * 1000;
const DIGITAL_BOOK_CACHE_TTL = 24 * 60 * 60 * 1000;
const NOTICE_CACHE_TTL = 30 * 60 * 1000;
const topicCache = new Map<string, CacheRow<TopicItem[]>>();
const bookCache = new Map<string, CacheRow<BookItem[]>>();
const noticeCache = new Map<string, CacheRow<NoticeCacheData>>();
const capabilityCache = new Map<string, CacheRow<CapabilityCacheData>>();
const NOTICE_PAGE_SIZE = 80;
const LOCAL_CACHE_PREFIX = "pwmax_subject_v16_route_batch_scope";
const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";
const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";
const PUBLIC_API_BASE = "https://api.pwmax.live"; // Existing digital-book list only.
const SUBJECT_CDN = "https://api-v2.pwmax.live";

function apiRequestUrl(path:string){
  const request = new URL(path, SUBJECT_CDN);
  if(request.origin !== SUBJECT_CDN) throw new Error("Invalid subject API origin");
  const route=request.pathname;
  if(route==="/api/digital-books"){
    // The new endpoint supplies availability only, not the book list or access.
    return PUBLIC_API_BASE+route+request.search;
  }
  const target=new URL(route==="/api/batch-subjects"?"/api/batch-details":route,SUBJECT_CDN);
  const keys=route==="/api/batch-subjects"?["batchId"]:
    route==="/api/subject-topics"?["batchId","subjectId","batchTagType"]:
    route==="/api/digital-books-status"?["batchId","subjectId"]:
    route==="/api/batch-announcements"?["batchId","page","limit"]:null;
  if(!keys) throw new Error("Unsupported subject API");
  for(const key of keys){
    const value=request.searchParams.get(key);
    if(value!==null) target.searchParams.set(key,value);
  }
  return target.href;
}

function cacheTtlForKey(key:string){
  if(key.startsWith("books:")) return DIGITAL_BOOK_CACHE_TTL;
  if(key.startsWith("notices:") || key.startsWith("capability:")) return NOTICE_CACHE_TTL;
  return PAGE_CACHE_TTL;
}

function readPersistentCache<T>(_key:string):CacheRow<T>|null{
  // API payloads are not persisted in localStorage. Native HTTP ETag/CDN cache owns freshness.
  return null;
}

function writePersistentCache<T>(_key:string,_data:T){
  // Intentionally no-op: prevents stale cross-batch subject/book payloads in localStorage.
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
  let lectureTotal=0,lectureDone=0,dppTotal=0,dppDone=0,notesTotal=0;
  const seen=new Set<any>();

  const numberFrom=(value:any)=>{
    if(Array.isArray(value)) return value.length;
    if(typeof value==="number") return Number.isFinite(value)&&value>=0?Math.floor(value):0;
    if(typeof value==="string" && /^\\s*\\d+(?:\\.\\d+)?\\s*$/.test(value)){
      const x=Number(value);
      return Number.isFinite(x)&&x>=0?Math.floor(x):0;
    }
    if(value && typeof value==="object"){
      return n(value?.count,value?.total,value?.value,value?.length);
    }
    return 0;
  };

  const walk=(value:any,depth=0)=>{
    if(value==null || depth>6) return;

    if(Array.isArray(value)){
      let lectureRows=0,dppRows=0,noteRows=0;
      for(const item of value){
        const t=String(item?.contentType ?? item?.type ?? item?.content_type ?? item?.category ?? item?.name ?? "").toLowerCase();
        const declared=n(
          item?.count,
          item?.total,
          item?.totalCount,
          item?.contentCount,
          item?.totalContent,
          item?.quantity,
          item?.value
        );

        if(/lecture|video|class/.test(t)){
          if(declared>0) lectureTotal=Math.max(lectureTotal,declared);
          else lectureRows++;
        }else if(/dpp|exercise|quiz/.test(t)){
          if(declared>0) dppTotal=Math.max(dppTotal,declared);
          else dppRows++;
        }else if(/note|study.?material/.test(t)){
          if(declared>0) notesTotal=Math.max(notesTotal,declared);
          else noteRows++;
        }
      }
      lectureTotal=Math.max(lectureTotal,lectureRows);
      dppTotal=Math.max(dppTotal,dppRows);
      notesTotal=Math.max(notesTotal,noteRows);
      for(const item of value) walk(item,depth+1);
      return;
    }

    if(typeof value!=="object" || seen.has(value)) return;
    seen.add(value);

    for(const [key,child] of Object.entries(value)){
      const k=String(key).toLowerCase().replace(/[^a-z0-9]+/g,"");
      const amount=numberFrom(child);
      const completed=/(done|complete|completed|watched|attempted|progress)/.test(k);
      const ignoreTime=/(duration|time|timestamp|date)/.test(k);

      if(!ignoreTime && amount>=0){
        if(/(lecture|video|class)/.test(k)){
          if(completed) lectureDone=Math.max(lectureDone,amount);
          else lectureTotal=Math.max(lectureTotal,amount);
        }

        if(/(dpp|exercise|quiz)/.test(k)){
          if(completed) dppDone=Math.max(dppDone,amount);
          else dppTotal=Math.max(dppTotal,amount);
        }

        if(!completed && /(note|notes|studymaterial|materialcount|totalmaterial)/.test(k)){
          notesTotal=Math.max(notesTotal,amount);
        }
      }

      if(child && typeof child==="object") walk(child,depth+1);
    }
  };

  walk(raw);

  const srcs=[raw,raw?.counts,raw?.count,raw?.stats,raw?.statistics,raw?.contentCounts,raw?.contentCount,raw?.progress,raw?.completion,raw?.meta].filter(Boolean);
  for(const s of srcs){
    lectureTotal=Math.max(lectureTotal,n(s?.lectureCount,s?.lecturesCount,s?.lectureTotal,s?.totalLectures,s?.totalLecture,s?.classesCount,s?.totalClasses,s?.videoCount,s?.videosCount,s?.totalVideos,Array.isArray(s?.lectures)?s.lectures.length:undefined,Array.isArray(s?.videos)?s.videos.length:undefined));
    lectureDone=Math.max(lectureDone,n(s?.completedLectures,s?.lectureCompleted,s?.completedLectureCount,s?.watchedLectures,s?.watchedLectureCount,s?.lectureProgress?.completed));
    dppTotal=Math.max(dppTotal,n(s?.dppCount,s?.dppsCount,s?.dppTotal,s?.totalDpp,s?.totalDPP,s?.totalDpps,s?.exerciseCount,s?.exercisesCount,s?.totalExercises,Array.isArray(s?.dpps)?s.dpps.length:undefined,Array.isArray(s?.exercises)?s.exercises.length:undefined));
    dppDone=Math.max(dppDone,n(s?.completedDpp,s?.completedDPP,s?.dppCompleted,s?.completedDppCount,s?.attemptedDpp,s?.attemptedDPP,s?.exerciseCompleted));
    notesTotal=Math.max(notesTotal,n(s?.noteCount,s?.notesCount,s?.notesTotal,s?.totalNotes,s?.totalNote,s?.studyMaterialCount,s?.materialsCount,s?.totalStudyMaterials,Array.isArray(s?.notes)?s.notes.length:undefined,Array.isArray(s?.studyMaterials)?s.studyMaterials.length:undefined));
  }

  return {lectureDone,lectureTotal,dppDone,dppTotal,notesTotal};
}
function normalizeTopic(raw:any,index:number):TopicItem{
  return {id:cleanId(raw)||`topic-${index+1}`,title:firstText(raw?.name,raw?.title,raw?.topic,raw?.tagName,raw?.topicName,raw?.chapterName,raw?.displayName,raw?.label,`Chapter ${index+1}`),...topicCounts(raw),raw};
}
function normalizeBook(raw:any,index:number):BookItem{
  // IMPORTANT: Digital Books API has two IDs:
  // _id = batch/catalog mapping row, bookId = actual NCERT book used by /api/ncert-chapters.
  // Always route with bookId first.
  const bookId=firstText(raw?.bookId,raw?.book_id,raw?.id,raw?._id)||`book-${index+1}`;
  const imageUrl=firstText(
    raw?.imageUrl,
    raw?.coverImageUrl,
    raw?.coverImage?.fullUrl,
    raw?.coverImage?.url,
    raw?.thumbnail,
    raw?.image,
    raw?.cover
  ) || mediaUrl(raw?.coverImage);
  return {
    id:bookId,
    bookId,
    title:firstText(raw?.name,raw?.title,raw?.bookName,raw?.displayName,`Digital Book ${index+1}`),
    imageUrl,
    url:firstText(raw?.url,raw?.bookUrl,raw?.pdfUrl,raw?.fileUrl,raw?.downloadUrl,raw?.onelinkUrl),
    locked:Boolean(
      raw?.isLocked===true ||
      raw?.locked===true ||
      String(raw?.access||raw?.accessStatus||raw?.status||"").toUpperCase()==="LOCKED" ||
      (
        raw?.isPaid===true &&
        raw?.isPurchased!==true &&
        raw?.isAccessible!==true &&
        raw?.hasAccess!==true
      )
    ),
    raw
  };
}

function mediaUrl(value:any):string{
  if(!value) return "";

  if(typeof value==="string"){
    const raw=value.trim();
    if(!raw) return "";
    if(/^https?:\/\//i.test(raw) || raw.startsWith("/")) return raw;

    if(/\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(raw)){
      const clean=raw.replace(/^\/+/,"");
      if(clean.startsWith("ADMIN/")){
        return `https://static.pw.live/5eb393ee95fab7468a79d189/${clean}`;
      }
      return `https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/${clean}`;
    }
    return "";
  }

  if(Array.isArray(value)){
    for(const item of value){
      const found=mediaUrl(item);
      if(found) return found;
    }
    return "";
  }

  if(typeof value==="object"){
    const direct=firstText(
      value?.url,
      value?.imageUrl,
      value?.image_url,
      value?.fileUrl,
      value?.file_url,
      value?.downloadUrl,
      value?.download_url,
      value?.src
    );

    const found=mediaUrl(direct);
    if(found) return found;

    const base=firstText(
      value?.baseUrl,
      value?.base_url,
      value?.host,
      value?.fileBaseUrl
    );
    const key=firstText(
      value?.key,
      value?.path,
      value?.fileKey,
      value?.file_key,
      value?.name
    );

    if(base && key){
      return `${base.replace(/\/+$/,"")}/${key.replace(/^\/+/,"")}`;
    }

    return mediaUrl(
      value?.image ||
      value?.file ||
      value?.media ||
      value?.attachment
    );
  }

  return "";
}

function noticeImages(raw:any){
  const nested=raw?.announcement || raw?.notification || raw?.data || raw || {};
  const candidates=[
    raw?.imageUrl,raw?.image_url,raw?.image,raw?.images,
    raw?.banner,raw?.bannerUrl,raw?.thumbnail,raw?.thumbnailUrl,
    raw?.noticeImage,raw?.notificationImage,raw?.attachment,
    raw?.attachments,raw?.files,raw?.media,
    nested?.imageUrl,nested?.image_url,nested?.image,nested?.images,
    nested?.banner,nested?.bannerUrl,nested?.thumbnail,nested?.thumbnailUrl,
    nested?.noticeImage,nested?.notificationImage,nested?.attachment,
    nested?.attachments,nested?.files,nested?.media
  ];

  const urls:string[]=[];

  const add=(value:any)=>{
    if(Array.isArray(value)){
      value.forEach(add);
      return;
    }
    const url=mediaUrl(value);
    if(url && !urls.includes(url)) urls.push(url);
  };

  candidates.forEach(add);
  return urls;
}

function normalizeNotice(raw:any,index:number):NoticeItem{
  const nested=raw?.announcement || raw?.notification || raw?.data || raw || {};
  const author=raw?.createdBy || raw?.author || raw?.user || raw?.sender || nested?.createdBy || {};

  return {
    id:firstText(
      raw?._id,raw?.id,raw?.announcementId,
      nested?._id,nested?.id,nested?.announcementId,
      String(index)
    ),
    title:firstText(
      raw?.title,raw?.subject,raw?.name,
      nested?.title,nested?.subject,nested?.name
    ),
    message:firstText(
      raw?.message,raw?.description,raw?.content,raw?.body,raw?.text,
      raw?.notice,raw?.topic,raw?.caption,
      nested?.message,nested?.description,nested?.content,nested?.body,
      nested?.text,nested?.notice,nested?.topic,nested?.caption
    ),
    createdAt:firstText(
      raw?.createdAt,raw?.date,raw?.publishedAt,raw?.updatedAt,
      nested?.createdAt,nested?.date,nested?.publishedAt,nested?.updatedAt
    ),
    authorName:firstText(
      author?.name,
      author?.displayName,
      [author?.firstName,author?.lastName].filter(Boolean).join(" "),
      raw?.authorName,
      "PW Team"
    ),
    imageUrls:noticeImages(raw),
    raw
  };
}

function noticeKey(item:NoticeItem){
  return [item.id,item.createdAt,item.title,item.message].join("|");
}

function mergeNotices(current:NoticeItem[],incoming:NoticeItem[]){
  const seen=new Set(current.map(noticeKey));
  const merged=[...current];

  for(const item of incoming){
    const key=noticeKey(item);
    if(seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }

  return merged;
}

function formatNoticeDate(value:string){
  if(!value) return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime())) return value;

  return date.toLocaleString("en-GB",{
    day:"2-digit",
    month:"2-digit",
    year:"numeric",
    hour:"2-digit",
    minute:"2-digit",
    hour12:false
  });
}

function BookFallbackIcon(){
  return (
    <svg
      width="42"
      height="42"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 9h13a6 6 0 0 1 6 6v25H14a6 6 0 0 0-6 6z"/>
      <path d="M40 9H35a8 8 0 0 0-8 8v23h7a6 6 0 0 1 6 6z"/>
      <path d="M14 16h7M14 22h7"/>
    </svg>
  );
}

function NoticeIcon(){
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 10h4l9-4v12l-9-4H4z"/>
      <path d="m8 14 2 6H7l-2-6"/>
      <path d="M20 8l2-1M20 12h2M20 16l2 1"/>
    </svg>
  );
}

async function fetchJson(url:string,signal?:AbortSignal){
  const target=apiRequestUrl(url);
  const request=new URL(url,SUBJECT_CDN);
  const direct=target.startsWith(SUBJECT_CDN+"/");
  const r=await fetch(target,{credentials:"omit",redirect:"error",cache:"default",signal,headers:{accept:"application/json"}});
  let p:any=null; try{p=await r.json()}catch{}
  if(!r.ok || p?.success===false) throw new Error(firstText(p?.message,p?.error,`Request failed (${r.status})`));
  if(!direct) return p;
  if(r.headers.get("X-PWMAX-Public-Metadata")!=="1" || p?.success!==true) throw new Error("Invalid public CDN response");
  const batch=request.searchParams.get("batchId");
  const subject=request.searchParams.get("subjectId");
  if(request.pathname==="/api/batch-subjects"){
    if(p.data?._id!==batch || !Array.isArray(p.data?.subjects)) throw new Error("Batch subjects mismatch");
    return {success:true,batchId:batch,items:p.data.subjects};
  }
  if(p.batchId!==batch) throw new Error("CDN batch mismatch");
  if(request.pathname==="/api/subject-topics"){
    if(p.subjectId!==subject || p.batchTagType!==request.searchParams.get("batchTagType") ||
      !Array.isArray(p.items) || p.hasMore===true) throw new Error("CDN topic response mismatch or incomplete list");
  }
  if(request.pathname==="/api/digital-books-status" &&
    (p.subjectId!==subject || typeof p.available!=="boolean")) throw new Error("Invalid book availability response");
  return p;
}

function clearLegacySubjectPayloadCaches(){
  if(typeof window==="undefined") return;
  try{
    const marker="pwmax:subject-cache-cleanup:v17";
    if(sessionStorage.getItem(marker)==="1") return;
    const remove:string[]=[];
    for(let i=0;i<localStorage.length;i+=1){
      const key=localStorage.key(i)||"";
      if(
        key.startsWith("pwmax_subject_") ||
        key.startsWith("pwmax:subject:") ||
        key.startsWith("pwmax-subject-")
      ) remove.push(key);
    }
    remove.forEach(key=>localStorage.removeItem(key));
    sessionStorage.setItem(marker,"1");
  }catch{}
}

function applyTheme(theme:string){
  if(typeof window==="undefined") return;
  localStorage.setItem(THEME_KEY,theme);
  const resolved=theme==="system"?(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):theme;
  document.documentElement.setAttribute("data-pw-theme",resolved);
  document.documentElement.setAttribute("data-theme",resolved);
}
function getThemeIcon(theme:string){if(theme==="light")return "☼";if(theme==="dark")return "☾";return "▤";}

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
  return <StudySidebar open={open} onClose={close}/>;
}

function Shell({children,onBack}:{children:ReactNode;onBack:()=>void}){
  const [menu,setMenu]=useState(false);
  const [online,setOnline]=useState(true);
  const [theme,setTheme]=useState("system");
  const [themeMenu,setThemeMenu]=useState(false);

  useEffect(()=>{const u=()=>setOnline(navigator.onLine);u();window.addEventListener("online",u);window.addEventListener("offline",u);return()=>{window.removeEventListener("online",u);window.removeEventListener("offline",u)}},[]);
  useEffect(()=>{
    const saved=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";
    setTheme(saved);applyTheme(saved);
    const media=window.matchMedia("(prefers-color-scheme: dark)");
    const sync=()=>{const current=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";if(current==="system")applyTheme("system")};
    media.addEventListener?.("change",sync);
    return()=>media.removeEventListener?.("change",sync);
  },[]);
  function chooseTheme(next:string){setTheme(next);localStorage.setItem(THEME_KEY,next);localStorage.setItem(LEGACY_THEME_KEY,next);applyTheme(next);setThemeMenu(false)}

  return <div className="app" onClick={()=>setThemeMenu(false)}>
    <Sidebar open={menu} close={()=>setMenu(false)}/>
    <div className="main">
      <header className="top">
        <div className="top-left"><button className="hamb" onClick={(ev)=>{ev.stopPropagation();setMenu(true)}} aria-label="Open menu">☰</button><button className="back" onClick={onBack}><span className="back-arrow">‹</span><span>Back</span></button></div>
        <div className="right" onClick={(ev)=>ev.stopPropagation()}>
          <div className="theme-wrap"><button className="theme" onClick={()=>setThemeMenu(v=>!v)} aria-label="Theme">{getThemeIcon(theme)}</button>{themeMenu?<div className="theme-menu"><button className={theme==="light"?"selected":""} onClick={()=>chooseTheme("light")}>☼ <span>Light</span></button><button className={theme==="dark"?"selected":""} onClick={()=>chooseTheme("dark")}>☾ <span>Dark</span></button><button className={theme==="system"?"selected":""} onClick={()=>chooseTheme("system")}>▤ <span>System</span></button></div>:null}</div>
          <span className={`online ${online?"":"off"}`}><i/><span className="online-text">{online?"Online":"Offline"}</span></span>
          <span className="user-name">PW MAX</span><span className="avatar">PM</span>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  </div>;
}

function TopicSkeleton(){return <div className="topic-card skeleton-card"><div className="sk tag"/><div className="sk title"/><div className="sk meta"/></div>}

export default function SubjectPage(){
  const router=useRouter();

  useEffect(()=>{
    clearLegacySubjectPayloadCaches();
  },[]);
  const params=useParams<Params>();
  const searchParams=useSearchParams();

  const routeBatchId=param(params,"batchId");
  const subjectSlug=param(params,"subjectSlug");

  // These values come dynamically from the clicked subject card.
  // No batch ID / subject ID / subject name is fixed in this page.
  const queryBatchId=firstText(searchParams.get("batchId"));
  const queryRouteBatchId=firstText(searchParams.get("routeBatchId"));

  // Current links bind batchId to routeBatchId. Older links did not include
  // routeBatchId, so keep accepting their batchId too. Only reject a batchId
  // when an explicit routeBatchId is present and points at a different route.
  const apiBatchId=useMemo(()=>{
    if(!routeBatchId) return "";
    // Only trust batchId when the link explicitly says it belongs to THIS route.
    // Old/stale Batch-1 query params must never leak into Batch-2.
    if(queryRouteBatchId===routeBatchId){
      return firstText(queryBatchId,routeBatchId);
    }
    return routeBatchId;
  },[queryBatchId,queryRouteBatchId,routeBatchId]);

  const subjectId=firstText(
    searchParams.get("subjectId"),
    searchParams.get("batchSubjectId")
  );

  const batchSubjectId=firstText(
    searchParams.get("batchSubjectId"),
    subjectId
  );

  const subjectName=useMemo(
    ()=>firstText(
      searchParams.get("subjectName"),
      pretty(subjectSlug)
    ),
    [searchParams,subjectSlug]
  );

  const subjectIdentity=useMemo(
    ()=>[
      apiBatchId,
      batchSubjectId || subjectId || subjectSlug
    ].filter(Boolean).join("|"),
    [apiBatchId,batchSubjectId,subjectId,subjectSlug]
  );

  const [mode,setMode]=useState<SubjectPageMode>("detecting");
  const [tab,setTab]=useState<TabKey>("chapters");

  const [topics,setTopics]=useState<TopicItem[]>([]);
  const [materials,setMaterials]=useState<TopicItem[]>([]);
  const [books,setBooks]=useState<BookItem[]>([]);
  const [booksStatus,setBooksStatus]=useState<{scope:string;available:boolean}|null>(null);
  const [booksStatusError,setBooksStatusError]=useState<string>("");

  const [loading,setLoading]=useState<Record<TabKey,boolean>>({
    chapters:false,
    "study-material":false,
    "digital-books":false
  });

  const [loaded,setLoaded]=useState<Record<TabKey,boolean>>({
    chapters:false,
    "study-material":false,
    "digital-books":false
  });

  const [error,setError]=useState<Record<TabKey,string>>({
    chapters:"",
    "study-material":"",
    "digital-books":""
  });

  const [notices,setNotices]=useState<NoticeItem[]>([]);
  const [noticeLoading,setNoticeLoading]=useState(false);
  const [noticeLoaded,setNoticeLoaded]=useState(false);
  const [noticeError,setNoticeError]=useState("");
  const [noticePage,setNoticePage]=useState(1);
  const [noticeNextPage,setNoticeNextPage]=useState(2);
  const [noticeHasMore,setNoticeHasMore]=useState(false);
  const [noticeLoadingMore,setNoticeLoadingMore]=useState(false);

  const ctrls=useRef<Partial<Record<TabKey|"detect"|"notices"|"books-status"|"academic-detect",AbortController>>>({});
  const lastSubjectScopeRef=useRef("");
  const freshSubjectIdRef=useRef("");

  const patch=useCallback(
    (k:TabKey,p:Partial<{loading:boolean;loaded:boolean;error:string}>)=>{
      if(p.loading!==undefined)setLoading(s=>({...s,[k]:p.loading!}));
      if(p.loaded!==undefined)setLoaded(s=>({...s,[k]:p.loaded!}));
      if(p.error!==undefined)setError(s=>({...s,[k]:p.error!}));
    },
    []
  );

  const subjectQuery=useCallback(
    (extra:Record<string,string>)=>{
      const q=new URLSearchParams({
        batchId:apiBatchId,
        subjectSlug,
        ...extra
      });

      if(subjectId) q.set("subjectId",subjectId);
      if(batchSubjectId) q.set("batchSubjectId",batchSubjectId);

      return q;
    },
    [apiBatchId,batchSubjectId,subjectId,subjectSlug]
  );

  const resolveFreshSubjectId=useCallback(async(signal?:AbortSignal)=>{
    if(!apiBatchId) return "";
    try{
      const payload=await fetchJson(
        `/api/batch-subjects?batchId=${encodeURIComponent(apiBatchId)}`,
        signal
      );
      const rows=extractArray(payload);
      const wantedId=firstText(batchSubjectId,subjectId);
      const wantedSlug=String(subjectSlug||"").trim().toLowerCase();

      const normalizeSubjectKey=(value:any)=>String(value||"")
        .toLowerCase()
        .replace(/&amp;/g,"&")
        .replace(/[^a-z0-9]+/g," ")
        .trim();

      const wantedNameKey=normalizeSubjectKey(subjectName);
      // Route slugs can carry a generated numeric suffix, e.g.
      // physics-by-mr-sir-758653, while the fresh batch subject may not.
      const wantedRouteKey=normalizeSubjectKey(
        String(subjectSlug||"").replace(/-\d+$/,"")
      );

      const exact=rows.find((row:any)=>{
        const nested=row?.subject||{};
        const id=firstText(
          row?._id,
          row?.id,
          row?.subjectId,
          row?.batchSubjectId,
          nested?._id,
          nested?.id
        );
        const slug=firstText(
          row?.slug,
          row?.subjectSlug,
          nested?.slug,
          nested?.subjectSlug
        ).toLowerCase();
        return Boolean(
          (wantedId && id===wantedId) ||
          (wantedSlug && slug===wantedSlug)
        );
      });

      const matched=exact||rows.find((row:any)=>{
        const nested=row?.subject||{};
        const rowNameKey=normalizeSubjectKey(firstText(
          row?.name,
          row?.subjectName,
          row?.title,
          row?.displayName,
          nested?.name,
          nested?.subjectName,
          nested?.title
        ));
        const rowSlugKey=normalizeSubjectKey(firstText(
          row?.slug,
          row?.subjectSlug,
          nested?.slug,
          nested?.subjectSlug
        ));
        return Boolean(
          (wantedNameKey && rowNameKey===wantedNameKey) ||
          (wantedRouteKey && (
            rowSlugKey===wantedRouteKey ||
            rowNameKey===wantedRouteKey
          ))
        );
      });

      const nested=matched?.subject||{};
      const resolved=firstText(
        matched?._id,
        matched?.id,
        matched?.subjectId,
        matched?.batchSubjectId,
        nested?._id,
        nested?.id
      );
      if(signal?.aborted) return "";
      if(resolved) freshSubjectIdRef.current=resolved;
      return resolved;
    }catch{
      return "";
    }
  },[
    apiBatchId,
    batchSubjectId,
    subjectId,
    subjectName,
    subjectSlug
  ]);

  const academicCacheKey=useCallback((target:TabKey)=>{
    const identity=batchSubjectId||subjectId||subjectSlug;
    const batchScope=`${routeBatchId}|${apiBatchId}`;
    if(target==="digital-books") return `${batchScope}|${identity}|books-v2`;
    return `${batchScope}|${identity}|${target==="study-material"?"STUDY_MATERIAL":"UNITS"}`;
  },[routeBatchId,apiBatchId,batchSubjectId,subjectId,subjectSlug]);

  const loadAcademicTab=useCallback(async(target:TabKey,force=false)=>{
    if(!apiBatchId || !subjectSlug) return [] as Array<TopicItem|BookItem>;

    ctrls.current[target]?.abort();
    const ctl=new AbortController();
    ctrls.current[target]=ctl;
    patch(target,{loading:true,loaded:false,error:""});

    const requestRows=async(freshSubjectId:string)=>{
      if(target==="digital-books"){
        const q=subjectQuery({page:"1",limit:"20"});
        if(freshSubjectId){
          q.set("subjectId",freshSubjectId);
          q.set("batchSubjectId",freshSubjectId);
        }
        const payload=await fetchJson(`/api/digital-books?${q}`,ctl.signal);
        return extractArray(payload).map(normalizeBook) as Array<BookItem>;
      }

      if(!/^[0-9a-f]{24}$/.test(freshSubjectId)) throw new Error("Verified subject ID unavailable");
      const q=new URLSearchParams({batchId:apiBatchId,subjectId:freshSubjectId,batchTagType:target==="study-material"?"STUDY_MATERIAL":"UNITS"});
      const payload=await fetchJson(`/api/subject-topics?${q}`,ctl.signal);
      return extractArray(payload).map(normalizeTopic) as Array<TopicItem>;
    };

    try{
      // Resolve against the current route batch BEFORE the first academic request.
      // This prevents stale subject IDs from being reused even when an upstream
      // fallback would otherwise return misleading/non-empty data.
      const freshSubjectId=freshSubjectIdRef.current || await resolveFreshSubjectId(ctl.signal);
      if(ctl.signal.aborted) return [];
      if(!/^[0-9a-f]{24}$/.test(freshSubjectId)) throw new Error("Verified subject ID unavailable");
      const items=await requestRows(freshSubjectId);

      if(ctl.signal.aborted) return [];

      if(target==="digital-books") setBooks(items as BookItem[]);
      else if(target==="chapters") setTopics(items as TopicItem[]);
      else setMaterials(items as TopicItem[]);

      patch(target,{loading:false,loaded:true,error:""});
      return items;
    }catch(e:any){
      if(e?.name!=="AbortError"){
        patch(target,{
          loading:false,
          loaded:true,
          error:firstText(e?.message,"Could not load")
        });
      }
      return [];
    }
  },[
    apiBatchId,
    batchSubjectId,
    patch,
    resolveFreshSubjectId,
    subjectId,
    subjectQuery,
    subjectSlug
  ]);

  const loadInitialFeed=useCallback(async(force=false)=>{
    if(!apiBatchId) return false;

    const key=`notices:${apiBatchId}`;
    ctrls.current.detect?.abort();
    const ctl=new AbortController();
    ctrls.current.detect=ctl;
    setNoticeLoading(true);
    setNoticeLoaded(false);
    setNoticeError("");

    try{
      const payload=await fetchJson(
        `/api/batch-announcements?batchId=${encodeURIComponent(apiBatchId)}&page=1&limit=${NOTICE_PAGE_SIZE}`,
        ctl.signal
      );
      if(ctl.signal.aborted) return false;

      const rows=extractArray(payload);
      const items=rows.map(normalizeNotice);
      const hasMore=Boolean(payload?.hasMore)||rows.length>=NOTICE_PAGE_SIZE;
      const nextPage=Number(payload?.nextPage||2)||2;
      const data:NoticeCacheData={items,page:1,nextPage,hasMore};

      setNotices(items);
      setNoticePage(1);
      setNoticeNextPage(nextPage);
      setNoticeHasMore(hasMore);
      setNoticeLoaded(true);
      setNoticeLoading(false);
      return true;
    }catch(e:any){
      if(e?.name!=="AbortError"){
        setNoticeError(firstText(e?.message,"Could not load updates"));
        setNoticeLoaded(true);
        setNoticeLoading(false);
      }
      return false;
    }
  },[apiBatchId]);

  const loadBooksStatus=useCallback(async()=>{
    ctrls.current["books-status"]?.abort();
    const ctl=new AbortController();
    ctrls.current["books-status"]=ctl;
    setBooksStatus(null);
    setBooksStatusError("");
    try{
      const id=freshSubjectIdRef.current || await resolveFreshSubjectId(ctl.signal);
      if(ctl.signal.aborted) return;
      if(!/^[0-9a-f]{24}$/.test(id)) throw new Error("Verified subject ID unavailable");
      const q=new URLSearchParams({batchId:apiBatchId,subjectId:id});
      const payload=await fetchJson(`/api/digital-books-status?${q}`,ctl.signal);
      if(!ctl.signal.aborted) setBooksStatus({scope:subjectIdentity,available:payload.available});
    }catch(e:any){
      if(!ctl.signal.aborted) setBooksStatusError(firstText(e?.message,"Book availability could not be checked"));
    }
  },[apiBatchId,resolveFreshSubjectId,subjectIdentity]);

  const detectAndLoad=useCallback(async(force=false)=>{
    if(!apiBatchId || !subjectSlug) return;
    ctrls.current["academic-detect"]?.abort();
    const detectCtl=new AbortController();
    ctrls.current["academic-detect"]=detectCtl;

    const feedHint=/\\b(notice|notices|announcement|announcements|updates?)\\b/i.test(
      `${subjectSlug} ${subjectName}`
    );

    setMode("detecting");

    if(feedHint){
      await loadInitialFeed(force);
      if(detectCtl.signal.aborted) return;
      setMode("feed");
      return;
    }

    setMode("academic");
    const chapterItems=await loadAcademicTab("chapters",force);
    if(detectCtl.signal.aborted) return;
    void loadBooksStatus();

    // Resource-only subjects such as Starter Kit can legitimately have no
    // UNITS/chapters while their content lives under STUDY_MATERIAL. In that
    // case open the first real content automatically instead of landing on an
    // empty Chapters tab and making the subject look broken.
    if(chapterItems.length===0){
      const materialItems=await loadAcademicTab("study-material",force);
      if(!detectCtl.signal.aborted && materialItems.length>0){
        setTab("study-material");
      }
    }
  },[apiBatchId,loadAcademicTab,loadBooksStatus,loadInitialFeed,subjectName,subjectSlug]);

  const retryAcademic=useCallback(
    (target:TabKey)=>loadAcademicTab(target,true),
    [loadAcademicTab]
  );

  const retryFeed=useCallback(
    ()=>detectAndLoad(true),
    [detectAndLoad]
  );

  const activateTab=useCallback((next:TabKey)=>{
    setTab(next);
    if(!loaded[next] && !loading[next]){
      void loadAcademicTab(next,false);
    }
  },[loadAcademicTab,loaded,loading]);

  const loadOlderNotices=useCallback(async()=>{
    if(
      !apiBatchId ||
      mode!=="feed" ||
      noticeLoadingMore ||
      !noticeHasMore
    )return;

    ctrls.current.notices?.abort();
    const ctl=new AbortController();
    ctrls.current.notices=ctl;

    setNoticeLoadingMore(true);
    setNoticeError("");

    try{
      const requestedPage=Math.max(
        noticePage+1,
        noticeNextPage
      );

      const payload=await fetchJson(
        `/api/batch-announcements?batchId=${encodeURIComponent(apiBatchId)}&page=${requestedPage}&limit=${NOTICE_PAGE_SIZE}`,
        ctl.signal
      );

      const rows=extractArray(payload);
      const incoming=rows.map((row,index)=>
        normalizeNotice(row,notices.length+index)
      );

      const merged=mergeNotices(notices,incoming);
      const hasMore=
        rows.length>0 &&
        (
          Boolean(payload?.hasMore) ||
          rows.length>=NOTICE_PAGE_SIZE
        );

      const nextPage=
        Number(payload?.nextPage || requestedPage+1) ||
        requestedPage+1;

      setNotices(merged);
      setNoticePage(requestedPage);
      setNoticeNextPage(nextPage);
      setNoticeHasMore(hasMore);

      const cacheKey=`capability:${subjectIdentity}`;
      const data:CapabilityCacheData={
        mode:"feed",
        topics:[],
        materials:[],
        books:[],
        notices:merged,
        noticePage:requestedPage,
        noticeNextPage:nextPage,
        noticeHasMore:hasMore
      };

      capabilityCache.set(cacheKey,{
        at:Date.now(),
        data
      });
      writePersistentCache(cacheKey,data);
    }catch(e:any){
      if(e?.name!=="AbortError"){
        setNoticeError(
          firstText(
            e?.message,
            "Older updates could not be loaded"
          )
        );
      }
    }finally{
      setNoticeLoadingMore(false);
    }
  },[
    apiBatchId,
    mode,
    noticeHasMore,
    noticeLoadingMore,
    noticeNextPage,
    noticePage,
    notices,
    subjectIdentity
  ]);

  useEffect(()=>{
    if(mode!=="feed" || !noticeHasMore || noticeLoadingMore)return;
    const onScroll=()=>{
      const root=document.documentElement;
      if(window.innerHeight+window.scrollY>=root.scrollHeight-850){
        void loadOlderNotices();
      }
    };
    window.addEventListener("scroll",onScroll,{passive:true});
    const timer=window.setTimeout(onScroll,120);
    return()=>{window.removeEventListener("scroll",onScroll);window.clearTimeout(timer)};
  },[mode,noticeHasMore,noticeLoadingMore,notices.length,loadOlderNotices]);

  useEffect(()=>{
    if(!apiBatchId || !subjectSlug)return;

    Object.values(ctrls.current).forEach(c=>c?.abort());

    const scope=[
      routeBatchId,
      apiBatchId,
      batchSubjectId || subjectId || subjectSlug
    ].join("|");
    const previousScope=lastSubjectScopeRef.current;
    const batchChanged=Boolean(
      previousScope &&
      previousScope.split("|")[0] !== routeBatchId
    );
    lastSubjectScopeRef.current=scope;
    freshSubjectIdRef.current="";

    setMode("detecting");
    setTab("chapters");
    setTopics([]);
    setMaterials([]);
    setBooks([]);
    setBooksStatus(null);
    setBooksStatusError("");
    setNotices([]);
    setLoading({chapters:false,"study-material":false,"digital-books":false});
    setLoaded({chapters:false,"study-material":false,"digital-books":false});
    setError({chapters:"","study-material":"","digital-books":""});
    setNoticeLoading(false);
    setNoticeLoaded(false);
    setNoticeError("");
    setNoticePage(1);
    setNoticeNextPage(2);
    setNoticeHasMore(false);

    // Switching Batch 1 -> Batch 2 must never reuse Batch 1's browser cache.
    // Same-batch repeat opens can still use the 6h/24h local cache.
    void detectAndLoad(batchChanged);

    return()=>{
      Object.values(ctrls.current).forEach(c=>c?.abort());
    };
  },[
    apiBatchId,
    batchSubjectId,
    detectAndLoad,
    routeBatchId,
    subjectId,
    subjectSlug
  ]);

  const openTopic=(item:TopicItem)=>{
    const q=new URLSearchParams();
    const effectiveSubjectId=firstText(
      freshSubjectIdRef.current,
      batchSubjectId,
      subjectId
    );
    if(apiBatchId) q.set("batchId",apiBatchId);
    q.set("routeBatchId",routeBatchId);
    if(effectiveSubjectId){
      q.set("subjectId",effectiveSubjectId);
      q.set("batchSubjectId",effectiveSubjectId);
    }
    q.set("topicName",item.title);
    // Study Material ID is separate from UNITS/chapter ID.
    q.set("topicCategory",tab==="study-material"?"STUDY_MATERIAL":"UNITS");
    q.set(
      "initialTab",
      tab==="study-material"
        ? (item.notesTotal>0 ? "NOTES" : item.lectureTotal>0 ? "LECTURES" : item.dppTotal>0 ? "DPP_QUIZ" : "LECTURES")
        : "LECTURES"
    );

    router.push(
      `/study/batches/${encodeURIComponent(routeBatchId)}/subjects/${encodeURIComponent(subjectSlug)}/${encodeURIComponent(item.id)}?${q.toString()}`,
      {scroll:false}
    );
  };

  const openDigitalBook=(book:BookItem)=>{
    const effectiveSubjectId=firstText(
      freshSubjectIdRef.current,
      batchSubjectId,
      subjectId
    );
    if(book.locked){
      const portal=new URLSearchParams();
      portal.set("source","locked-digital-book");
      portal.set("bookName",book.title||"Digital Book");
      if(book.imageUrl) portal.set("bookImage",book.imageUrl);
      if(apiBatchId) portal.set("batchId",apiBatchId);
      if(subjectName) portal.set("subjectName",subjectName);
      router.push(`/study/books?${portal.toString()}`,{scroll:false});
      return;
    }
    const actualBookId=firstText(book.bookId,book.raw?.bookId,book.raw?.book_id,book.id);
    if(!actualBookId) return;

    const q=new URLSearchParams();
    if(apiBatchId) q.set("batchId",apiBatchId);
    if(effectiveSubjectId){
      q.set("subjectId",effectiveSubjectId);
      q.set("batchSubjectId",effectiveSubjectId);
    }
    q.set("bookId",actualBookId);
    if(book.title) q.set("bookName",book.title);
    if(book.imageUrl) q.set("bookImage",book.imageUrl);

    if(typeof window!=="undefined"){
      try{
        window.sessionStorage.setItem(
          `pwmax:digital-book:${actualBookId}`,
          JSON.stringify({
            id:actualBookId,
            bookId:actualBookId,
            rowId:firstText(book.raw?._id,book.raw?.id),
            title:book.title,
            imageUrl:book.imageUrl,
            batchId:apiBatchId,
            subjectId:effectiveSubjectId,
            subjectSlug
          })
        );
      }catch{}
    }

    router.push(
      `/study/batches/${encodeURIComponent(routeBatchId)}/subjects/${encodeURIComponent(subjectSlug)}/digital-books/${encodeURIComponent(actualBookId)}?${q.toString()}`,
      {scroll:false}
    );
  };

  const list=
    tab==="study-material"
      ? materials
      : topics;

  return (
    <Shell onBack={()=>router.back()}>
      <section
        className={`subject-page ${mode==="feed"?"feed-subject":""}`}
        data-pw-version="subject-slug-v17-self-heal"
      >
        {mode==="detecting" ? (
          <>
            <div className="mode-detect-head">
              <div className="sk mode-title-sk"/>
              <div className="sk mode-subtitle-sk"/>
            </div>

            <div className="divider"/>

            <section className="area">
              <div className="topic-grid">
                {Array.from({length:6}).map((_,i)=>(
                  <TopicSkeleton key={i}/>
                ))}
              </div>
            </section>
          </>
        ) : mode==="feed" ? (
          <>
            <div className="notice-page-head">
              <span className="notice-head-icon">
                <NoticeIcon/>
              </span>

              <div>
                <h1>{subjectName}</h1>
                <p>Latest batch updates</p>
              </div>
            </div>

            <div className="divider"/>

            <section className="area notice-area">
              {noticeLoading || !noticeLoaded ? (
                <div className="notice-grid">
                  {Array.from({length:6}).map((_,i)=>(
                    <div className="notice-card skeleton-card" key={i}>
                      <div className="notice-author-row">
                        <div className="sk notice-avatar-sk"/>
                        <div className="notice-author-sk">
                          <div className="sk notice-name-sk"/>
                          <div className="sk notice-date-sk"/>
                        </div>
                      </div>
                      <div className="sk notice-text-sk one"/>
                      <div className="sk notice-text-sk two"/>
                      <div className="sk notice-image-sk"/>
                    </div>
                  ))}
                </div>
              ) : noticeError && notices.length===0 ? (
                <div className="state">
                  <strong>Could not load updates.</strong>
                  <span>{noticeError}</span>
                  <button onClick={retryFeed}>
                    Retry
                  </button>
                </div>
              ) : notices.length===0 ? (
                <div className="state">
                  No updates available yet.
                </div>
              ) : (
                <>
                  <div className="notice-grid">
                    {notices.map((notice,index)=>(
                      <article
                        className="notice-card"
                        key={`${notice.id}-${index}`}
                      >
                        <div className="notice-author-row">
                          <span className="notice-avatar">
                            PW
                          </span>

                          <div className="notice-author-copy">
                            <strong>
                              {notice.authorName || "PW Team"}
                            </strong>

                            {notice.createdAt ? (
                              <span>
                                {formatNoticeDate(notice.createdAt)}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {notice.title ? (
                          <h2>{notice.title}</h2>
                        ) : null}

                        {notice.message ? (
                          <p className="notice-message">
                            {notice.message}
                          </p>
                        ) : null}

                        {notice.imageUrls.length ? (
                          <div className="notice-images">
                            {notice.imageUrls.slice(0,3).map(
                              (url,imageIndex)=>(
                                <img
                                  key={`${url}-${imageIndex}`}
                                  src={url}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  fetchPriority="low"
                                />
                              )
                            )}
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>

                  {noticeError ? (
                    <div className="notice-inline-error">
                      {noticeError}
                    </div>
                  ) : null}

                  {noticeHasMore ? (
                    <div className="notice-more-wrap">
                      <span className="notice-more">
                        {noticeLoadingMore ? "Loading older updates…" : "Scroll down for older updates"}
                      </span>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          </>
        ) : (
          <>
            <div className="subject-name">
              <span>Subject</span>
              <h1>{subjectName}</h1>
            </div>

            <div className="tabs">
              <button
                className={tab==="chapters"?"active":""}
                onClick={()=>activateTab("chapters")}
              >
                Chapters
              </button>

              <button
                className={tab==="study-material"?"active":""}
                onClick={()=>activateTab("study-material")}
              >
                Study Material
              </button>

              {booksStatus?.scope===subjectIdentity && booksStatus.available===true ? (
                <button
                  className={tab==="digital-books"?"active":""}
                  onClick={()=>activateTab("digital-books")}
                >Digital Books</button>
              ) : booksStatusError ? (
                <button type="button" title={booksStatusError} onClick={()=>void loadBooksStatus()}>Retry book check</button>
              ) : null}
            </div>

            <div className="divider"/>

            {tab!=="digital-books" ? (
              <section className="area">
                {loading[tab] || !loaded[tab] ? (
                  <div className="topic-grid">
                    {Array.from({length:6}).map((_,i)=>(
                      <TopicSkeleton key={i}/>
                    ))}
                  </div>
                ) : error[tab] ? (
                  <div className="state">
                    <strong>Could not load.</strong>
                    <span>{error[tab]}</span>
                    <button
                      onClick={()=>void retryAcademic(tab)}
                    >
                      Retry
                    </button>
                  </div>
                ) : list.length===0 ? (
                  <div className="state">
                    No {tab==="chapters"?"chapters":"study material"} available yet.
                  </div>
                ) : (
                  <div className="topic-grid">
                    {list.map((item,i)=>(
                      <button
                        type="button"
                        className="topic-card"
                        key={`${item.id}-${i}`}
                        onClick={()=>openTopic(item)}
                      >
                        <span className="topic-accent" aria-hidden="true" />
                        <div className="topic-card-copy">
                          <h2 title={item.title}>{item.title}</h2>
                          <p className="topic-meta">
                            <span>{item.lectureTotal} Videos</span>
                            <i aria-hidden="true" />
                            <span>{item.dppTotal} Exercises</span>
                            <i aria-hidden="true" />
                            <span>{item.notesTotal} Notes</span>
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="area">
                {loading["digital-books"] || !loaded["digital-books"] ? (
                  <div className="book-grid">
                    {Array.from({length:6}).map((_,i)=>(
                      <div
                        className="book-card skeleton-card"
                        key={i}
                      >
                        <div className="sk book"/>
                        <div className="sk book-title"/>
                      </div>
                    ))}
                  </div>
                ) : error["digital-books"] ? (
                  <div className="state">
                    <strong>Could not load digital books.</strong>
                    <span>{error["digital-books"]}</span>
                    <button
                      onClick={()=>void retryAcademic("digital-books")}
                    >
                      Retry
                    </button>
                  </div>
                ) : books.length===0 ? (
                  <div className="state">
                    No digital books available yet.
                  </div>
                ) : (
                  <div className="book-grid">
                    {books.map(book=>(
                      <button
                        type="button"
                        key={book.id}
                        className="book-card"
                        onClick={()=>openDigitalBook(book)}
                      >
                        <div className="book-cover">
                          {book.locked?<span className="book-lock-badge" aria-label="Locked">🔒 Locked</span>:null}
                          {book.imageUrl ? (
                            <img
                              src={book.imageUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              fetchPriority="low"
                            />
                          ) : (
                            <BookFallbackIcon/>
                          )}
                        </div>

                        <h2>{book.title}</h2>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </section>


<style jsx global>{`
:root{--bg:#f6f8fc;--panel:#fff;--panel2:#f8fbff;--text:#0f172a;--muted:#64748b;--border:#d9e5f4;--soft:#f1f5f9;--active:#252a31;--activeText:#fff;--brand:#5b50f6}
html[data-pw-theme="dark"]{--bg:#0b1220;--panel:#111827;--panel2:#172033;--text:#f8fafc;--muted:#94a3b8;--border:#2b3a52;--soft:#1e293b;--active:#252a31;--activeText:#fff}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,Arial,system-ui,sans-serif}button{font:inherit;color:inherit}a{color:inherit;text-decoration:none}
.app{display:flex;min-height:100vh;background:var(--bg);color:var(--text)}
.side{width:256px;min-width:256px;height:100vh;position:fixed;left:0;top:0;z-index:40;background:var(--panel);border-right:1px solid var(--border);box-shadow:none}
.brand{height:74px;padding:0 24px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--border);background:var(--panel);font-size:16px;font-weight:500;letter-spacing:0}.brand img{width:40px;height:40px;flex:0 0 40px;border-radius:50%;object-fit:cover;background:var(--soft)}.brand-name{font-size:16px;font-weight:500}.brand-cap{margin-left:auto;display:grid;place-items:center;color:var(--text)}.brand-cap svg{width:20px;height:20px;stroke-width:1.8}
.side nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}.side nav a{min-height:46px;padding:13px 16px;display:flex;align-items:center;gap:12px;border-radius:6px;color:var(--text);font-size:14px;line-height:20px;font-weight:500;transition:.15s}.side nav a:hover{background:var(--soft)}.side nav a.active{background:var(--active);color:var(--activeText);font-weight:500;box-shadow:none}.nav-icon{width:20px;min-width:20px;height:20px;display:grid;place-items:center}.nav-icon svg{width:20px;height:20px;stroke-width:1.8}
.main{flex:1;min-width:0;min-height:100vh;margin-left:0;background:var(--bg)}
.top{height:58px;padding:0 20px;position:sticky;top:0;z-index:35;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--panel) 96%,transparent);box-shadow:0 1px 3px rgba(15,23,42,.06);backdrop-filter:blur(10px)}.top-left{display:flex;align-items:center;gap:12px}.hamb,.back,.theme{border:0;background:transparent;cursor:pointer;color:var(--text)}.hamb{display:none;font-size:18px}.back{min-height:34px;padding:0 6px;display:flex;align-items:center;gap:8px;border-radius:8px;font-size:14px;font-weight:400}.back:hover,.theme:hover{background:var(--soft)}.back-arrow{font-size:22px;line-height:1}.right{margin-left:auto;display:flex;align-items:center;gap:14px;position:relative;font-size:14px}.theme-wrap{position:relative}.theme{width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:9px;color:var(--text);font-size:27px;line-height:1;font-weight:400}.theme-menu{position:absolute;right:0;top:42px;z-index:80;width:170px;overflow:hidden;border:1px solid var(--border);border-radius:9px;background:var(--panel);box-shadow:0 10px 30px rgba(15,23,42,.18)}.theme-menu button{width:100%;height:43px;padding:0 14px;display:flex;align-items:center;gap:10px;border:0;background:var(--panel);color:var(--text);text-align:left;font-size:14px;font-weight:400;cursor:pointer}.theme-menu button:hover,.theme-menu button.selected{background:var(--soft)}
.online{min-height:27px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;border:1px solid #bbf7d0;border-radius:999px;background:#f0fdf4;color:#166534;font-size:10px;font-weight:500}.online i{width:6px;height:6px;border-radius:50%;background:#22c55e}.online.off{border-color:#fecaca;background:#fff1f2;color:#b91c1c}.online.off i{background:#ef4444}.user-name{color:var(--text);font-size:13px;font-weight:400}.avatar{width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--soft);color:var(--text);font-size:13px;font-weight:400}
.content{min-height:calc(100vh - 58px);padding:0 16px 36px;background:var(--bg)}.subject-page{width:100%;min-height:calc(100vh - 58px);margin:0;background:var(--panel)}.subject-name{display:none}
.tabs{height:64px;padding:0 2px;display:flex;align-items:flex-end;gap:32px;overflow-x:auto;scrollbar-width:none;border:0;background:var(--panel)}.tabs::-webkit-scrollbar{display:none}.tabs button{height:64px;padding:0 0 20px;position:relative;border:0;background:transparent;color:var(--muted);font-size:16px;line-height:20px;font-weight:400;cursor:pointer;white-space:nowrap}.tabs button.active{color:var(--brand);font-weight:500}.tabs button.active:after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;border-radius:4px 4px 0 0;background:var(--brand)}.divider{height:1px;background:var(--border)}.area{padding:36px 0 50px;background:var(--panel)}
.topic-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.topic-card{min-width:0;min-height:118px;padding:15px 14px;display:flex;flex-direction:column;align-items:stretch;text-align:left;border:1px solid var(--border);border-radius:12px;background:var(--panel);cursor:pointer;transition:.15s}.topic-card:hover{border-color:#cbd5e1;box-shadow:0 4px 14px rgba(15,23,42,.06);transform:translateY(-1px)}.chapter-tag{width:max-content;padding:2px 4px;border-radius:3px;background:color-mix(in srgb,#2563eb 8%,var(--panel));color:#1664e8;font-size:12px;line-height:16px;font-weight:500}.topic-main{margin-top:11px;display:flex;align-items:center;gap:10px}.topic-main h2{min-width:0;margin:0;flex:1;overflow:hidden;color:var(--text);font-size:20px;line-height:26px;font-weight:500;white-space:nowrap;text-overflow:ellipsis}.arrow{flex:0 0 auto;color:var(--muted);font-size:31px;line-height:20px;font-weight:300}.topic-meta{margin:11px 0 0;display:flex;align-items:center;gap:5px;color:var(--muted);font-size:13px;line-height:18px;font-weight:400}.topic-meta strong{color:var(--text);font-weight:500}
.book-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}.book-card{min-width:0;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--panel)}.book-cover{aspect-ratio:4/5;display:grid;place-items:center;overflow:hidden;border-radius:8px;background:var(--panel2);font-size:42px}.book-cover img{width:100%;height:100%;object-fit:contain}.book-card h2{margin:11px 2px 2px;color:var(--text);font-size:13px;line-height:18px;font-weight:500}.state{min-height:120px;padding:24px;display:grid;place-items:center;gap:8px;border:1px dashed var(--border);border-radius:12px;color:var(--muted);text-align:center;font-size:13px;font-weight:400}.state strong{font-weight:500}.state button{min-height:34px;padding:0 15px;border:0;border-radius:6px;background:#111827;color:#fff;font-size:11px;font-weight:500;cursor:pointer}
.skeleton-card{pointer-events:none}.sk{border-radius:5px;background:linear-gradient(90deg,var(--soft) 25%,color-mix(in srgb,var(--soft) 70%,var(--border)) 37%,var(--soft) 63%);background-size:400% 100%;animation:shimmer 1.2s ease infinite}.sk.tag{width:52px;height:18px}.sk.title{width:76%;height:21px;margin-top:15px}.sk.meta{width:50%;height:13px;margin-top:14px}.sk.book{width:100%;aspect-ratio:4/5}.sk.book-title{width:78%;height:14px;margin-top:12px}@keyframes shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
.backdrop{display:none;position:fixed;inset:0;z-index:85;border:0;background:rgba(15,23,42,.45)}
html[data-pw-theme="dark"] .topic-card:hover{border-color:#475569;box-shadow:0 4px 14px rgba(0,0,0,.22)}html[data-pw-theme="dark"] .chapter-tag{color:#93c5fd}
@media(max-width:1100px){.topic-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.book-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:900px){.side{transform:translateX(-105%);transition:transform .2s;z-index:90;width:256px;min-width:256px}.side.open{transform:translateX(0)}.backdrop.show{display:block}.main{width:100%;margin-left:0}.hamb{display:block}.top{padding:0 10px}.content{padding:0 10px 30px}.tabs{gap:24px}.area{padding-top:24px}}
@media(max-width:680px){.user-name{display:none}.topic-grid{grid-template-columns:1fr}.book-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.tabs{height:58px;gap:26px}.tabs button{height:58px;padding-bottom:17px;font-size:14px}.topic-card{min-height:108px;padding:13px}.topic-main h2{font-size:17px;line-height:22px}.topic-meta{font-size:12px}}
@media(max-width:560px){.theme{width:32px;height:32px;font-size:24px}.online-text{display:none}.online{width:28px;min-width:28px;height:28px;min-height:28px;justify-content:center;padding:0}.avatar{width:32px;height:32px}}
.book-cover{position:relative}.book-lock-badge{position:absolute;top:8px;right:8px;z-index:3;min-height:24px;padding:0 8px;display:inline-flex;align-items:center;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;font-size:10px;font-weight:700;box-shadow:0 3px 10px rgba(15,23,42,.18)}
.book-lock-overlay{position:fixed;inset:0;z-index:150;display:grid;place-items:center;padding:18px;background:rgba(15,23,42,.58);backdrop-filter:blur(3px)}.book-lock-modal{width:min(390px,100%);position:relative;padding:28px 24px 22px;border:1px solid var(--border);border-radius:16px;background:var(--panel);box-shadow:0 24px 70px rgba(15,23,42,.28);text-align:center}.book-lock-close{position:absolute;right:12px;top:10px;width:34px;height:34px;border:0;border-radius:50%;background:var(--soft);cursor:pointer;font-size:23px;line-height:1}.book-lock-icon{font-size:42px}.book-lock-modal h2{margin:10px 0 7px;font-size:22px}.book-lock-modal p{margin:0 auto 18px;max-width:310px;color:var(--muted);font-size:13px;line-height:20px}.book-lock-telegram{min-height:44px;padding:0 18px;display:flex;align-items:center;justify-content:center;border-radius:9px;background:#229ED9;color:#fff!important;font-size:13px;font-weight:700}.book-lock-later{width:100%;min-height:40px;margin-top:9px;border:1px solid var(--border);border-radius:9px;background:var(--panel);cursor:pointer;color:var(--text)}

@media(max-width:430px){.book-grid{grid-template-columns:1fr 1fr;gap:10px}}


/* =========================================================
   v4 — fast inline icons + Notices direct mode
   ========================================================= */

/* SVG icons are inline: zero network request. */
.nav-icon svg,
.brand-cap svg,
.notice-head-icon svg,
.book-cover svg{
  display:block;
  shape-rendering:geometricPrecision;
}

.nav-icon svg{
  stroke-width:1.9!important;
}

.brand img{
  content-visibility:auto;
}

/* Notices is a dedicated subject: no Chapters/SM/Books tabs. */
.notice-page-head{
  min-height:64px;
  padding:0 4px;
  display:flex;
  align-items:center;
  gap:10px;
  background:var(--panel);
}

.notice-head-icon{
  width:34px;
  height:34px;
  display:grid;
  place-items:center;
  color:#2563eb;
  border-radius:8px;
  background:color-mix(in srgb,#2563eb 8%,var(--panel));
}

.notice-page-head h1{
  margin:0;
  color:var(--text);
  font-size:16px;
  line-height:20px;
  font-weight:500;
}

.notice-page-head p{
  margin:2px 0 0;
  color:var(--muted);
  font-size:11px;
  line-height:15px;
  font-weight:400;
}

.notice-area{
  padding-top:20px!important;
}

.notice-grid{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:14px;
}

.notice-card{
  min-width:0;
  overflow:hidden;
  padding:13px;
  border:1px solid var(--border);
  border-radius:9px;
  background:var(--panel);
  box-shadow:0 1px 3px rgba(15,23,42,.04);
  content-visibility:auto;
  contain-intrinsic-size:340px;
}

.notice-author-row{
  display:flex;
  align-items:center;
  gap:9px;
}

.notice-avatar{
  width:34px;
  height:34px;
  flex:0 0 34px;
  display:grid;
  place-items:center;
  border:1px solid var(--border);
  border-radius:50%;
  background:var(--panel2);
  color:#64748b;
  font-size:10px;
  font-weight:500;
}

.notice-author-copy{
  min-width:0;
  display:grid;
  gap:2px;
}

.notice-author-copy strong{
  overflow:hidden;
  color:var(--text);
  font-size:12px;
  line-height:15px;
  font-weight:500;
  white-space:nowrap;
  text-overflow:ellipsis;
}

.notice-author-copy span{
  color:var(--muted);
  font-size:9px;
  line-height:12px;
  font-weight:400;
}

.notice-card h2{
  margin:12px 0 0;
  color:var(--text);
  font-size:13px;
  line-height:18px;
  font-weight:500;
}

.notice-message{
  margin:10px 0 0;
  color:var(--text);
  font-size:12px;
  line-height:18px;
  font-weight:400;
  white-space:pre-wrap;
  overflow-wrap:anywhere;
}

.notice-images{
  margin-top:12px;
  display:grid;
  gap:8px;
}

.notice-images img{
  width:100%;
  max-height:310px;
  display:block;
  object-fit:contain;
  border-radius:5px;
  background:var(--panel2);
}

.notice-more-wrap{
  padding:20px 0 4px;
  display:flex;
  justify-content:center;
}

.notice-more{
  min-height:38px;
  padding:0 16px;
  border:0;
  border-radius:6px;
  background:#111827;
  color:#fff;
  font-size:11px;
  font-weight:500;
  cursor:pointer;
}

.notice-more:disabled{
  opacity:.7;
  cursor:wait;
}

.notice-inline-error{
  margin-top:14px;
  color:#b91c1c;
  font-size:11px;
  text-align:center;
}

/* Notice skeleton */
.notice-avatar-sk{
  width:34px;
  height:34px;
  flex:0 0 34px;
  border-radius:50%;
}

.notice-author-sk{
  flex:1;
  display:grid;
  gap:6px;
}

.notice-name-sk{
  width:42%;
  height:11px;
}

.notice-date-sk{
  width:28%;
  height:8px;
}

.notice-text-sk{
  height:10px;
}

.notice-text-sk.one{
  width:92%;
  margin-top:15px;
}

.notice-text-sk.two{
  width:76%;
  margin-top:7px;
}

.notice-image-sk{
  width:100%;
  height:145px;
  margin-top:14px;
}

/* Book fallback is also inline SVG, no emoji font fetch/render delay. */
.book-cover{
  color:#64748b;
}

html[data-pw-theme="dark"] .notice-head-icon{
  color:#93c5fd;
}

html[data-pw-theme="dark"] .notice-card{
  box-shadow:0 1px 3px rgba(0,0,0,.18);
}

@media(max-width:1100px){
  .notice-grid{
    grid-template-columns:repeat(2,minmax(0,1fr));
  }
}

@media(max-width:680px){
  .notice-grid{
    grid-template-columns:1fr;
  }

  .notice-page-head{
    min-height:58px;
  }

  .notice-images img{
    max-height:none;
  }
}


/* =========================================================
   v5 — dynamic capability mode, zero subject/batch hardcoding
   ========================================================= */

.mode-detect-head{
  min-height:64px;
  padding:13px 4px;
  display:grid;
  align-content:center;
  gap:7px;
  background:var(--panel);
}

.mode-title-sk{
  width:150px;
  height:14px;
}

.mode-subtitle-sk{
  width:210px;
  height:9px;
}

.feed-subject .notice-page-head h1{
  max-width:min(580px,70vw);
  overflow:hidden;
  white-space:nowrap;
  text-overflow:ellipsis;
}


/* =========================================================
   PW MAX Subject — chapter cards + reliable brand logo
   ========================================================= */
.brand img{
  display:block!important;
  width:34px!important;
  height:34px!important;
  flex:0 0 34px!important;
  object-fit:cover!important;
  border-radius:50%!important;
  background:#fff!important;
}

.topic-grid{
  grid-template-columns:repeat(2,minmax(0,1fr))!important;
  gap:14px!important;
}

.topic-card{
  position:relative!important;
  min-height:90px!important;
  padding:16px 20px 16px 31px!important;
  display:flex!important;
  align-items:center!important;
  flex-direction:row!important;
  border:1px solid #dbe3ee!important;
  border-radius:12px!important;
  background:#fff!important;
  box-shadow:0 3px 8px rgba(15,23,42,.12)!important;
  transform:none!important;
  overflow:hidden!important;
}

.topic-card:hover{
  border-color:#cbd5e1!important;
  box-shadow:0 6px 16px rgba(15,23,42,.14)!important;
  transform:translateY(-1px)!important;
}

.topic-accent{
  position:absolute!important;
  left:16px!important;
  top:16px!important;
  bottom:16px!important;
  width:4px!important;
  border-radius:999px!important;
  background:#8b85ff!important;
}

.topic-card-copy{
  min-width:0!important;
  width:100%!important;
}

.topic-card-copy h2{
  margin:0!important;
  overflow:hidden!important;
  color:#111827!important;
  font-size:19px!important;
  line-height:24px!important;
  font-weight:700!important;
  white-space:nowrap!important;
  text-overflow:ellipsis!important;
}

.topic-meta{
  margin:8px 0 0!important;
  display:flex!important;
  align-items:center!important;
  flex-wrap:wrap!important;
  gap:8px!important;
  color:#64748b!important;
  font-size:14px!important;
  line-height:18px!important;
  font-weight:450!important;
}

.topic-meta i{
  width:1px!important;
  height:16px!important;
  flex:0 0 1px!important;
  display:inline-block!important;
  background:#94a3b8!important;
  opacity:.8!important;
}

html[data-pw-theme="dark"] .topic-card{
  background:#0f172a!important;
  border-color:#334155!important;
  box-shadow:0 3px 9px rgba(0,0,0,.25)!important;
}

html[data-pw-theme="dark"] .topic-card:hover{
  border-color:#475569!important;
  box-shadow:0 6px 16px rgba(0,0,0,.32)!important;
}

html[data-pw-theme="dark"] .topic-card-copy h2{
  color:#f8fafc!important;
}

html[data-pw-theme="dark"] .topic-meta{
  color:#94a3b8!important;
}

html[data-pw-theme="dark"] .topic-meta i{
  background:#64748b!important;
}

@media(max-width:680px){
  .topic-grid{
    grid-template-columns:1fr!important;
    gap:11px!important;
  }

  .topic-card{
    min-height:82px!important;
    padding:14px 15px 14px 27px!important;
  }

  .topic-accent{
    left:13px!important;
    top:14px!important;
    bottom:14px!important;
    width:3px!important;
  }

  .topic-card-copy h2{
    font-size:17px!important;
    line-height:22px!important;
  }

  .topic-meta{
    margin-top:7px!important;
    gap:7px!important;
    font-size:12.5px!important;
    line-height:17px!important;
  }

  .topic-meta i{
    height:14px!important;
  }
}


/* v6 — mobile fixed header + sticky academic tabs + lazy tab UI */
.book-card{
  appearance:none;
  width:100%;
  color:var(--text);
  text-align:left;
  cursor:pointer;
  font:inherit;
}
.book-card:focus-visible{
  outline:2px solid var(--brand);
  outline-offset:2px;
}

@media(max-width:900px){
  .top{
    position:fixed!important;
    top:0!important;
    left:0!important;
    right:0!important;
    z-index:75!important;
    width:100%!important;
  }
  .main{
    padding-top:58px!important;
  }
  .content{
    padding-top:0!important;
  }
  .subject-page{
    overflow:visible!important;
  }
  .tabs{
    position:sticky!important;
    top:58px!important;
    z-index:60!important;
    width:100%!important;
    margin:0!important;
    padding:0 4px!important;
    background:color-mix(in srgb,var(--panel) 97%,transparent)!important;
    border-bottom:1px solid var(--border)!important;
    box-shadow:0 4px 12px rgba(15,23,42,.05)!important;
    backdrop-filter:blur(10px);
  }
}

@media(max-width:680px){
  .tabs{
    height:54px!important;
    display:grid!important;
    grid-template-columns:repeat(3,minmax(0,1fr))!important;
    gap:0!important;
    overflow:visible!important;
    align-items:stretch!important;
  }
  .tabs button{
    width:100%!important;
    min-width:0!important;
    height:54px!important;
    padding:0 5px 14px!important;
    overflow:hidden!important;
    text-overflow:ellipsis!important;
    font-size:12.5px!important;
  }
  .area{
    padding-top:18px!important;
  }
  .book-grid{
    grid-template-columns:1fr 1fr!important;
  }
}

@media(max-width:430px){
  .tabs button{font-size:11.5px!important}
}
`}</style></Shell>);
}
