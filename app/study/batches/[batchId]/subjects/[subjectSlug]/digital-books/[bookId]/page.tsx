"use client";

import Link from "next/link";
import StudySidebar from "../../../../../../../../components/StudySidebar";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

type Params = Record<string, string | string[]>;
type ChapterItem = {
  id: string;
  title: string;
  number: number;
  readUrl: string;
  downloadUrl: string;
  zipKey: string;
  entryFilePath: string;
  raw: any;
};

type CacheRow<T> = { at: number; data: T };

const CACHE_VERSION = "24h-v1";
const CACHE_PREFIX = `pwmax:ncert-book:${CACHE_VERSION}:pdf-extract`;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PUBLIC_API_BASE = "https://api.pwmax.live";
const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";
const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

function param(params: Params, key: string) {
  const value = params?.[key];
  return Array.isArray(value) ? value[0] || "" : String(value || "");
}

function firstText(...values: any[]) {
  for (const value of values) {
    if (value === 0) return "0";
    if (value == null) continue;
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value).trim();
      if (text) return text;
    }
  }
  return "";
}

function extractArray(payload: any): any[] {
  const seen = new Set<any>();

  function walk(value: any, depth = 0): any[] {
    if (depth > 8 || value == null) return [];
    if (Array.isArray(value)) return value;
    if (typeof value !== "object" || seen.has(value)) return [];
    seen.add(value);

    for (const key of ["chapterDetails", "chapters", "items", "data", "results", "bookChapters", "allChapters", "contents"]) {
      if (Array.isArray(value?.[key])) return value[key];
    }

    for (const child of Object.values(value)) {
      if (Array.isArray(child) && child.length) return child;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        const found = walk(child, depth + 1);
        if (found.length) return found;
      }
    }

    return [];
  }

  return walk(payload);
}

function deepUrl(value: any, depth = 0, seen = new Set<any>()): string {
  if (value == null || depth > 7) return "";

  if (typeof value === "string") {
    const text = value.trim();
    if (/^https?:\/\//i.test(text)) return text;
    if (text.startsWith("//")) return `https:${text}`;
    if (/^[A-Za-z0-9._/-]+\.(pdf|zip)(\?.*)?$/i.test(text)) {
      const clean = text.replace(/^\/+/, "");
      if (clean.startsWith("ADMIN/")) {
        return `https://static.pw.live/5eb393ee95fab7468a79d189/${clean}`;
      }
      return `https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/${clean}`;
    }
    return "";
  }

  if (typeof value !== "object" || seen.has(value)) return "";
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = deepUrl(item, depth + 1, seen);
      if (found) return found;
    }
    return "";
  }

  const directKeys = [
    "url", "pdfUrl", "pdf_url", "fileUrl", "file_url", "downloadUrl", "download_url",
    "contentUrl", "content_url", "chapterUrl", "chapter_url", "assetUrl", "asset_url", "src",
  ];

  for (const key of directKeys) {
    const found = deepUrl(value?.[key], depth + 1, seen);
    if (found) return found;
  }

  const base = firstText(value?.baseUrl, value?.base_url, value?.host, value?.fileBaseUrl, value?.file_base_url);
  const fileKey = firstText(value?.key, value?.path, value?.fileKey, value?.file_key, value?.filePath, value?.file_path);
  if (base && fileKey) {
    return `${base.replace(/\/+$/, "")}/${fileKey.replace(/^\/+/, "")}`;
  }

  for (const child of Object.values(value)) {
    const found = deepUrl(child, depth + 1, seen);
    if (found) return found;
  }

  return "";
}

function deepZipKey(value: any, depth = 0, seen = new Set<any>()): string {
  if (value == null || depth > 7) return "";

  if (typeof value === "string") {
    const text = value.trim();
    const match = text.match(/(?:\/ADMIN\/|^)([A-Za-z0-9._/-]+\.zip)(?:\?|$)/i);
    return match?.[1]?.replace(/^\/+/, "") || "";
  }

  if (typeof value !== "object" || seen.has(value)) return "";
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const key = deepZipKey(item, depth + 1, seen);
      if (key) return key;
    }
    return "";
  }

  for (const keyName of ["zipKey", "zip_key", "zip", "zipUrl", "zip_url", "file", "fileUrl", "file_url", "url", "downloadUrl"]) {
    const key = deepZipKey(value?.[keyName], depth + 1, seen);
    if (key) return key;
  }

  for (const child of Object.values(value)) {
    const key = deepZipKey(child, depth + 1, seen);
    if (key) return key;
  }

  return "";
}

