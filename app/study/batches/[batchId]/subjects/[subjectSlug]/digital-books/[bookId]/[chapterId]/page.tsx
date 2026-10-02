"use client";

import Link from "next/link";
import StudySidebar from "../../../../../../../../../components/StudySidebar";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Params = Record<string, string | string[]>;
type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

type StoredChapter = {
  id?: string;
  title?: string;
  readUrl?: string;
  downloadUrl?: string;
  zipKey?: string;
  entryFilePath?: string;
  raw?: any;
};

const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";
const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";
const CHAPTER_ZIP_CACHE = "pwmax-ncert-chapter-zip-lifetime-v1";
const CHAPTER_HTML_CACHE_PREFIX = "pwmax:ncert-reader-html:lifetime-v1:";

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

async function readLifetimeZipCache(cacheKey: string) {
  if (
    typeof window === "undefined" ||
    !("caches" in window) ||
    !cacheKey
  ) {
    return null;
  }

  try {
    const cache = await caches.open(CHAPTER_ZIP_CACHE);
    const cached = await cache.match(cacheKey);
    return cached ? await cached.arrayBuffer() : null;
  } catch {
    return null;
  }
}

async function writeLifetimeZipCache(
  cacheKey: string,
  response: Response
) {
  if (
    typeof window === "undefined" ||
    !("caches" in window) ||
    !cacheKey
  ) {
    return;
  }

  try {
    const cache = await caches.open(CHAPTER_ZIP_CACHE);
    await cache.put(cacheKey, response.clone());
  } catch {}
}

function htmlCacheKey(bookId: string, chapterId: string, entryFilePath: string) {
  return `${CHAPTER_HTML_CACHE_PREFIX}${bookId}:${chapterId}:${normalizeZipPath(entryFilePath || "index")}`;
}

function readLifetimeHtmlCache(
  bookId: string,
  chapterId: string,
  entryFilePath: string
) {
  if (typeof window === "undefined") return "";

  try {
    return localStorage.getItem(
      htmlCacheKey(bookId, chapterId, entryFilePath)
    ) || "";
  } catch {
    return "";
  }
}

function writeLifetimeHtmlCache(
  bookId: string,
  chapterId: string,
  entryFilePath: string,
  html: string
) {
  if (typeof window === "undefined" || !html) return;

  try {
    localStorage.setItem(
      htmlCacheKey(bookId, chapterId, entryFilePath),
      html
    );
  } catch {}
}