function normalizeChapter(raw: any, index: number): ChapterItem {
  const id = firstText(raw?._id, raw?.id, raw?.chapterId, raw?.chapter_id, raw?.slug, raw?.code, `chapter-${index + 1}`);
  const title = firstText(raw?.name, raw?.title, raw?.chapterName, raw?.chapter_name, raw?.displayName, raw?.display_name, raw?.label, `Chapter ${index + 1}`);
  const readUrl = deepUrl(raw?.pdfUrl || raw?.fileUrl || raw?.contentUrl || raw?.chapterUrl || raw?.assetUrl || raw?.file || raw?.content || raw);
  const downloadUrl = deepUrl(raw?.downloadUrl || raw?.pdfUrl || raw?.fileUrl || raw?.contentUrl || raw?.file || raw);
  const zipKey = deepZipKey(raw);
  const entryFilePath = firstText(raw?.entryFilePath, raw?.entry_file_path, raw?.readingDetails?.entryFilePath, raw?.readingDetails?.entry_file_path);

  return {
    id,
    title,
    number: Number(raw?.displayChapterNumber || raw?.displayOrder || raw?.chapterNumber || raw?.chapterNo || raw?.sequence || raw?.order || index + 1) || index + 1,
    readUrl,
    downloadUrl,
    zipKey,
    entryFilePath,
    raw,
  };
}

function readCache<T>(key: string): CacheRow<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const storageKey = `${CACHE_PREFIX}:${key}`;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CacheRow<T>;
    if (!parsed || !Array.isArray((parsed as any)?.data)) {
      localStorage.removeItem(storageKey);
      return null;
    }

    if (!Number.isFinite(Number(parsed.at)) || Date.now() - Number(parsed.at) >= CACHE_TTL_MS) {
      localStorage.removeItem(storageKey);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      `${CACHE_PREFIX}:${key}`,
      JSON.stringify({ at: Date.now(), data })
    );
  } catch {}
}

function chapterStateKey(bookId: string, chapterId: string) {
  return `pwmax:ncert-chapter:${bookId}:${chapterId}`;
}

function saveChapterReaderState(bookId: string, chapter: ChapterItem) {
  if (typeof window === "undefined") return;

  const value = JSON.stringify({
    id: chapter.id,
    title: chapter.title,
    readUrl: chapter.readUrl,
    downloadUrl: chapter.downloadUrl,
    zipKey: chapter.zipKey,
    entryFilePath: chapter.entryFilePath,
    raw: chapter.raw,
  });

  const key = chapterStateKey(bookId, chapter.id);

  // localStorage makes the state available to the PDF tab as well.
  try { localStorage.setItem(key, value); } catch {}

  // Keep sessionStorage too so the current reader implementation remains
  // backward-compatible if it still reads from sessionStorage.
  try { sessionStorage.setItem(key, value); } catch {}
}