function normalizeZipPath(value: string) {
  const raw = String(value || "").replace(/\\/g, "/").split(/[?#]/)[0];
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function dirname(value: string) {
  const clean = normalizeZipPath(value);
  const index = clean.lastIndexOf("/");
  return index >= 0 ? clean.slice(0, index + 1) : "";
}

function resolveZipPath(baseFile: string, ref: string) {
  const raw = String(ref || "").trim();
  if (!raw) return "";
  if (/^(?:data:|blob:|https?:|mailto:|tel:)/i.test(raw)) return raw;
  if (raw.startsWith("#")) return raw;

  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch {}

  if (decoded.startsWith("/")) return normalizeZipPath(decoded);
  return normalizeZipPath(`${dirname(baseFile)}${decoded}`);
}

function mimeFor(name: string) {
  const ext = name.toLowerCase().split(".").pop() || "";
  const map: Record<string,string> = {
    html:"text/html;charset=utf-8", htm:"text/html;charset=utf-8", xhtml:"application/xhtml+xml;charset=utf-8",
    css:"text/css;charset=utf-8", js:"text/javascript;charset=utf-8", json:"application/json;charset=utf-8",
    png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", gif:"image/gif", webp:"image/webp", svg:"image/svg+xml",
    bmp:"image/bmp", ico:"image/x-icon", avif:"image/avif",
    woff:"font/woff", woff2:"font/woff2", ttf:"font/ttf", otf:"font/otf",
    mp3:"audio/mpeg", m4a:"audio/mp4", wav:"audio/wav", ogg:"audio/ogg",
    mp4:"video/mp4", webm:"video/webm", pdf:"application/pdf",
  };
  return map[ext] || "application/octet-stream";
}

function parseZipEntries(buffer: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const minimum = 22;
  if (view.byteLength < minimum) throw new Error("ZIP file is incomplete.");

  const searchStart = Math.max(0, view.byteLength - 65557);
  let eocd = -1;
  for (let offset = view.byteLength - minimum; offset >= searchStart; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error("ZIP directory not found.");

  const totalEntries = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (centralOffset === 0xffffffff || totalEntries === 0xffff) {
    throw new Error("ZIP64 is not supported in this reader.");
  }

  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let cursor = centralOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > view.byteLength || view.getUint32(cursor, true) !== 0x02014b50) break;

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameBytes = bytes.slice(cursor + 46, cursor + 46 + nameLength);
    const name = normalizeZipPath(decoder.decode(nameBytes));

    if (name && !name.endsWith("/")) {
      entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    }

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  if (!entries.length) throw new Error("No readable files found in ZIP.");
  return entries;
}

async function extractZipEntry(buffer: ArrayBuffer, entry: ZipEntry) {
  const view = new DataView(buffer);
  if (entry.localOffset + 30 > view.byteLength || view.getUint32(entry.localOffset, true) !== 0x04034b50) {
    throw new Error(`Invalid ZIP entry: ${entry.name}`);
  }

  const nameLength = view.getUint16(entry.localOffset + 26, true);
  const extraLength = view.getUint16(entry.localOffset + 28, true);
  const start = entry.localOffset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > view.byteLength) throw new Error(`Incomplete ZIP entry: ${entry.name}`);

  const compressed = new Uint8Array(buffer.slice(start, end));
  if (entry.method === 0) return compressed;

  if (entry.method === 8) {
    const DecompressionStreamCtor = (globalThis as any).DecompressionStream;
    if (!DecompressionStreamCtor) throw new Error("This browser cannot decompress the book ZIP.");
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStreamCtor("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  throw new Error(`Unsupported ZIP compression method ${entry.method}.`);
}

function findZipEntry(entries: ZipEntry[], name: string) {
  const clean = normalizeZipPath(name);
  const exact = entries.find((entry) => entry.name === clean);
  if (exact) return exact;
  const lower = clean.toLowerCase();
  return entries.find((entry) => entry.name.toLowerCase() === lower) || null;
}

async function rewriteCssUrls(
  cssText: string,
  cssPath: string,
  getAssetUrl: (path: string, baseFile: string) => Promise<string>
) {
  const regex = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;
  const matches = [...cssText.matchAll(regex)];
  if (!matches.length) return cssText;

  let result = "";
  let cursor = 0;
  for (const match of matches) {
    const index = match.index ?? 0;
    result += cssText.slice(cursor, index);
    const original = String(match[2] || "").trim();
    let replacement = original;
    if (!/^(?:data:|blob:|https?:|#)/i.test(original)) {
      try { replacement = (await getAssetUrl(original, cssPath)) || original; } catch {}
    }
    result += `url("${replacement.replace(/"/g, "%22")}")`;
    cursor = index + match[0].length;
  }
  return result + cssText.slice(cursor);
}

async function buildChapterDocument(
  zipBuffer: ArrayBuffer,
  entries: ZipEntry[],
  entryFilePath: string,
  registerBlobUrl: (url: string) => void
) {
  const entryMap = new Map(entries.map((entry) => [entry.name, entry]));
  const lowerMap = new Map(entries.map((entry) => [entry.name.toLowerCase(), entry]));
  const assetCache = new Map<string,string>();
  const decoder = new TextDecoder("utf-8");

  const lookup = (path: string) => {
    const clean = normalizeZipPath(path);
    return entryMap.get(clean) || lowerMap.get(clean.toLowerCase()) || null;
  };

  const getAssetUrl = async (ref: string, baseFile: string): Promise<string> => {
    const raw = String(ref || "").trim();
    if (!raw) return "";
    if (/^(?:data:|blob:|https?:)/i.test(raw)) return raw;
    if (raw.startsWith("#")) return raw;

    const resolved = resolveZipPath(baseFile, raw);
    if (!resolved || /^(?:data:|blob:|https?:|#)/i.test(resolved)) return resolved;
    if (assetCache.has(resolved)) return assetCache.get(resolved)!;

    const entry = lookup(resolved);
    if (!entry) return "";
    const bytes = await extractZipEntry(zipBuffer, entry);

    if (/\.css$/i.test(resolved)) {
      const css = await rewriteCssUrls(decoder.decode(bytes), resolved, getAssetUrl);
      const url = URL.createObjectURL(new Blob([css], { type: "text/css;charset=utf-8" }));
      assetCache.set(resolved, url);
      registerBlobUrl(url);
      return url;
    }

    const url = URL.createObjectURL(new Blob([bytes], { type: mimeFor(resolved) }));
    assetCache.set(resolved, url);
    registerBlobUrl(url);
    return url;
  };

  let selected = findZipEntry(entries, entryFilePath);
  if (!selected) {
    selected = entries.find((entry) => /\.(?:xhtml|html|htm)$/i.test(entry.name)) || null;
  }
  if (!selected) throw new Error("Chapter HTML file was not found inside the ZIP.");

  const htmlBytes = await extractZipEntry(zipBuffer, selected);
  const parser = new DOMParser();
  const doc = parser.parseFromString(decoder.decode(htmlBytes), "text/html");

  doc.querySelectorAll("script, iframe, frame, object[type='text/html']").forEach((node) => node.remove());

  const stylesheetLinks = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]'));
  for (const link of stylesheetLinks) {
    const href = link.getAttribute("href") || "";
    if (!href || /^(?:data:|blob:|https?:)/i.test(href)) continue;
    const cssPath = resolveZipPath(selected.name, href);
    const cssEntry = lookup(cssPath);
    if (!cssEntry) continue;
    try {
      const cssBytes = await extractZipEntry(zipBuffer, cssEntry);
      const css = await rewriteCssUrls(decoder.decode(cssBytes), cssPath, getAssetUrl);
      const style = doc.createElement("style");
      style.textContent = css;
      link.replaceWith(style);
    } catch {}
  }

  const styleNodes = Array.from(doc.querySelectorAll<HTMLStyleElement>("style"));
  for (const style of styleNodes) {
    if (style.textContent) {
      try { style.textContent = await rewriteCssUrls(style.textContent, selected.name, getAssetUrl); } catch {}
    }
  }

  const rewriteAttr = async (selector: string, attr: string) => {
    const nodes = Array.from(doc.querySelectorAll<HTMLElement>(selector));
    for (const node of nodes) {
      const value = node.getAttribute(attr) || "";
      if (!value || /^(?:data:|blob:|https?:|#)/i.test(value)) continue;
      const url = await getAssetUrl(value, selected!.name);
      if (url) node.setAttribute(attr, url);
    }
  };

  await rewriteAttr("img[src]", "src");
  await rewriteAttr("source[src]", "src");
  await rewriteAttr("video[src]", "src");
  await rewriteAttr("video[poster]", "poster");
  await rewriteAttr("audio[src]", "src");
  await rewriteAttr("embed[src]", "src");
  await rewriteAttr("object[data]", "data");
  await rewriteAttr("input[type='image'][src]", "src");

  for (const image of Array.from(doc.querySelectorAll<SVGElement>("image"))) {
    const href = image.getAttribute("href") || image.getAttribute("xlink:href") || "";
    if (!href || /^(?:data:|blob:|https?:|#)/i.test(href)) continue;
    const url = await getAssetUrl(href, selected.name);
    if (url) {
      image.setAttribute("href", url);
      image.setAttribute("xlink:href", url);
    }
  }

  for (const node of Array.from(doc.querySelectorAll<HTMLElement>("[style]"))) {
    const style = node.getAttribute("style") || "";
    if (!style.includes("url(")) continue;
    try { node.setAttribute("style", await rewriteCssUrls(style, selected.name, getAssetUrl)); } catch {}
  }

  for (const img of Array.from(doc.querySelectorAll<HTMLImageElement>("img[srcset]"))) {
    const srcset = img.getAttribute("srcset") || "";
    const parts = srcset.split(",").map((part) => part.trim()).filter(Boolean);
    const rewritten: string[] = [];
    for (const part of parts) {
      const bits = part.split(/\s+/);
      const src = bits.shift() || "";
      const url = /^(?:data:|blob:|https?:)/i.test(src) ? src : await getAssetUrl(src, selected.name);
      rewritten.push([url || src, ...bits].join(" "));
    }
    if (rewritten.length) img.setAttribute("srcset", rewritten.join(", "));
  }

  for (const anchor of Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const href = anchor.getAttribute("href") || "";
    if (!href) continue;
    if (href.startsWith("#")) continue;
    if (/^https?:/i.test(href)) {
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      continue;
    }
    if (/^(?:mailto:|tel:)/i.test(href)) continue;
    const hashIndex = href.indexOf("#");
    const fragment = hashIndex >= 0 ? href.slice(hashIndex) : "";
    const path = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
    const resolved = resolveZipPath(selected.name, path);
    if (!path || normalizeZipPath(resolved) === normalizeZipPath(selected.name)) {
      anchor.setAttribute("href", fragment || "#");
    } else {
      anchor.setAttribute("href", fragment || "#");
      anchor.setAttribute("title", "This link belongs to another book section");
    }
  }

  const readerStyle = doc.createElement("style");
  readerStyle.textContent = `
    :root{color-scheme:light}
    html{background:#fff!important;color:#111827!important;scroll-behavior:smooth}
    body{max-width:980px;margin:0 auto!important;padding:28px 32px 64px!important;background:#fff!important;color:#111827!important;font-family:Georgia,'Times New Roman',serif!important;line-height:1.65!important;overflow-wrap:anywhere}
    img,svg,video,canvas{max-width:100%!important;height:auto!important}
    table{max-width:100%!important;border-collapse:collapse!important;overflow:auto!important}
    pre,code{white-space:pre-wrap!important;overflow-wrap:anywhere!important}
    a{color:#4f46e5!important;text-decoration:none} a:hover{text-decoration:underline}
    p{line-height:1.7!important}
    @media(max-width:700px){body{padding:18px 16px 54px!important;font-size:15px!important}h1{font-size:25px!important}h2{font-size:21px!important}h3{font-size:18px!important}}
  `;
  doc.head.appendChild(readerStyle);

  const meta = doc.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width, initial-scale=1";
  doc.head.appendChild(meta);

  return "<!doctype html>\n" + doc.documentElement.outerHTML;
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
  if(name==="download") return <svg {...c}><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>;
  if(name==="reload") return <svg {...c}><path d="M20 6v5h-5"/><path d="M19 11a8 8 0 1 0 1 5"/></svg>;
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

  useEffect(()=>{const update=()=>setOnline(navigator.onLine);update();window.addEventListener("online",update);window.addEventListener("offline",update);return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update)}},[]);
  useEffect(()=>{const saved=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";setTheme(saved);applyTheme(saved);const media=window.matchMedia("(prefers-color-scheme: dark)");const sync=()=>{const current=localStorage.getItem(THEME_KEY)||localStorage.getItem(LEGACY_THEME_KEY)||"system";if(current==="system")applyTheme("system")};media.addEventListener?.("change",sync);return()=>media.removeEventListener?.("change",sync)},[]);
  function chooseTheme(next:string){setTheme(next);localStorage.setItem(THEME_KEY,next);localStorage.setItem(LEGACY_THEME_KEY,next);applyTheme(next);setThemeMenu(false)}

  return <div className="app" onClick={()=>setThemeMenu(false)}>
    <Sidebar open={menu} close={()=>setMenu(false)}/>
    <div className="main">
      <header className="top">
        <div className="top-left"><button className="hamb" onClick={(event)=>{event.stopPropagation();setMenu(true)}} aria-label="Open menu">☰</button><button className="back" onClick={onBack}><span className="back-arrow">‹</span><span>Back</span></button></div>
        <div className="right" onClick={(event)=>event.stopPropagation()}>
          <div className="theme-wrap"><button className="theme" onClick={()=>setThemeMenu(value=>!value)} aria-label="Theme">{getThemeIcon(theme)}</button>{themeMenu?<div className="theme-menu"><button className={theme==="light"?"selected":""} onClick={()=>chooseTheme("light")}>☼ <span>Light</span></button><button className={theme==="dark"?"selected":""} onClick={()=>chooseTheme("dark")}>☾ <span>Dark</span></button><button className={theme==="system"?"selected":""} onClick={()=>chooseTheme("system")}>▤ <span>System</span></button></div>:null}</div>
          <span className={`online ${online?"":"off"}`}><i/><span className="online-text">{online?"Online":"Offline"}</span></span>
          <span className="user-name">PW MAX</span><span className="avatar">PM</span>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  </div>;
}

export default function DigitalBookChapterReaderPage(){
  const router=useRouter();
  const params=useParams<Params>();
  const searchParams=useSearchParams();
  const batchId=param(params,"batchId");
  const subjectSlug=param(params,"subjectSlug");
  const bookId=param(params,"bookId");
  const chapterId=param(params,"chapterId");

  useEffect(()=>{
    if(typeof window==="undefined")return;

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

  const [chapterName,setChapterName]=useState(firstText(searchParams.get("chapterName"),"Chapter"));
  const [bookName,setBookName]=useState(firstText(searchParams.get("bookName"),"Digital Book"));
  const [zipKey,setZipKey]=useState(firstText(searchParams.get("zipKey")));
  const [zipUrl,setZipUrl]=useState(firstText(searchParams.get("url")));
  const [entryFilePath,setEntryFilePath]=useState(firstText(searchParams.get("entryFilePath")));
  const [html,setHtml]=useState("");
  const [loading,setLoading]=useState(true);
  const [status,setStatus]=useState("Opening chapter…");
  const [error,setError]=useState("");
  const blobUrlsRef=useRef<string[]>([]);

  const cleanupBlobs=useCallback(()=>{
    for(const url of blobUrlsRef.current){try{URL.revokeObjectURL(url)}catch{}}
    blobUrlsRef.current=[];
  },[]);

  useEffect(()=>()=>cleanupBlobs(),[cleanupBlobs]);

  useEffect(()=>{
    if(typeof window==="undefined")return;
    try{
      const stateKey=`pwmax:ncert-chapter:${bookId}:${chapterId}`;
      const raw=
        localStorage.getItem(stateKey) ||
        sessionStorage.getItem(stateKey);
      if(!raw)return;
      const stored=JSON.parse(raw) as StoredChapter;
      setChapterName(current=>firstText(searchParams.get("chapterName"),stored?.title,current,"Chapter"));
      setBookName(current=>firstText(searchParams.get("bookName"),current,"Digital Book"));
      setZipKey(current=>firstText(searchParams.get("zipKey"),stored?.zipKey,current));
      setZipUrl(current=>firstText(searchParams.get("url"),stored?.readUrl,stored?.downloadUrl,current));
      setEntryFilePath(current=>firstText(searchParams.get("entryFilePath"),stored?.entryFilePath,stored?.raw?.entryFilePath,stored?.raw?.entry_file_path,current));
    }catch{}
  },[bookId,chapterId,searchParams]);

  const proxyUrl=useMemo(()=>{
    if(zipKey)return `/api/ncert-book-zip?key=${encodeURIComponent(zipKey)}`;
    if(zipUrl)return `/api/ncert-book-zip?url=${encodeURIComponent(zipUrl)}`;
    return "";
  },[zipKey,zipUrl]);

  const loadReader=useCallback(async(force=false)=>{
    if(!proxyUrl){
      setLoading(false);
      setError("Chapter ZIP URL missing.");
      return;
    }

    cleanupBlobs();
    setLoading(true);
    setError("");
    setStatus("Opening chapter…");

    try{
      // Lifetime rendered HTML cache: fastest repeat open, zero API request.
      if(!force){
        const cachedHtml=readLifetimeHtmlCache(
          bookId,
          chapterId,
          entryFilePath
        );

        if(cachedHtml){
          setHtml(cachedHtml);
          setStatus("");
          setLoading(false);
          return;
        }
      }

      let buffer:ArrayBuffer|null=null;

      // Lifetime ZIP cache: if HTML was evicted but ZIP remains, rebuild locally.
      if(!force){
        buffer=await readLifetimeZipCache(proxyUrl);
      }

      if(!buffer){
        setStatus("Downloading chapter…");

        const response=await fetch(proxyUrl,{
          credentials:"include",
          cache:"no-store"
        });

        if(!response.ok){
          let message=`Chapter download failed (${response.status})`;
          try{
            const payload=await response.json();
            message=firstText(
              payload?.message,
              payload?.error,
              message
            );
          }catch{}
          throw new Error(message);
        }

        await writeLifetimeZipCache(
          proxyUrl,
          response.clone()
        );

        buffer=await response.arrayBuffer();
      }

      setStatus("Preparing pages…");

      const entries=parseZipEntries(buffer);
      const htmlText=await buildChapterDocument(
        buffer,
        entries,
        entryFilePath,
        (url)=>blobUrlsRef.current.push(url)
      );

      writeLifetimeHtmlCache(
        bookId,
        chapterId,
        entryFilePath,
        htmlText
      );

      setHtml(htmlText);
      setStatus("");
    }catch(reason:any){
      setError(
        firstText(
          reason?.message,
          "Could not open this chapter."
        )
      );
      setStatus("");
    }finally{
      setLoading(false);
    }
  },[
    bookId,
    chapterId,
    cleanupBlobs,
    entryFilePath,
    proxyUrl
  ]);

  useEffect(()=>{
    if(proxyUrl)void loadReader(false)
  },[loadReader,proxyUrl]);

  function openPdf(){
    const frame=document.querySelector<HTMLIFrameElement>(".book-frame");
    const frameWindow=frame?.contentWindow;

    if(!frameWindow){
      setError("Chapter is not ready for PDF yet.");
      return;
    }

    // Uses the already extracted/rendered chapter.
    // Browser print dialog lets the user Save as PDF; no ZIP is downloaded.
    frameWindow.focus();
    frameWindow.print();
  }

  return <Shell onBack={()=>router.back()}>
    <section className="reader-page" data-pw-version="ncert-chapter-reader-v2-lifetime-cache-pdf">
      <div className="reader-toolbar">
        <div className="reader-title">
          <span>{bookName}</span>
          <h1>{chapterName}</h1>
        </div>
        <div className="reader-actions">
          <button type="button" onClick={()=>void loadReader(true)} disabled={loading} title="Reload chapter from source"><Icon name="reload"/><span>Reload</span></button>
          {html?<button type="button" onClick={openPdf} title="Save chapter as PDF"><Icon name="download"/><span>PDF</span></button>:null}
        </div>
      </div>

      <div className="reader-shell">
        {loading?<div className="reader-state"><div className="spinner"/><strong>{status||"Opening chapter…"}</strong><span>Book files are being prepared for reading.</span></div>:error?<div className="reader-state error"><strong>Could not open chapter.</strong><span>{error}</span><button type="button" onClick={()=>void loadReader(true)}>Try Again</button></div>:html?<iframe className="book-frame" title={chapterName} srcDoc={html} sandbox="allow-same-origin"/>:<div className="reader-state"><strong>Chapter is empty.</strong></div>}
      </div>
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
      .online{min-height:27px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;border:1px solid #bbf7d0;border-radius:999px;background:#f0fdf4;color:#166534;font-size:10px}.online i{width:6px;height:6px;border-radius:50%;background:#22c55e}.online.off{border-color:#fecaca;background:#fff1f2;color:#b91c1c}.online.off i{background:#ef4444}.avatar{width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--soft);font-size:13px}.user-name{font-size:13px}.content{min-height:calc(100vh - 58px);padding:14px;background:var(--bg)}
      .reader-page{height:calc(100vh - 86px);min-height:560px;max-width:1240px;margin:0 auto;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--border);border-radius:12px;background:var(--panel);box-shadow:0 6px 22px rgba(15,23,42,.05)}.reader-toolbar{min-height:76px;padding:12px 16px 12px 20px;display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid var(--border);background:var(--panel)}.reader-title{min-width:0}.reader-title span{display:block;margin-bottom:2px;overflow:hidden;color:var(--muted);font-size:11px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}.reader-title h1{margin:0;overflow:hidden;font-size:18px;line-height:25px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}.reader-actions{display:flex;gap:8px;flex:0 0 auto}.reader-actions button,.reader-actions a{height:40px;padding:0 12px;display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid var(--border);border-radius:8px;background:var(--panel);cursor:pointer;font-size:12px;font-weight:700}.reader-actions button:hover,.reader-actions a:hover{background:var(--soft)}.reader-actions button:disabled{opacity:.55;cursor:default}.reader-actions a{border-color:color-mix(in srgb,var(--brand) 40%,var(--border));color:var(--brand);background:color-mix(in srgb,var(--brand) 6%,var(--panel))}
      .reader-shell{min-height:0;flex:1;position:relative;background:#fff}.book-frame{width:100%;height:100%;display:block;border:0;background:#fff}.reader-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:28px;background:var(--panel);color:var(--muted);text-align:center}.reader-state strong{color:var(--text);font-size:15px}.reader-state span{max-width:520px;font-size:12px}.reader-state button{margin-top:7px;min-height:38px;padding:0 17px;border:0;border-radius:8px;background:#111827;color:#fff;cursor:pointer}.spinner{width:30px;height:30px;margin-bottom:5px;border:3px solid var(--border);border-top-color:var(--brand);border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.backdrop{display:none;position:fixed;inset:0;z-index:85;border:0;background:rgba(15,23,42,.45)}
      @media(max-width:900px){.side{transform:translateX(-105%);transition:transform .2s;z-index:95}.side.open{transform:translateX(0)}.backdrop.show{display:block}.main{width:100%;margin-left:0}.hamb{display:block}.top{position:fixed;left:0;right:0;top:0;z-index:90;padding:0 10px}.content{padding:68px 0 0}.reader-page{height:calc(100vh - 68px);min-height:0;max-width:none;margin:0;border-left:0;border-right:0;border-bottom:0;border-radius:0}.reader-toolbar{min-height:68px;padding:9px 10px 9px 14px}.reader-title h1{font-size:15px;line-height:21px}.reader-title span{font-size:10px}.reader-actions button,.reader-actions a{width:38px;height:38px;padding:0}.reader-actions span{display:none}}
      @media(max-width:600px){.user-name{display:none}.online-text{display:none}.online{width:28px;min-width:28px;height:28px;min-height:28px;justify-content:center;padding:0}.avatar{width:32px;height:32px}.theme{width:32px;height:32px;font-size:24px}.right{gap:8px}.reader-toolbar{gap:8px}.reader-actions{gap:5px}.reader-actions button,.reader-actions a{width:36px;height:36px}.reader-title h1{max-width:58vw}}
    `}</style>
  </Shell>;
}