function isPdfUrl(value: string) {
  try {
    const url = new URL(value, window.location.origin);
    return /\.pdf$/i.test(url.pathname);
  } catch {
    return /\.pdf(?:\?|#|$)/i.test(String(value || ""));
  }
}

function isZipUrl(value: string) {
  try {
    const url = new URL(value, window.location.origin);
    return /\.zip$/i.test(url.pathname);
  } catch {
    return /\.zip(?:\?|#|$)/i.test(String(value || ""));
  }
}

function applyTheme(theme: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(THEME_KEY, theme);
  const resolved = theme === "system"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    : theme;
  document.documentElement.setAttribute("data-pw-theme", resolved);
  document.documentElement.setAttribute("data-theme", resolved);
}

function getThemeIcon(theme: string) {
  if (theme === "light") return "☼";
  if (theme === "dark") return "☾";
  return "▤";
}

function Icon({ name }: { name: string }) {
  const c = { width:20, height:20, viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", strokeWidth:2, strokeLinecap:"round" as const, strokeLinejoin:"round" as const, "aria-hidden":true };
  if(name==="study") return <svg {...c}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z"/></svg>;
  if(name==="batches") return <svg {...c}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>;
  if(name==="my") return <svg {...c}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>;
  if(name==="telegram") return <svg {...c}><path d="M22 2 9.5 14.5"/><path d="m22 2-7 20-5.5-7.5L2 9z"/></svg>;
  if(name==="heart") return <svg {...c}><path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/></svg>;
  if(name==="test") return <svg {...c}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2"/></svg>;
  if(name==="cap") return <svg {...c}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/><path d="M21 8v6"/></svg>;
  if(name==="read") return <svg {...c}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z"/></svg>;
  if(name==="download") return <svg {...c}><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>;
  return <svg {...c}><path d="M4 5h16v14H4z"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16c.8-2 4.2-2 5 0M14 9h3M14 13h3"/></svg>;
}

function Sidebar({open, close}:{open:boolean; close:()=>void}) {
  return <StudySidebar open={open} onClose={close} />;
}

function Shell({children,onBack}:{children:ReactNode;onBack:()=>void}) {
  const [menu,setMenu]=useState(false);
  const [online,setOnline]=useState(true);
  const [theme,setTheme]=useState("system");
  const [themeMenu,setThemeMenu]=useState(false);

  useEffect(()=>{const u=()=>setOnline(navigator.onLine);u();window.addEventListener("online",u);window.addEventListener("offline",u);return()=>{window.removeEventListener("online",u);window.removeEventListener("offline",u)}},[]);
  useEffect(()=>{const saved=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";setTheme(saved);applyTheme(saved);const media=window.matchMedia("(prefers-color-scheme: dark)");const sync=()=>{const current=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";if(current==="system")applyTheme("system")};media.addEventListener?.("change",sync);return()=>media.removeEventListener?.("change",sync)},[]);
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

function BookPlaceholder(){return <div className="book-placeholder" aria-hidden="true"><svg width="72" height="72" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M8 8h13a6 6 0 0 1 6 6v27H14a6 6 0 0 0-6 6z"/><path d="M40 8H35a8 8 0 0 0-8 8v25h7a6 6 0 0 1 6 6z"/><path d="M14 16h7M14 23h7M33 16h2"/></svg></div>}

export default function DigitalBookChaptersPage(){
  const router=useRouter();
  const params=useParams<Params>();
  const searchParams=useSearchParams();

  const batchId=param(params,"batchId");
  const subjectSlug=param(params,"subjectSlug");
  const bookId=param(params,"bookId");

  useEffect(()=>{
    if(typeof window==="undefined")return;

    // Keep selected-batch context alive when a user entered the book through
    // a subject route, then make the Digital Books sidebar state authoritative.
    const query=new URLSearchParams(window.location.search);
    const routeBatchId=firstText(query.get("routeBatchId"),batchId);
    const apiBatchId=firstText(query.get("batchId"),batchId,routeBatchId);

    try{
      for(const key of ["selected_batch","pwmax:selected-batch-id","pwmax_selected_batch","pwmax_selected_schedule_batch"]){
        localStorage.setItem(key,apiBatchId);
      }
      const oldRaw=localStorage.getItem("pwmax:selected-batch-summary");
      let old:any={};try{old=oldRaw?JSON.parse(oldRaw):{}}catch{}
      const summary={...old,id:routeBatchId,batchId:apiBatchId,scheduleBatchId:apiBatchId};
      localStorage.setItem("pwmax:selected-batch-summary",JSON.stringify(summary));
      localStorage.setItem("pwmax_selected_batch_object",JSON.stringify(summary));
      document.cookie=`selected_batch=${encodeURIComponent(apiBatchId)}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`;
    }catch{}

    const syncSidebar=()=>{
      const nav=document.querySelector(".pws-nav");
      if(!nav)return;
      const batches=nav.querySelector('a[href="/study/batches"]');
      const books=nav.querySelector('a[href="/study/books"]');
      batches?.classList.remove("active");
      batches?.removeAttribute("aria-current");
      books?.classList.add("active");
      books?.setAttribute("aria-current","page");
    };

    syncSidebar();
    const frame=requestAnimationFrame(syncSidebar);
    const timers=[
      window.setTimeout(syncSidebar,120),
      window.setTimeout(syncSidebar,600),
      window.setTimeout(syncSidebar,1500),
    ];
    window.addEventListener("pageshow",syncSidebar);
    window.addEventListener("popstate",syncSidebar);
    return()=>{
      cancelAnimationFrame(frame);
      timers.forEach((id)=>clearTimeout(id));
      window.removeEventListener("pageshow",syncSidebar);
      window.removeEventListener("popstate",syncSidebar);
    };
  },[batchId]);

  const [bookName,setBookName]=useState(()=>firstText(searchParams.get("bookName"),"Digital Book"));
  const [bookImage,setBookImage]=useState(()=>firstText(searchParams.get("bookImage")));
  const [chapters,setChapters]=useState<ChapterItem[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  const cacheKey=useMemo(()=>`chapters:${bookId}`,[bookId]);

  useEffect(()=>{
    if(typeof window==="undefined")return;
    try{
      const key=`pwmax:digital-book:${bookId}`;
      const saved=
        localStorage.getItem(key) ||
        sessionStorage.getItem(key);
      if(!saved)return;
      const parsed=JSON.parse(saved);
      setBookName(current=>firstText(searchParams.get("bookName"),parsed?.title,parsed?.name,current,"Digital Book"));
      setBookImage(current=>firstText(searchParams.get("bookImage"),parsed?.imageUrl,parsed?.coverImageUrl,current));
    }catch{}
  },[bookId,searchParams]);

  const loadChapters=useCallback(async(force=false)=>{
    if(!bookId){setLoading(false);setError("Book ID missing.");return}
    if(!force){const cached=readCache<ChapterItem[]>(cacheKey);if(cached){setChapters(cached.data);setLoading(false);setError("");return}}
    setLoading(true);setError("");
    try{
      const response=await fetch(`${PUBLIC_API_BASE}/api/ncert-chapters?bookId=${encodeURIComponent(bookId)}`,{credentials:"omit",cache:"no-store"});
      let payload:any=null;try{payload=await response.json()}catch{}
      if(!response.ok)throw new Error(firstText(payload?.message,payload?.error,`Request failed (${response.status})`));
      const items=extractArray(payload).map(normalizeChapter).sort((a,b)=>a.number-b.number);
      const apiBook=payload?.book || payload?.raw?.data || null;
      if(apiBook){
        setBookName(current=>firstText(searchParams.get("bookName"),apiBook?.title,current,"Digital Book"));
        setBookImage(current=>firstText(searchParams.get("bookImage"),apiBook?.coverImage?.fullUrl,apiBook?.coverImage?.url,current));
      }
      setChapters(items);writeCache(cacheKey,items);
    }catch(reason:any){setError(firstText(reason?.message,"Could not load book chapters."));setChapters([])}finally{setLoading(false)}
  },[bookId,cacheKey,searchParams]);

  useEffect(()=>{void loadChapters(false)},[loadChapters]);

  function chapterReaderPath(
    chapter:ChapterItem,
    mode:"read"|"pdf"="read"
  ){
    const q=new URLSearchParams();
    q.set("chapterName",chapter.title);

    const directPdf = isPdfUrl(chapter.downloadUrl)
      ? chapter.downloadUrl
      : isPdfUrl(chapter.readUrl)
        ? chapter.readUrl
        : "";

    if(mode==="read"){
      if(chapter.readUrl)q.set("url",chapter.readUrl);
    }else{
      // PDF button must never send a ZIP URL as the PDF source.
      if(directPdf) q.set("url",directPdf);

      // If the chapter is ZIP-backed, the reader gets the same extraction
      // inputs used by Read and is explicitly asked for the extracted PDF.
      q.set("pdf","1");
      q.set("extract","1");
      q.set("format","pdf");
      q.set("download","1");
    }

    if(chapter.zipKey)q.set("zipKey",chapter.zipKey);
    if(chapter.entryFilePath)q.set("entryFilePath",chapter.entryFilePath);
    if(bookName)q.set("bookName",bookName);
    if(bookImage)q.set("bookImage",bookImage);

    return `/study/batches/${encodeURIComponent(batchId)}/subjects/${encodeURIComponent(subjectSlug)}/digital-books/${encodeURIComponent(bookId)}/${encodeURIComponent(chapter.id)}?${q.toString()}`;
  }

  function openRead(chapter:ChapterItem){
    saveChapterReaderState(bookId,chapter);
    router.push(chapterReaderPath(chapter,"read"),{scroll:false});
  }

  function openDownload(chapter:ChapterItem){
    saveChapterReaderState(bookId,chapter);

    // Direct PDF: reader receives the PDF URL.
    // ZIP-backed chapter: no ZIP URL is passed as `url`; reader must use
    // zipKey/entryFilePath and return the extracted chapter as PDF.
    const pdfPath=chapterReaderPath(chapter,"pdf");
    window.open(pdfPath,"_blank","noopener,noreferrer");
  }

  return <Shell onBack={()=>router.back()}>
    <section className="book-page" data-pw-version="ncert-book-chapters-v4-lifetime-pdf-extract">
      <div className="book-hero">
        <div className="book-cover-large">{bookImage?<img src={bookImage} alt={bookName}/>:<BookPlaceholder/>}</div>
        <div className="book-info"><span className="eyebrow">Digital Book</span><h1>{bookName||"Digital Book"}</h1><p>{loading?"Loading chapters...":`${chapters.length} Chapters`}</p></div>
      </div>

      <div className="chapter-head"><div><span>Book Contents</span><h2>Chapters</h2></div>{!loading&&chapters.length?<strong>{chapters.length}</strong>:null}</div>
      <div className="divider"/>

      <section className="chapter-area">
        {loading?<div className="chapter-list">{Array.from({length:8}).map((_,i)=><div className="chapter-row skeleton-row" key={i}><div className="sk chapter-no"/><div className="sk chapter-title"/><div className="sk chapter-action"/><div className="sk chapter-action"/></div>)}</div>:error?<div className="state"><strong>Could not load chapters.</strong><span>{error}</span><button onClick={()=>void loadChapters(true)}>Retry</button></div>:chapters.length===0?<div className="state">No chapters available yet.</div>:<div className="chapter-list">{chapters.map((chapter,index)=><article className="chapter-row" key={`${chapter.id}-${index}`}><div className="chapter-number">{String(index+1).padStart(2,"0")}</div><div className="chapter-copy"><span>Chapter {index+1}</span><h3>{chapter.title}</h3></div><div className="chapter-actions"><button type="button" className="chapter-action read" onClick={()=>openRead(chapter)} aria-label={`Read ${chapter.title}`} title="Read"><Icon name="read"/><span>Read</span></button><button type="button" className="chapter-action download" onClick={()=>openDownload(chapter)} aria-label={`Download ${chapter.title} as PDF`} title="Download PDF"><Icon name="download"/><span>PDF</span></button></div></article>)}</div>}
      </section>
    </section>

    <style jsx global>{`
      :root{--bg:#f6f8fc;--panel:#fff;--panel2:#f8fbff;--text:#0f172a;--muted:#64748b;--border:#d9e5f4;--soft:#f1f5f9;--active:#252a31;--activeText:#fff;--brand:#5b50f6}
      html[data-pw-theme="dark"]{--bg:#0b1220;--panel:#111827;--panel2:#172033;--text:#f8fafc;--muted:#94a3b8;--border:#2b3a52;--soft:#1e293b;--active:#252a31;--activeText:#fff}
      *{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,Arial,system-ui,sans-serif}button{font:inherit;color:inherit}a{color:inherit;text-decoration:none}
      .app{display:flex;min-height:100vh;background:var(--bg);color:var(--text)}.side{width:256px;min-width:256px;height:100vh;position:fixed;left:0;top:0;z-index:40;background:var(--panel);border-right:1px solid var(--border)}
      /* Hard visual fallback for browsers still holding an older shared sidebar JS chunk. */
      .pws-nav a[href="/study/batches"].active{background:transparent!important;color:#0f172a!important;box-shadow:none!important}
      .pws-nav a[href="/study/books"]{background:linear-gradient(100deg,#2563eb,#1d4ed8)!important;color:#fff!important;box-shadow:0 9px 22px rgba(37,99,235,.18)!important}
      html[data-pw-theme="dark"] .pws-nav a[href="/study/batches"].active{background:transparent!important;color:#f8fafc!important}
      .brand{height:74px;padding:0 24px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--border)}.brand img{width:40px;height:40px;border-radius:50%;object-fit:cover;background:var(--soft)}.brand-cap{margin-left:auto}.side nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}.side nav a{min-height:46px;padding:13px 16px;display:flex;align-items:center;gap:12px;border-radius:6px;font-size:14px;font-weight:500}.side nav a:hover{background:var(--soft)}.side nav a.active{background:var(--active);color:var(--activeText)}.nav-icon{width:20px;height:20px;display:grid;place-items:center}
      .main{flex:1;min-width:0;min-height:100vh;margin-left:0;background:var(--bg)}.top{height:58px;padding:0 20px;position:sticky;top:0;z-index:60;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--panel) 96%,transparent);box-shadow:0 1px 3px rgba(15,23,42,.06);backdrop-filter:blur(10px)}.top-left{display:flex;align-items:center;gap:12px}.hamb,.back,.theme{border:0;background:transparent;cursor:pointer}.hamb{display:none;font-size:18px}.back{min-height:34px;padding:0 6px;display:flex;align-items:center;gap:8px}.back-arrow{font-size:22px}.right{margin-left:auto;display:flex;align-items:center;gap:14px;position:relative}.theme-wrap{position:relative}.theme{width:36px;height:36px;font-size:27px}.theme-menu{position:absolute;right:0;top:42px;z-index:100;width:170px;overflow:hidden;border:1px solid var(--border);border-radius:9px;background:var(--panel);box-shadow:0 10px 30px rgba(15,23,42,.18)}.theme-menu button{width:100%;height:43px;padding:0 14px;display:flex;align-items:center;gap:10px;border:0;background:var(--panel)}.theme-menu button:hover,.theme-menu button.selected{background:var(--soft)}
      .online{min-height:27px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;border:1px solid #bbf7d0;border-radius:999px;background:#f0fdf4;color:#166534;font-size:10px}.online i{width:6px;height:6px;border-radius:50%;background:#22c55e}.online.off{border-color:#fecaca;background:#fff1f2;color:#b91c1c}.online.off i{background:#ef4444}.avatar{width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--soft);font-size:13px}.user-name{font-size:13px}.content{min-height:calc(100vh - 58px);padding:18px 18px 40px;background:var(--bg)}
      .book-page{max-width:1180px;margin:0 auto;background:var(--panel);border:1px solid var(--border);border-radius:12px;overflow:hidden;box-shadow:0 6px 22px rgba(15,23,42,.04)}.book-hero{min-height:250px;padding:28px 30px;display:flex;align-items:center;gap:30px;background:linear-gradient(135deg,color-mix(in srgb,var(--brand) 7%,var(--panel)),var(--panel) 46%,color-mix(in srgb,#38bdf8 5%,var(--panel)))}.book-cover-large{width:154px;min-width:154px;aspect-ratio:4/5;display:grid;place-items:center;overflow:hidden;border:1px solid var(--border);border-radius:12px;background:var(--panel2);box-shadow:0 12px 30px rgba(15,23,42,.10)}.book-cover-large img{width:100%;height:100%;object-fit:contain;background:#fff}.book-placeholder{width:100%;height:100%;display:grid;place-items:center;color:var(--muted)}.eyebrow{display:inline-flex;min-height:27px;padding:0 10px;align-items:center;border-radius:999px;background:color-mix(in srgb,var(--brand) 10%,var(--panel));color:var(--brand);font-size:12px;font-weight:700}.book-info h1{max-width:720px;margin:12px 0 8px;font-size:30px;line-height:38px}.book-info p{margin:0;color:var(--muted);font-size:14px}
      .chapter-head{min-height:78px;padding:17px 30px;display:flex;align-items:center;justify-content:space-between}.chapter-head span{display:block;margin-bottom:2px;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.08em}.chapter-head h2{margin:0;font-size:22px}.chapter-head strong{min-width:38px;height:38px;padding:0 10px;display:grid;place-items:center;border-radius:999px;background:var(--soft);font-size:13px}.divider{height:1px;background:var(--border)}.chapter-area{padding:20px 24px 28px}.chapter-list{display:flex;flex-direction:column;gap:10px}.chapter-row{min-height:78px;padding:12px 14px;display:grid;grid-template-columns:48px minmax(0,1fr) auto;align-items:center;gap:14px;border:1px solid var(--border);border-radius:10px;background:var(--panel)}.chapter-row:hover{border-color:color-mix(in srgb,var(--brand) 38%,var(--border));box-shadow:0 4px 14px rgba(15,23,42,.05)}.chapter-number{width:42px;height:42px;display:grid;place-items:center;border-radius:10px;background:var(--soft);color:var(--brand);font-size:13px;font-weight:800}.chapter-copy{min-width:0}.chapter-copy span{display:block;margin-bottom:2px;color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.07em}.chapter-copy h3{margin:0;overflow:hidden;font-size:15px;line-height:21px;text-overflow:ellipsis;white-space:nowrap}.chapter-actions{display:flex;gap:8px}.chapter-action{min-width:84px;height:40px;padding:0 11px;display:inline-flex;align-items:center;justify-content:center;gap:7px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700}.chapter-action.read{border:1px solid color-mix(in srgb,var(--brand) 45%,var(--border));background:color-mix(in srgb,var(--brand) 7%,var(--panel));color:var(--brand)}.chapter-action.download{border:1px solid var(--border);background:var(--panel)}
      .state{min-height:170px;padding:26px;display:grid;place-items:center;gap:8px;border:1px dashed var(--border);border-radius:12px;color:var(--muted);text-align:center;font-size:13px}.state button{min-height:36px;padding:0 16px;border:0;border-radius:7px;background:#111827;color:#fff}.sk{border-radius:6px;background:linear-gradient(90deg,var(--soft) 25%,color-mix(in srgb,var(--soft) 70%,var(--border)) 37%,var(--soft) 63%);background-size:400% 100%;animation:shimmer 1.2s ease infinite}.skeleton-row{pointer-events:none}.sk.chapter-no{width:42px;height:42px}.sk.chapter-title{width:min(460px,78%);height:16px}.sk.chapter-action{width:84px;height:40px}@keyframes shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}.backdrop{display:none;position:fixed;inset:0;z-index:85;border:0;background:rgba(15,23,42,.45)}
      @media(max-width:900px){.side{transform:translateX(-105%);transition:transform .2s;z-index:95}.side.open{transform:translateX(0)}.backdrop.show{display:block}.main{width:100%;margin-left:0}.hamb{display:block}.top{position:fixed;left:0;right:0;top:0;z-index:90;padding:0 10px}.content{padding:72px 10px 28px}.book-hero{padding:22px 18px;gap:18px}.book-cover-large{width:126px;min-width:126px}.book-info h1{font-size:24px;line-height:30px}.chapter-head{padding:15px 18px}.chapter-area{padding:14px}.chapter-row{grid-template-columns:42px minmax(0,1fr) auto;padding:10px}.chapter-number{width:38px;height:38px}.chapter-action{min-width:40px;width:40px;height:40px;padding:0}.chapter-action span{display:none}.chapter-actions{gap:6px}}
      @media(max-width:600px){.user-name{display:none}.online-text{display:none}.online{width:28px;min-width:28px;height:28px;min-height:28px;justify-content:center;padding:0}.avatar{width:32px;height:32px}.theme{width:32px;height:32px;font-size:24px}.book-hero{min-height:0;align-items:flex-start}.book-cover-large{width:92px;min-width:92px}.book-info h1{margin-top:9px;font-size:19px;line-height:24px}.book-info p{font-size:12px}.eyebrow{min-height:23px;padding:0 8px;font-size:10px}.chapter-head{min-height:68px}.chapter-head h2{font-size:19px}.chapter-row{min-height:70px;gap:9px}.chapter-copy h3{font-size:13px;line-height:18px}.chapter-copy span{font-size:9px}.chapter-number{width:34px;height:34px;font-size:11px}.chapter-action{min-width:36px;width:36px;height:36px}.chapter-area{padding:12px 10px 18px}}
    `}</style>
  </Shell>;
}
