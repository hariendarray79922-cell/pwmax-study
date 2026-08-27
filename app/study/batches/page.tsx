"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type AnyRecord = Record<string, unknown>;

type Batch = AnyRecord & {
  id?: string;
  _id?: string;
  batchId?: string;
  batch_id?: string;
  scheduleBatchId?: string;
  externalId?: string;
  name?: string;
  title?: string;
  batchName?: string;
  batch_name?: string;
  description?: string;
  subtitle?: string;
  exam?: string;
  category?: string;
  language?: string;
  lang?: string;
  image?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
  thumbnail?: unknown;
  thumbnailUrl?: unknown;
  banner?: unknown;
  bannerUrl?: unknown;
  isNew?: boolean | number | string;
  is_new?: boolean | number | string;
  tag?: string;
  status?: string;
  createdAt?: string;
  created_at?: string;
  start_date?: string;
  end_date?: string;
  startDate?: string;
  endDate?: string;
  startsAt?: string;
  endsAt?: string;
  price?: number | string;
  salePrice?: number | string;
  originalPrice?: number | string;
  mrp?: number | string;
  isFree?: boolean | number | string;
  free?: boolean | number | string;
};

type BatchResponse = {
  success?: boolean;
  items?: Batch[];
  data?: Batch[];
  message?: string;
  error?: string;
  page?: number;
  total?: number;
  nextPage?: number | null;
  pagination?: { page?: number; total?: number; limit?: number };
};

type BannerItem = {
  key?: string;
  url?: string;
  imageUrl?: string;
  href?: string;
  link?: string;
};

type BannerResponse = {
  success?: boolean;
  items?: BannerItem[];
  data?: BannerItem[];
  logoUrl?: string;
  logo?: { url?: string };
};


type IconProps = { size?: number; className?: string };

const PAGE_SIZE = 20;
const SELECTED_BATCH_SUMMARY_KEY = "pwmax:selected-batch-summary";
const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";

function applyTheme(theme: string) {
  if (typeof window === "undefined") return;

  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;

  document.documentElement.setAttribute("data-pw-theme", resolved);
  document.documentElement.setAttribute("data-theme", resolved);
}

function getThemeIcon(theme: string) {
  if (theme === "light") return "☼";
  if (theme === "dark") return "☾";
  return "▤";
}


const BATCH_CACHE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const BATCH_CACHE_REVALIDATE_MS = 24 * 60 * 60 * 1000;
const BATCH_CLIENT_CACHE_PREFIX = "pwmax:batches-cache:v3-90d:";
const BANNER_CLIENT_CACHE_KEY = "pwmax:banners-cache:v2-90d";
const batchMemoryCache = new Map<string, BatchCacheEntry>();
const batchImageWarmCache = new Set<string>();

type BatchCacheEntry = {
  at: number;
  items: Batch[];
  page: number;
  total: number;
  nextPage: number | null;
};

type BannerCacheEntry = {
  at: number;
  items: BannerItem[];
};

function cacheAgeMs(at: number) {
  return Math.max(0, Date.now() - Number(at || 0));
}

function cacheNeedsRevalidation(at: number) {
  return cacheAgeMs(at) >= BATCH_CACHE_REVALIDATE_MS;
}

function cacheWithinRetention(at: number) {
  return Number(at) > 0 && cacheAgeMs(at) < BATCH_CACHE_RETENTION_MS;
}

function batchCacheKey(page: number, query: string) {
  return `${page}|${normalizeSearchText(query)}`;
}

function readBatchClientCache(page: number, query: string): BatchCacheEntry | null {
  const key = batchCacheKey(page, query);
  const memory = batchMemoryCache.get(key);
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;

  if (memory) {
    if (cacheWithinRetention(memory.at)) {
      return memory;
    }
    batchMemoryCache.delete(key);
  }

  if (typeof window === "undefined") return null;

  // Persist every normal (non-search) batch page for up to 90 days.
  // Offline search can still use saved page 1 as a fallback.
  const normalizedQuery = normalizeSearchText(query);
  const storageKey = !normalizedQuery
    ? `${BATCH_CLIENT_CACHE_PREFIX}${batchCacheKey(page, "")}`
    : offline
      ? `${BATCH_CLIENT_CACHE_PREFIX}${batchCacheKey(1, "")}`
      : "";

  if (!storageKey) return null;

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as BatchCacheEntry;
    if (!parsed || !Array.isArray(parsed.items)) return null;

    if (!cacheWithinRetention(parsed.at)) {
      window.localStorage.removeItem(storageKey);
      return null;
    }

    if (offline && normalizedQuery) {
      const items = rankBatchesForSearch(
        parsed.items.filter((item) => batchSearchScore(item, normalizedQuery) > 0),
        normalizedQuery
      );
      return {
        ...parsed,
        items,
        page: 1,
        total: items.length,
        nextPage: null,
      };
    }

    batchMemoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeBatchClientCache(page: number, query: string, entry: BatchCacheEntry) {
  const key = batchCacheKey(page, query);
  batchMemoryCache.set(key, entry);

  // Search results stay memory-only to avoid filling localStorage with many queries.
  // Normal batch pages persist for 90 days.
  if (typeof window === "undefined" || normalizeSearchText(query)) {
    return;
  }

  try {
    window.localStorage.setItem(
      `${BATCH_CLIENT_CACHE_PREFIX}${batchCacheKey(page, "")}`,
      JSON.stringify(entry)
    );
  } catch {}
}


function readBannerClientCache(): BannerCacheEntry | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(BANNER_CLIENT_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);

    // Legacy array cache: display once as stale fallback, then refresh.
    if (Array.isArray(parsed)) {
      return { at: 0, items: parsed };
    }

    if (!parsed || !Array.isArray(parsed.items)) return null;

    if (!cacheWithinRetention(Number(parsed.at || 0))) {
      window.localStorage.removeItem(BANNER_CLIENT_CACHE_KEY);
      return null;
    }

    return {
      at: Number(parsed.at || 0),
      items: parsed.items,
    };
  } catch {
    return null;
  }
}

function writeBannerClientCache(items: BannerItem[]) {
  if (typeof window === "undefined") return;

  try {
    const entry: BannerCacheEntry = {
      at: Date.now(),
      items,
    };
    window.localStorage.setItem(BANNER_CLIENT_CACHE_KEY, JSON.stringify(entry));
  } catch {}
}

function preloadBatchImages(items: Batch[]) {
  if (typeof window === "undefined") return;

  const urls = Array.from(
    new Set(items.map(batchImageOf).filter(Boolean))
  ).slice(0, 12);

  for (const url of urls) {
    if (batchImageWarmCache.has(url)) continue;
    batchImageWarmCache.add(url);

    const image = new Image();
    image.decoding = "async";
    image.loading = "eager";
    try {
      (image as any).fetchPriority = "high";
    } catch {}
    image.src = url;

    if (typeof image.decode === "function") {
      void image.decode().catch(() => undefined);
    }
  }
}


const PAGE_CSS = String.raw`
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { background: #ffffff; color: #111827; }
  button, input { font: inherit; }
  button { cursor: pointer; }
  a { color: inherit; text-decoration: none; }
  img { display: block; max-width: 100%; }

  .pwb-root {
    min-height: 100vh;
    background: #ffffff;
    color: #111827;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .pwb-shell { min-height: 100vh; display: flex; }

  .pwb-overlay {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 70;
    border: 0;
    background: rgba(15, 23, 42, .42);
  }

  .pwb-sidebar {
    width: 256px;
    min-width: 256px;
    height: 100vh;
    position: sticky;
    top: 0;
    z-index: 80;
    display: flex;
    flex-direction: column;
    background: #ffffff;
    border-right: 1px solid #e2e8f0;
  }
  .pwb-brand {
    height: 74px;
    min-height: 74px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 24px;
    border-bottom: 1px solid #e2e8f0;
  }
  .pwb-logo-wrap {
    width: 40px;
    height: 40px;
    min-width: 40px;
    overflow: hidden;
    border-radius: 999px;
    background: #fff1f2;
    display: grid;
    place-items: center;
  }
  .pwb-logo { width: 40px !important; height: 40px !important; object-fit: cover; }
  .pwb-logo-placeholder { width: 100%; height: 100%; display: grid; place-items: center; color: #e11d48; font-size: 13px; font-weight: 900; }
  .pwb-brand-name { font-size: 16px; font-weight: 800; letter-spacing: .02em; color: #0f172a; }
  .pwb-brand-cap { margin-left: auto; color: #111827; display: grid; place-items: center; }

  .pwb-nav { padding: 16px 7px; overflow-y: auto; }
  .pwb-nav-item {
    min-height: 46px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 13px 16px;
    margin-bottom: 4px;
    border-radius: 6px;
    color: #1f2937;
    font-size: 14px;
    font-weight: 500;
    transition: background .16s ease, color .16s ease;
  }
  .pwb-nav-item:hover { background: #f1f5f9; }
  .pwb-nav-item.active { background: #252a30; color: #ffffff; }
  .pwb-nav-icon { display: grid; place-items: center; flex: 0 0 auto; }

  .pwb-main-column { min-width: 0; flex: 1; }
  .pwb-header {
    height: 58px;
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    background: rgba(255,255,255,.96);
    border-bottom: 1px solid #e2e8f0;
    box-shadow: 0 1px 3px rgba(15,23,42,.06);
    backdrop-filter: blur(10px);
  }
  .pwb-header-left, .pwb-header-right { display: flex; align-items: center; }
  .pwb-header-left { gap: 4px; }
  .pwb-header-right { gap: 12px; position: relative; }
  .pwb-icon-button {
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #111827;
    display: grid;
    place-items: center;
  }
  .pwb-icon-button:hover { background: #f1f5f9; }
  .pwb-menu-button { display: none; }
  .pwb-back {
    height: 36px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    padding: 0 8px;
    color: #1f2937;
    font-size: 13px;
    font-weight: 500;
  }
  .pwb-back:hover { background: #f1f5f9; }
  .pwb-greeting { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; }
  .pwb-avatar {
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 999px;
    background: #f1f5f9;
    color: #334155;
    font-size: 11px;
    font-weight: 700;
    display: grid;
    place-items: center;
  }
  .pwb-profile-popover {
    position: absolute;
    top: 44px;
    right: 0;
    width: 238px;
    padding: 13px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    background: #ffffff;
    box-shadow: 0 16px 38px rgba(15,23,42,.18);
  }
  .pwb-profile-name { font-size: 14px; font-weight: 750; color: #0f172a; }
  .pwb-profile-mobile { margin-top: 5px; font-size: 12px; color: #64748b; }

  .pwb-content { width: 100%; max-width: 1128px; margin: 0 auto; padding: 20px 16px 30px; }
  .pwb-panel {
    width: 100%;
    padding: 19px 20px 25px;
    background: #ffffff;
    border: 1px solid #dbe3ee;
    border-radius: 7px;
  }
  .pwb-panel-title-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .pwb-title { margin: 0; color: #111827; font-size: 20px; line-height: 1.3; font-weight: 750; }
  .pwb-count { font-size: 12px; font-weight: 600; color: #64748b; }

  .pwb-search {
    height: 46px;
    margin-top: 13px;
    display: flex;
    align-items: center;
    padding: 0 9px 0 11px;
    border-radius: 6px;
    background: #eceeef;
    box-shadow: 0 3px 10px rgba(15,23,42,.12);
  }
  .pwb-search-icon { flex: 0 0 auto; color: #111827; display: grid; place-items: center; }
  .pwb-search-input {
    min-width: 0;
    flex: 1;
    height: 100%;
    padding: 0 12px;
    border: 0;
    outline: 0;
    background: transparent;
    color: #111827;
    font-size: 12px;
  }
  .pwb-search-input::placeholder { color: #94a3b8; }
  .pwb-search-input::-webkit-search-cancel-button { display: none; -webkit-appearance: none; }
  .pwb-clear {
    margin-right: 9px;
    border: 0;
    background: transparent;
    color: #64748b;
    font-size: 11px;
    font-weight: 700;
  }
  .pwb-search-button {
    height: 29px;
    min-width: 62px;
    padding: 0 14px;
    border: 0;
    border-radius: 6px;
    background: #39d783;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
  }
  .pwb-search-button:hover { background: #26c976; }
  .pwb-search-button:disabled { cursor: not-allowed; opacity: .6; }

  .pwb-banner {
    width: 100%;
    height: 198px;
    margin-top: 16px;
    position: relative;
    overflow: hidden;
    border-radius: 8px;
    background: #e2e8f0;
  }
  .pwb-banner-image { width: 100% !important; height: 100% !important; object-fit: cover; }
  .pwb-banner-empty { width: 100%; height: 100%; display: grid; place-items: center; color: #64748b; font-size: 13px; font-weight: 650; }
  .pwb-dots {
    position: absolute;
    left: 50%;
    bottom: 9px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 7px;
    border-radius: 999px;
    background: rgba(15,23,42,.5);
  }
  .pwb-dot { width: 7px; height: 7px; padding: 0; border: 0; border-radius: 999px; background: rgba(255,255,255,.6); }
  .pwb-dot.active { width: 17px; background: #ffffff; }

  .pwb-error {
    margin-top: 16px;
    padding: 13px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border: 1px solid #fecdd3;
    border-radius: 9px;
    background: #fff1f2;
  }
  .pwb-error-title { color: #9f1239; font-size: 14px; font-weight: 750; }
  .pwb-error-text { margin-top: 3px; color: #be123c; font-size: 12px; }
  .pwb-retry { border: 0; border-radius: 6px; background: #e11d48; color: #ffffff; padding: 8px 12px; font-size: 12px; font-weight: 700; }

  .pwb-grid { margin-top: 19px; display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 13px; }
  .pwb-card {
    min-width: 0;
    padding: 12px;
    border: 1px solid #dbe3ee;
    border-radius: 10px;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(15,23,42,.02);
    transition: transform .17s ease, box-shadow .17s ease, border-color .17s ease;
  }
  .pwb-card:hover { transform: translateY(-2px); border-color: #cbd5e1; box-shadow: 0 8px 22px rgba(15,23,42,.10); }
  .pwb-card-button { width: 100%; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; }
  .pwb-card-heading { min-height: 42px; display: flex; align-items: flex-start; justify-content: space-between; gap: 9px; }
  .pwb-card-title {
    min-width: 0; margin: 0; color: #111827; font-size: 15px; line-height: 20px; font-weight: 800;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  }
  .pwb-new { flex: 0 0 auto; padding: 1px 7px; border-radius: 3px; background: #ffd500; color: #111827; font-size: 10px; line-height: 17px; font-weight: 800; }
  .pwb-card-image-wrap { width: 100%; aspect-ratio: 16 / 8.15; margin-top: 7px; position: relative; overflow: hidden; border-radius: 6px; background: #f1f5f9; }
  .pwb-card-image { width: 100% !important; height: 100% !important; object-fit: cover; transition: transform .25s ease; }
  .pwb-card:hover .pwb-card-image { transform: scale(1.018); }
  .pwb-image-fallback { width: 100%; height: 100%; display: grid; place-items: center; background: linear-gradient(135deg,#ede9fe,#fdf2f8,#e0f2fe); }
  .pwb-image-initials { width: 64px; height: 64px; display: grid; place-items: center; border-radius: 16px; background: rgba(255,255,255,.84); color: #6d28d9; font-size: 20px; font-weight: 800; box-shadow: 0 4px 12px rgba(15,23,42,.08); }
  .pwb-language {
    position: absolute; left: 7px; bottom: 6px; z-index: 2; max-width: calc(100% - 14px);
    padding: 3px 8px; border-radius: 5px; background: rgba(236,72,153,.88); color: #ffffff;
    font-size: 10px; line-height: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    box-shadow: 0 2px 5px rgba(15,23,42,.12);
  }
  .pwb-card-details { margin-top: 9px; display: grid; gap: 8px; }
  .pwb-detail-row { min-width: 0; display: flex; align-items: center; gap: 7px; color: #111827; font-size: 10.5px; line-height: 1.3; font-weight: 650; }
  .pwb-detail-icon { flex: 0 0 auto; color: #64748b; display: grid; place-items: center; }
  .pwb-detail-copy { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pwb-date-row { color: #64748b; font-weight: 500; }
  .pwb-date-row b { color: #111827; font-weight: 700; }
  .pwb-price-row { margin-top: 1px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .pwb-price-left { min-width: 0; display: flex; align-items: baseline; gap: 7px; }
  .pwb-price-free { color: #00a63e; font-size: 14px; line-height: 20px; font-weight: 900; }
  .pwb-price-paid { color: #111827; font-size: 14px; line-height: 20px; font-weight: 900; }
  .pwb-old-price { color: #94a3b8; font-size: 10px; text-decoration: line-through; }
  .pwb-free-pill { flex: 0 0 auto; padding: 3px 7px; border-radius: 4px; background: #ecfdf3; color: #20b75a; font-size: 9px; line-height: 15px; font-weight: 700; }
  .pwb-card-actions { margin-top: 9px; display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 7px; }
  .pwb-open-button, .pwb-enroll-button {
    width: 100%; height: 34px; display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    border-radius: 6px; font-size: 11px; font-weight: 800;
    transition: background .16s ease, border-color .16s ease, color .16s ease, opacity .16s ease;
  }
  .pwb-open-button { border: 1px solid #dbe3ee; background: #ffffff; color: #111827; }
  .pwb-open-button:hover { background: #f8fafc; border-color: #cbd5e1; }
  .pwb-enroll-button { padding: 0 10px; border: 1px solid #41db83; background: #41db83; color: #ffffff; }
  .pwb-enroll-button:hover { border-color: #2dcc71; background: #2dcc71; }
  .pwb-enroll-button.enrolled { border-color: #fecaca; background: #fff1f2; color: #be123c; }
  .pwb-enroll-button.enrolled:hover { background: #ffe4e6; }
  .pwb-enroll-button:disabled { cursor: not-allowed; opacity: .62; }

  .pwb-empty { min-height: 230px; margin-top: 18px; display: grid; place-items: center; padding: 20px; text-align: center; border: 1px dashed #cbd5e1; border-radius: 9px; background: #f8fafc; }
  .pwb-empty h2 { margin: 10px 0 0; font-size: 16px; }
  .pwb-empty p { margin: 6px 0 0; color: #64748b; font-size: 13px; }
  .pwb-load-more-wrap {
    padding-top: 22px;
    display: flex;
    justify-content: center;
  }
  .pwb-load-more {
    min-width: 138px;
    height: 38px;
    padding: 0 20px;
    border: 0;
    border-radius: 7px;
    background: #252a30;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 800;
    box-shadow: 0 3px 10px rgba(15,23,42,.14);
    transition: transform .15s ease, background .15s ease, opacity .15s ease;
  }
  .pwb-load-more:hover:not(:disabled) { background: #111827; transform: translateY(-1px); }
  .pwb-load-more:disabled { cursor: not-allowed; opacity: .65; }
  .pwb-end { padding-top: 22px; text-align: center; color: #94a3b8; font-size: 11px; font-weight: 650; }

  .pwb-skeleton { overflow: hidden; }
  .pwb-skeleton-line, .pwb-skeleton-image { position: relative; overflow: hidden; background: #e2e8f0; }
  .pwb-skeleton-line::after, .pwb-skeleton-image::after {
    content: "";
    position: absolute;
    inset: 0;
    transform: translateX(-100%);
    background: linear-gradient(90deg,transparent,rgba(255,255,255,.72),transparent);
    animation: pwb-shimmer 1.2s infinite;
  }
  .pwb-skeleton-line { width: 73%; height: 18px; border-radius: 5px; }
  .pwb-skeleton-image { width: 100%; aspect-ratio: 16/9; margin-top: 12px; border-radius: 6px; }
  .pwb-spin { animation: pwb-spin .8s linear infinite; }
  @keyframes pwb-shimmer { 100% { transform: translateX(100%); } }
  @keyframes pwb-spin { to { transform: rotate(360deg); } }

  @media (max-width: 1050px) {
    .pwb-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .pwb-content { padding-left: 22px; padding-right: 22px; }
  }

  @media (max-width: 900px) {
    .pwb-overlay.open { display: block; }
    .pwb-sidebar {
      position: fixed;
      left: 0;
      top: 0;
      transform: translateX(-105%);
      transition: transform .2s ease;
    }
    .pwb-sidebar.open { transform: translateX(0); }
    .pwb-menu-button { display: grid; }
    .pwb-header { padding: 0 12px; }
    .pwb-content { padding: 14px 12px 24px; }
    .pwb-greeting { display: none; }
  }

  @media (max-width: 650px) {
    .pwb-panel { padding: 16px 12px 20px; }
    .pwb-grid { grid-template-columns: 1fr; }
    .pwb-banner {
      width: 100%;
      height: auto;
      aspect-ratio: 5.2 / 1;
      margin-top: 20px;
      border-radius: 7px;
      background: #eef2f6;
    }
    .pwb-banner-image {
      width: 100% !important;
      height: 100% !important;
      object-fit: cover !important;
      object-position: center !important;
    }
    .pwb-dots {
      bottom: 5px;
      padding: 3px 6px;
    }
    .pwb-search { height: 44px; }
    .pwb-error { align-items: flex-start; flex-direction: column; }
  }

  /* ========================================================
     PW MAX Batches — THOR / Study-page fast visual pass
     ======================================================== */

  .pwb-root {
    background: #f7f9fc;
  }

  .pwb-sidebar {
    width: 230px;
    min-width: 230px;
    border-right-color: #e5eaf1;
  }

  .pwb-brand {
    height: 58px;
    min-height: 58px;
    padding: 0 16px;
  }

  .pwb-logo-wrap,
  .pwb-logo {
    width: 34px !important;
    height: 34px !important;
    min-width: 34px;
  }

  .pwb-brand-name {
    font-size: 15px;
    font-weight: 750;
  }

  .pwb-nav {
    padding: 12px 7px;
  }

  .pwb-nav-item {
    min-height: 40px;
    padding: 0 13px;
    margin-bottom: 4px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
  }

  .pwb-nav-item.active {
    background: #28303b;
  }

  .pwb-header {
    height: 58px;
    padding: 0 16px;
  }

  .pwb-icon-button {
    width: 34px;
    height: 34px;
  }

  .pwb-theme-button {
    color: #0f172a;
    stroke-width: 2.2;
  }

  .pwb-network {
    height: 27px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 700;
  }

  .pwb-network.online {
    color: #15803d;
    background: #f0fdf4;
    border-color: #bbf7d0;
  }

  .pwb-network.offline {
    color: #b91c1c;
    background: #fff1f2;
    border-color: #fecaca;
  }

  .pwb-network-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: currentColor;
  }

  .pwb-greeting {
    font-size: 12px;
    font-weight: 600;
  }

  .pwb-avatar {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    pointer-events: none;
    font-weight: 700;
  }

  .pwb-content {
    max-width: 1180px;
    padding: 20px 16px 32px;
  }

  .pwb-panel {
    padding: 20px;
    border-color: #dfe5ed;
    border-radius: 10px;
    box-shadow: 0 2px 9px rgba(15,23,42,.045);
  }

  .pwb-title {
    font-size: 19px;
    font-weight: 700;
  }

  .pwb-search {
    height: 44px;
    margin-top: 12px;
    border: 1px solid #e1e6ed;
    background: #f5f7fa;
    box-shadow: none;
  }

  .pwb-search:focus-within {
    border-color: #c5d3e6;
    background: #fff;
    box-shadow: 0 0 0 3px rgba(37,99,235,.06);
  }

  .pwb-search-input {
    font-size: 12.5px;
    font-weight: 500;
  }

  .pwb-search-button {
    height: 31px;
    min-width: 68px;
    background: #28303b;
    font-weight: 600;
  }

  .pwb-search-button:hover {
    background: #111827;
  }

  /* Banner #1 is removed in data; remaining banners retain the same slider. */
  .pwb-banner {
    height: 174px;
    margin-top: 14px;
    border-radius: 9px;
    background: #eef2f6;
  }

  .pwb-grid {
    margin-top: 16px;
    grid-template-columns: repeat(3,minmax(0,1fr));
    gap: 12px;
  }

  .pwb-card {
    padding: 10px;
    border-color: #dfe5ed;
    border-radius: 9px;
    box-shadow: 0 1px 4px rgba(15,23,42,.035);
    content-visibility: auto;
    contain-intrinsic-size: 330px 315px;
  }

  .pwb-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 7px 18px rgba(15,23,42,.075);
  }

  .pwb-card-heading {
    min-height: 39px;
  }

  .pwb-card-title {
    font-size: 14px;
    line-height: 18px;
    font-weight: 650;
  }

  .pwb-card-image-wrap {
    margin-top: 6px;
    border-radius: 7px;
    background: #eef2f6;
  }

  .pwb-card-image {
    object-fit: cover;
    backface-visibility: hidden;
    transform: translateZ(0);
  }

  .pwb-card-details {
    margin-top: 8px;
    gap: 7px;
  }

  .pwb-detail-row {
    font-size: 10.5px;
    font-weight: 500;
  }

  .pwb-price-free,
  .pwb-price-paid {
    font-size: 13px;
    font-weight: 750;
  }

  .pwb-card-actions {
    margin-top: 8px;
  }

  .pwb-open-button,
  .pwb-enroll-button {
    height: 33px;
    font-size: 10.5px;
    font-weight: 650;
  }

  .pwb-load-more {
    background: #28303b;
    font-weight: 650;
  }

  @media (max-width: 1050px) {
    .pwb-grid {
      grid-template-columns: repeat(2,minmax(0,1fr));
    }
  }

  @media (max-width: 900px) {
    .pwb-sidebar {
      width: min(270px,84vw);
      min-width: min(270px,84vw);
    }

    .pwb-content {
      padding: 14px 10px 24px;
    }

    .pwb-panel {
      padding: 14px 11px 18px;
    }

    .pwb-network {
      padding: 0 7px;
    }
  }

  @media (max-width: 650px) {
    .pwb-grid {
      grid-template-columns: 1fr;
      gap: 10px;
    }

    .pwb-banner {
      height: auto;
      aspect-ratio: 5.2 / 1;
    }

    .pwb-panel {
      border-radius: 9px;
    }

    .pwb-card {
      border-radius: 8px;
    }
  }

  @media (max-width: 480px) {
    .pwb-network {
      width: 25px;
      padding: 0;
      justify-content: center;
      font-size: 0;
    }

    .pwb-greeting {
      display: none;
    }
  }


  @media (max-width: 900px) {
    .pwb-menu-button {
      display: grid !important;
      color: #111827;
      background: transparent;
    }
    .pwb-menu-button svg {
      display: block !important;
      width: 20px !important;
      height: 20px !important;
      stroke: currentColor !important;
      opacity: 1 !important;
    }
    html[data-pw-theme="dark"] .pwb-menu-button {
      color: #f8fafc !important;
      background: transparent !important;
    }
  }

  /* ========================================================
     PW MAX Batches v2 — shared Light / Dark / System theme
     ======================================================== */

  .pwb-theme-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .pwb-theme-button {
    width: 36px;
    height: 36px;
    color: #0f172a;
    font-size: 25px;
    font-weight: 800;
  }

  .pwb-theme-symbol {
    display: block;
    line-height: 1;
    transform: translateY(-1px);
  }

  .pwb-theme-menu {
    position: absolute;
    top: 43px;
    right: 0;
    z-index: 180;
    width: 164px;
    padding: 6px;
    border: 1px solid #dfe5ed;
    border-radius: 10px;
    background: #fff;
    box-shadow: 0 16px 34px rgba(15,23,42,.16);
  }

  .pwb-theme-menu button {
    width: 100%;
    height: 38px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    gap: 9px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: #0f172a;
    font-size: 12px;
    font-weight: 600;
    text-align: left;
  }

  .pwb-theme-menu button:hover {
    background: #f1f5f9;
  }

  .pwb-theme-menu button.active {
    background: #e9eef5;
    color: #111827;
  }

  .pwb-theme-menu button span {
    width: 20px;
    text-align: center;
    font-size: 18px;
    line-height: 1;
  }

  /* Full page dark theme */
  html[data-pw-theme="dark"] .pwb-root {
    background: #020617;
    color: #e5e7eb;
  }

  html[data-pw-theme="dark"] .pwb-sidebar,
  html[data-pw-theme="dark"] .pwb-brand,
  html[data-pw-theme="dark"] .pwb-header,
  html[data-pw-theme="dark"] .pwb-panel,
  html[data-pw-theme="dark"] .pwb-card,
  html[data-pw-theme="dark"] .pwb-open-button,
  html[data-pw-theme="dark"] .pwb-theme-menu {
    background: #0b1220;
    border-color: #263247;
    color: #e5e7eb;
  }

  html[data-pw-theme="dark"] .pwb-brand-name,
  html[data-pw-theme="dark"] .pwb-title,
  html[data-pw-theme="dark"] .pwb-card-title,
  html[data-pw-theme="dark"] .pwb-detail-row,
  html[data-pw-theme="dark"] .pwb-date-row b,
  html[data-pw-theme="dark"] .pwb-price-paid,
  html[data-pw-theme="dark"] .pwb-back,
  html[data-pw-theme="dark"] .pwb-menu-button,
  html[data-pw-theme="dark"] .pwb-theme-button,
  html[data-pw-theme="dark"] .pwb-theme-menu button {
    color: #f8fafc;
  }

  html[data-pw-theme="dark"] .pwb-menu-button {
    background: transparent;
  }

  html[data-pw-theme="dark"] .pwb-nav-item {
    color: #dbe3ee;
  }

  html[data-pw-theme="dark"] .pwb-nav-item:hover,
  html[data-pw-theme="dark"] .pwb-icon-button:hover,
  html[data-pw-theme="dark"] .pwb-theme-menu button:hover,
  html[data-pw-theme="dark"] .pwb-theme-menu button.active {
    background: #172033;
  }

  html[data-pw-theme="dark"] .pwb-nav-item.active {
    background: #e5e7eb;
    color: #111827;
  }

  html[data-pw-theme="dark"] .pwb-search {
    background: #111827;
    border-color: #293548;
  }

  html[data-pw-theme="dark"] .pwb-search:focus-within {
    background: #0f172a;
    border-color: #475569;
  }

  html[data-pw-theme="dark"] .pwb-search-input {
    color: #f8fafc;
  }

  html[data-pw-theme="dark"] .pwb-card-image-wrap,
  html[data-pw-theme="dark"] .pwb-banner,
  html[data-pw-theme="dark"] .pwb-skeleton-line,
  html[data-pw-theme="dark"] .pwb-skeleton-image {
    background: #172033;
  }

  html[data-pw-theme="dark"] .pwb-detail-icon,
  html[data-pw-theme="dark"] .pwb-date-row,
  html[data-pw-theme="dark"] .pwb-count,
  html[data-pw-theme="dark"] .pwb-old-price {
    color: #94a3b8;
  }

  html[data-pw-theme="dark"] .pwb-empty {
    background: #0f172a;
    border-color: #334155;
  }

  @media(max-width:560px) {
    .pwb-theme-menu {
      right: -56px;
      width: 154px;
    }

    .pwb-theme-button {
      width: 32px;
      height: 32px;
      font-size: 23px;
    }
  }


  /* ========================================================
     FINAL: Match Study sidebar geometry exactly
     ======================================================== */
  .pwb-sidebar {
    width: 256px !important;
    min-width: 256px !important;
    max-width: 256px !important;
  }

  .pwb-brand {
    height: 72px !important;
    min-height: 72px !important;
    padding: 16px !important;
    gap: 12px !important;
  }

  .pwb-logo-wrap,
  .pwb-logo {
    width: 40px !important;
    height: 40px !important;
    min-width: 40px !important;
  }

  .pwb-nav {
    padding: 8px !important;
    display: flex !important;
    flex-direction: column !important;
    gap: 8px !important;
  }

  .pwb-nav-item {
    min-height: 44px !important;
    padding: 0 16px !important;
    margin-bottom: 0 !important;
    gap: 12px !important;
    border-radius: 8px !important;
    font-size: 13px !important;
  }

  @media (max-width: 900px) {
    .pwb-sidebar {
      width: 256px !important;
      min-width: min(256px, 88vw) !important;
      max-width: 88vw !important;
    }
  }

`;

function SvgIcon({ children, size = 19, className }: IconProps & { children?: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", width: size, height: size }}
    >
      {children}
    </svg>
  );
}

const Icons = {
  book: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></SvgIcon>
  ),
  batches: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></SvgIcon>
  ),
  cap: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z"/><path d="M22 10v6"/><path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5"/></SvgIcon>
  ),
  send: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M22 2 15 22l-4-9-9-4Z"/><path d="M22 2 11 13"/></SvgIcon>
  ),
  heart: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/></SvgIcon>
  ),
  clipboard: (props: IconProps = {}) => (
    <SvgIcon {...props}><rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2M9 13l2 2 4-4"/></SvgIcon>
  ),
  contact: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M16 2v2M8 2v2"/><circle cx="12" cy="11" r="3"/><path d="M7 22v-2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2"/><rect x="3" y="4" width="18" height="18" rx="2"/></SvgIcon>
  ),
  search: (props: IconProps = {}) => (
    <SvgIcon {...props}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></SvgIcon>
  ),
  user: (props: IconProps = {}) => (
    <SvgIcon {...props}><circle cx="12" cy="7" r="3"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/></SvgIcon>
  ),
  calendar: (props: IconProps = {}) => (
    <SvgIcon {...props}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></SvgIcon>
  ),
  bookmark: (props: IconProps = {}) => (
    <SvgIcon {...props}><path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18l-6-4-6 4Z"/></SvgIcon>
  ),
  left: (props: IconProps = {}) => <SvgIcon {...props}><path d="m15 18-6-6 6-6"/></SvgIcon>,
  right: (props: IconProps = {}) => <SvgIcon {...props}><path d="m9 18 6-6-6-6"/></SvgIcon>,
  menu: (props: IconProps = {}) => <SvgIcon {...props}><path d="M4 6h16M4 12h16M4 18h16"/></SvgIcon>,
  close: (props: IconProps = {}) => <SvgIcon {...props}><path d="m6 6 12 12M18 6 6 18"/></SvgIcon>,
  moon: (props: IconProps = {}) => <SvgIcon {...props}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></SvgIcon>,
  loader: (props: IconProps = {}) => <SvgIcon {...props}><path d="M21 12a9 9 0 1 1-6.2-8.6"/></SvgIcon>,
};

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function objectImage(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const item = value as AnyRecord;
  return firstText(item.url, item.imageUrl, item.image_url, item.secureUrl, item.fileUrl, item.src);
}

function batchIdOf(batch: Batch): string {
  return firstText(batch.scheduleBatchId, batch.batchId, batch.batch_id, batch.externalId, batch.id, batch._id);
}

function batchNameOf(batch: Batch): string {
  return firstText(batch.name, batch.title, batch.batchName, batch.batch_name) || "Untitled Batch";
}

function batchImageOf(batch: Batch): string {
  for (const value of [batch.image_url, batch.imageUrl, batch.image, batch.thumbnailUrl, batch.thumbnail, batch.bannerUrl, batch.banner]) {
    const image = objectImage(value);
    if (image) return image;
  }
  return "";
}

function batchLanguageOf(batch: Batch): string {
  return firstText(batch.language, batch.lang) || "Hinglish";
}

function batchSubtitleOf(batch: Batch): string {
  return firstText(batch.subtitle, batch.exam, batch.category, batch.description);
}

function batchStartDateOf(batch: Batch): string {
  return firstText(batch.start_date, batch.startDate, batch.startsAt);
}

function batchEndDateOf(batch: Batch): string {
  return firstText(batch.end_date, batch.endDate, batch.endsAt);
}

function numberValue(...values: unknown[]): number {
  for (const value of values) {
    if (value === null || value === undefined || String(value).trim() === "") continue;
    const parsed = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]+/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function batchPriceOf(batch: Batch): number {
  return Math.max(0, numberValue(batch.salePrice, batch.price));
}

function batchOriginalPriceOf(batch: Batch): number {
  return Math.max(0, numberValue(batch.originalPrice, batch.mrp));
}

function batchIsFree(batch: Batch): boolean {
  if (truthy(batch.isFree) || truthy(batch.free)) return true;
  return batchPriceOf(batch) <= 0;
}

function formatBatchDate(value: string): string {
  if (!value) return "Not announced";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function initials(name: string): string {
  const parts = name.split(/\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 2);
  return parts.map((x) => x.charAt(0).toUpperCase()).join("") || "PW";
}

function truthy(value: unknown): boolean {
  if (value === true || value === 1) return true;
  return ["true", "1", "yes", "new", "active"].includes(String(value || "").trim().toLowerCase());
}

function isNewBatch(batch: Batch): boolean {
  if (truthy(batch.isNew) || truthy(batch.is_new)) return true;
  if (/\bnew\b/i.test(firstText(batch.tag, batch.status))) return true;
  const created = firstText(batch.createdAt, batch.created_at);
  if (!created) return false;
  const createdAt = new Date(created).getTime();
  return Number.isFinite(createdAt) && Date.now() - createdAt <= 45 * 24 * 60 * 60 * 1000;
}

function uniqueBatches(items: Batch[]): Batch[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = batchIdOf(item);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function normalizeSearchText(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function batchSearchText(batch: Batch): string {
  return normalizeSearchText([
    batchNameOf(batch),
    batchSubtitleOf(batch),
    batch.exam,
    batch.category,
    batch.description,
    batchLanguageOf(batch),
  ].filter(Boolean).join(" "));
}

function batchSearchScore(batch: Batch, query: string): number {
  const q = normalizeSearchText(query);
  if (!q) return 0;

  const name = normalizeSearchText(batchNameOf(batch));
  const haystack = batchSearchText(batch);
  const tokens = q.split(" ").filter(Boolean);
  let score = 0;

  if (name === q) score += 1200;
  if (name.startsWith(q)) score += 700;
  if (name.includes(q)) score += 450;
  if (haystack.includes(q)) score += 260;

  for (const token of tokens) {
    if (name === token) score += 180;
    else if (name.startsWith(token)) score += 130;
    else if (name.includes(token)) score += 95;

    if (haystack.includes(token)) score += 35;
    else score -= 120;
  }

  return score;
}

function rankBatchesForSearch(items: Batch[], query: string): Batch[] {
  const clean = uniqueBatches(items);
  const q = normalizeSearchText(query);
  if (!q) return clean;

  return clean
    .map((batch, index) => ({ batch, index, score: batchSearchScore(batch, q) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.batch);
}

function batchSummary(batch: Batch): Batch {
  const id = batchIdOf(batch);
  return {
    id,
    batchId: id,
    name: batchNameOf(batch),
    title: batchNameOf(batch),
    imageUrl: batchImageOf(batch),
    image_url: batchImageOf(batch),
    language: batchLanguageOf(batch),
    subtitle: batchSubtitleOf(batch),
  };
}

function parseStoredBatches(raw: string | null): Batch[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === "string") return { id: item, batchId: item } as Batch;
        return item && typeof item === "object" ? (item as Batch) : null;
      })
      .filter((item): item is Batch => Boolean(item && batchIdOf(item)));
  } catch {
    return [];
  }
}

function readLocalEnrollments(): Batch[] {
  if (typeof window === "undefined") return [];
  const primary = parseStoredBatches(window.localStorage.getItem(ENROLLED_BATCHES_KEY));
  if (primary.length) return uniqueBatches(primary);

  const legacy = parseStoredBatches(window.localStorage.getItem(LEGACY_ENROLLED_BATCHES_KEY));
  if (legacy.length) return uniqueBatches(legacy);

  try {
    const rawIds = window.localStorage.getItem(ENROLLED_BATCH_IDS_KEY);
    const ids = rawIds ? JSON.parse(rawIds) : [];
    if (Array.isArray(ids)) {
      return uniqueBatches(ids.map((id) => ({ id: String(id), batchId: String(id) })));
    }
  } catch {}

  return [];
}

function writeLocalEnrollments(items: Batch[]): Batch[] {
  if (typeof window === "undefined") return items;
  const clean = uniqueBatches(items.map(batchSummary));
  const ids = clean.map(batchIdOf).filter(Boolean);

  if (clean.length) {
    const payload = JSON.stringify(clean);
    window.localStorage.setItem(ENROLLED_BATCHES_KEY, payload);
    window.localStorage.setItem(LEGACY_ENROLLED_BATCHES_KEY, payload);
    window.localStorage.setItem(ENROLLED_BATCH_IDS_KEY, JSON.stringify(ids));
  } else {
    window.localStorage.removeItem(ENROLLED_BATCHES_KEY);
    window.localStorage.removeItem(LEGACY_ENROLLED_BATCHES_KEY);
    window.localStorage.removeItem(ENROLLED_BATCH_IDS_KEY);
  }

  return clean;
}

function clearSelectedBatchIfNeeded(batchId: string) {
  if (typeof window === "undefined") return;
  const selectedId = window.localStorage.getItem("selected_batch") || "";
  let summaryId = "";

  try {
    const raw = window.localStorage.getItem(SELECTED_BATCH_SUMMARY_KEY);
    const summary = raw ? (JSON.parse(raw) as Batch) : null;
    summaryId = summary ? batchIdOf(summary) : "";
  } catch {}

  if (selectedId === batchId || summaryId === batchId) {
    window.localStorage.removeItem("selected_batch");
    window.localStorage.removeItem(SELECTED_BATCH_SUMMARY_KEY);
    document.cookie = "selected_batch=; Path=/; Max-Age=0; SameSite=Lax; Secure";
  }
}

function Sidebar({ open, onClose, logoUrl }: { open: boolean; onClose: () => void; logoUrl: string }) {
  const items = [
    { href: "/study", label: "Study", icon: Icons.book },
    { href: "/study/batches", label: "Batches", icon: Icons.batches, active: true },
    { href: "/study/mybatches", label: "My Batches", icon: Icons.cap },
    { href: "https://t.me/pw_max", label: "Official Telegram", icon: Icons.send, external: true },
    { href: "/study/donate-batch", label: "Donate Batch", icon: Icons.heart },
    { href: "/study/tests", label: "Test Series", icon: Icons.clipboard },
    { href: "/contact", label: "Contact Us", icon: Icons.contact },
  ];

  return (
    <>
      <button aria-label="Close navigation" className={`pwb-overlay ${open ? "open" : ""}`} onClick={onClose} />
      <aside className={`pwb-sidebar ${open ? "open" : ""}`}>
        <div className="pwb-brand">
          <span className="pwb-logo-wrap">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="PW MAX"
                width={40}
                height={40}
                className="pwb-logo"
                style={{ width: 40, height: 40, objectFit: "cover" }}
                onError={(event: any) => {
                  const image = event.currentTarget as HTMLImageElement;
                  if (!image.dataset.fallback) {
                    image.dataset.fallback = "1";
                    image.src = "/logo.png";
                  } else {
                    image.style.display = "none";
                  }
                }}
              />
            ) : (
              <span className="pwb-logo-placeholder">P</span>
            )}
          </span>
          <span className="pwb-brand-name">PW MAX</span>
          <span className="pwb-brand-cap">{Icons.cap({ size: 18 })}</span>
        </div>
        <nav className="pwb-nav">
          {items.map((item) => {
            const IconComponent = item.icon;
            return (
              item.external ? (
                <a
                  key={item.label}
                  href={item.href}
                  className={`pwb-nav-item ${item.active ? "active" : ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                >
                  <span className="pwb-nav-icon"><IconComponent size={18} /></span>
                  <span>{item.label}</span>
                </a>
              ) : (
                <Link
                  key={item.label}
                  href={item.href}
                  prefetch={false}
                  className={`pwb-nav-item ${item.active ? "active" : ""}`}
                  onClick={onClose}
                >
                  <span className="pwb-nav-icon"><IconComponent size={18} /></span>
                  <span>{item.label}</span>
                </Link>
              )
            );
          })}
        </nav>
      </aside>
    </>
  );
}

function BannerSlider({ items }: { items: BannerItem[] }) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (items.length <= 1) return;
    const timer = window.setInterval(() => setActive((current) => (current + 1) % items.length), 3500);
    return () => window.clearInterval(timer);
  }, [items.length]);

  useEffect(() => {
    if (active >= items.length) setActive(0);
  }, [active, items.length]);

  if (!items.length) return null;

  const current = items[active];
  const image = firstText(current?.url, current?.imageUrl);
  const link = firstText(current?.href, current?.link);

  const visual = (
    <div className="pwb-banner">
      {image ? (
        <img src={image} alt="PW MAX banner" className="pwb-banner-image" loading="eager" decoding="async" fetchPriority="high" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <div className="pwb-banner-empty">Banner unavailable</div>
      )}
      {items.length > 1 && (
        <div className="pwb-dots">
          {items.map((item, index) => (
            <button
              key={item.key || item.url || index}
              type="button"
              aria-label={`Open banner ${index + 1}`}
              className={`pwb-dot ${index === active ? "active" : ""}`}
              onClick={(event: any) => {
                event.preventDefault();
                event.stopPropagation();
                setActive(index);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );

  return link ? <a href={link} target="_blank" rel="noopener noreferrer">{visual}</a> : visual;
}

function BatchSkeleton() {
  return (
    <div className="pwb-card pwb-skeleton">
      <div className="pwb-skeleton-line" />
      <div className="pwb-skeleton-image" />
    </div>
  );
}

function BatchCard({
  batch,
  enrolled,
  enrollmentBusy,
  onOpen,
  onToggleEnrollment,
  priority = false,
}: {
  batch: Batch;
  enrolled: boolean;
  enrollmentBusy: boolean;
  onOpen: () => void;
  onToggleEnrollment: () => void;
  priority?: boolean;
}) {
  const title = batchNameOf(batch);
  const image = batchImageOf(batch);
  const subtitle = batchSubtitleOf(batch) || "For Students";
  const language = batchLanguageOf(batch);
  const startDate = formatBatchDate(batchStartDateOf(batch));
  const endDate = formatBatchDate(batchEndDateOf(batch));
  const price = batchPriceOf(batch);
  const originalPrice = batchOriginalPriceOf(batch);
  const isFree = batchIsFree(batch);
  const showNew = isNewBatch(batch);
  const [imageError, setImageError] = useState(false);

  return (
    <article className="pwb-card">
      <button type="button" className="pwb-card-button" onClick={onOpen}>
        <div className="pwb-card-heading">
          <h2 className="pwb-card-title">{title}</h2>
          {showNew && <span className="pwb-new">New</span>}
        </div>

        <div className="pwb-card-image-wrap">
          {image && !imageError ? (
            <img
              src={image}
              alt={title}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={priority ? "high" : "auto"}
              className="pwb-card-image"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
              onError={() => setImageError(true)}
            />
          ) : (
            <div className="pwb-image-fallback"><div className="pwb-image-initials">{initials(title)}</div></div>
          )}
          <span className="pwb-language">{language}</span>
        </div>

        <div className="pwb-card-details">
          <div className="pwb-detail-row">
            <span className="pwb-detail-icon">{Icons.user({ size: 14 })}</span>
            <span className="pwb-detail-copy">{subtitle}</span>
          </div>
          <div className="pwb-detail-row pwb-date-row">
            <span className="pwb-detail-icon">{Icons.calendar({ size: 14 })}</span>
            <span className="pwb-detail-copy"><b>Starts on</b> {startDate} <span aria-hidden="true">|</span> <b>Ends on</b> {endDate}</span>
          </div>
          <div className="pwb-price-row">
            <div className="pwb-price-left">
              <span className={isFree ? "pwb-price-free" : "pwb-price-paid"}>
                {isFree ? "₹ FREE" : `₹ ${Math.round(price).toLocaleString("en-IN")}`}
              </span>
              {originalPrice > price && <span className="pwb-old-price">₹ {Math.round(originalPrice).toLocaleString("en-IN")}</span>}
            </div>
            {isFree && <span className="pwb-free-pill">100% Free For Students</span>}
          </div>
        </div>
      </button>

      <div className="pwb-card-actions">
        <button type="button" className="pwb-open-button" onClick={onOpen}>
          {Icons.cap({ size: 14 })} Study
        </button>
        <button
          type="button"
          className={`pwb-enroll-button ${enrolled ? "enrolled" : ""}`}
          disabled={enrollmentBusy}
          onClick={onToggleEnrollment}
        >
          {enrollmentBusy ? (
            <><span className="pwb-spin">{Icons.loader({ size: 14 })}</span> Saving…</>
          ) : enrolled ? (
            <>Unenroll {Icons.bookmark({ size: 13 })}</>
          ) : (
            <>Enroll Now {Icons.bookmark({ size: 13 })}</>
          )}
        </button>
      </div>
    </article>
  );
}

export default function BatchesPage() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const initialCache =
    typeof window !== "undefined" ? readBatchClientCache(1, "") : null;

  const [batches, setBatches] = useState<Batch[]>(() => initialCache?.items || []);
  const [banners, setBanners] = useState<BannerItem[]>(() =>
    typeof window !== "undefined" ? readBannerClientCache()?.items || [] : []
  );
  const logoUrl = LOGO_URL;
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(() => new Set());
  const [enrollmentBusyIds, setEnrollmentBusyIds] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(() => initialCache?.page || 1);
  const [nextPage, setNextPage] = useState<number | null>(() => initialCache?.nextPage ?? null);
  const [total, setTotal] = useState(() => initialCache?.total || 0);
  const [loading, setLoading] = useState(() => !(initialCache?.items?.length));
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [themeMenu, setThemeMenu] = useState(false);
  const [theme, setTheme] = useState("system");

  const batchControllerRef = useRef<AbortController | null>(null);
  const batchRequestIdRef = useRef(0);
  const liveSearchReadyRef = useRef(false);

  const loadBatches = useCallback(async ({
    targetPage,
    query,
    append,
  }: {
    targetPage: number;
    query: string;
    append: boolean;
  }) => {
    batchControllerRef.current?.abort();

    const normalizedQuery = query.trim().replace(/\s+/g, " ");
    const cached = readBatchClientCache(targetPage, normalizedQuery);
    const hasCached = Boolean(cached?.items?.length);

    if (cached) {
      if (append) {
        setBatches((current) =>
          rankBatchesForSearch(
            uniqueBatches([...current, ...cached.items]),
            normalizedQuery
          )
        );
      } else {
        setBatches(rankBatchesForSearch(cached.items, normalizedQuery));
      }

      setPage(cached.page);
      setTotal(cached.total);
      setNextPage(cached.nextPage);
      preloadBatchImages(cached.items);

      // 90-day retained cache + 24-hour revalidation:
      // if checked within the last 24h, do not hit /api/batches at all.
      if (!cacheNeedsRevalidation(cached.at)) {
        setLoading(false);
        setLoadingMore(false);
        setError("");
        return;
      }
    }

    const controller = new AbortController();
    batchControllerRef.current = controller;
    const requestId = ++batchRequestIdRef.current;

    if (append) {
      setLoadingMore(true);
    } else if (!hasCached) {
      setLoading(true);
    } else {
      setLoading(false);
    }

    setError("");

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!hasCached && !append) {
        setError("You are offline. Connect once to save this Batches page for offline use.");
      }
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(PAGE_SIZE),
      });

      if (normalizedQuery) params.set("q", normalizedQuery);

      const response = await fetch(`/api/batches?${params.toString()}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
        headers: { accept: "application/json" },
      });

      const payload = (await response.json().catch(() => ({}))) as BatchResponse;

      if (!response.ok || payload.success === false) {
        throw new Error(
          payload.message ||
            payload.error ||
            `Unable to load batches (${response.status})`
        );
      }

      if (requestId !== batchRequestIdRef.current) return;

      const incoming = Array.isArray(payload.items)
        ? payload.items
        : Array.isArray(payload.data)
          ? payload.data
          : [];

      const currentPage = Number(
        payload.page ?? payload.pagination?.page ?? targetPage
      );

      const reportedTotal = payload.total ?? payload.pagination?.total;
      const hasReportedTotal =
        reportedTotal !== undefined && reportedTotal !== null;

      const currentTotal = Number(
        hasReportedTotal ? reportedTotal : incoming.length
      );

      let resolvedNextPage: number | null = null;

      if (typeof payload.nextPage === "number") {
        resolvedNextPage = payload.nextPage;
      } else if (payload.nextPage === null) {
        resolvedNextPage = null;
      } else if (hasReportedTotal) {
        resolvedNextPage =
          currentPage * PAGE_SIZE < currentTotal ? currentPage + 1 : null;
      } else if (incoming.length >= PAGE_SIZE) {
        resolvedNextPage = currentPage + 1;
      }

      const fresh = rankBatchesForSearch(
        uniqueBatches(incoming),
        normalizedQuery
      );

      const cacheEntry: BatchCacheEntry = {
        at: Date.now(),
        items: fresh,
        page: currentPage,
        total: Number.isFinite(currentTotal) ? currentTotal : fresh.length,
        nextPage: resolvedNextPage,
      };

      writeBatchClientCache(targetPage, normalizedQuery, cacheEntry);
      preloadBatchImages(fresh);

      setBatches((current) =>
        rankBatchesForSearch(
          append ? uniqueBatches([...current, ...fresh]) : fresh,
          normalizedQuery
        )
      );

      setPage(currentPage);
      setTotal(cacheEntry.total);
      setNextPage(resolvedNextPage);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (requestId !== batchRequestIdRef.current) return;

      // Cached cards stay visible if refresh/network fails.
      if (!hasCached && !append) {
        setError(
          caught instanceof Error ? caught.message : "Unable to load batches."
        );
      }
    } finally {
      if (requestId === batchRequestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadBatches({ targetPage: 1, query: "", append: false });
    return () => batchControllerRef.current?.abort();
  }, [loadBatches]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const cachedBannerEntry = readBannerClientCache();

      if (cachedBannerEntry?.items?.length) {
        setBanners(cachedBannerEntry.items);

        // Same policy as batches: retain 90 days, check for changes once per 24h.
        if (!cacheNeedsRevalidation(cachedBannerEntry.at)) {
          return;
        }
      }

      try {
        const response = await fetch("/api/banners", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
          headers: { accept: "application/json" },
        });
        const payload = (await response.json().catch(() => ({}))) as BannerResponse;
        if (!response.ok || payload.success === false) return;
        const items = Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.data)
            ? payload.data
            : [];

        const visibleBanners = items.filter((item) =>
          Boolean(firstText(item.url, item.imageUrl))
        );

        // Banner #1 intentionally removed. Keep Banner #2+ unchanged.
        const nextBanners = visibleBanners.slice(1);
        setBanners(nextBanners);
        writeBannerClientCache(nextBanners);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        // Offline: keep the last successfully saved banner instead of clearing it.
        const cachedBanners = readBannerClientCache();
        if (cachedBanners?.items?.length) setBanners(cachedBanners.items);
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const refreshFromStorage = () => {
      const items = readLocalEnrollments();
      setEnrolledIds(new Set(items.map(batchIdOf).filter(Boolean)));
    };

    refreshFromStorage();
    window.addEventListener("storage", refreshFromStorage);
    return () => window.removeEventListener("storage", refreshFromStorage);
  }, []);

  useEffect(() => {
    if (!liveSearchReadyRef.current) {
      liveSearchReadyRef.current = true;
      return;
    }

    const query = queryInput.trim();
    if (query === appliedQuery) return;

    const timer = window.setTimeout(() => {
      setAppliedQuery(query);
      void loadBatches({ targetPage: 1, query, append: false });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [appliedQuery, loadBatches, queryInput]);

  const submitSearch = useCallback((event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const query = queryInput.trim();
    setAppliedQuery(query);
    void loadBatches({ targetPage: 1, query, append: false });
  }, [loadBatches, queryInput]);

  const clearSearch = useCallback(() => {
    setQueryInput("");
  }, []);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || nextPage === null) return;
    void loadBatches({ targetPage: nextPage, query: appliedQuery, append: true });
  }, [appliedQuery, loadBatches, loading, loadingMore, nextPage]);

  const toggleEnrollment = useCallback((batch: Batch) => {
    const id = batchIdOf(batch);
    if (!id || enrollmentBusyIds.has(id)) return;

    setEnrollmentBusyIds((current) => {
      const next = new Set(current);
      next.add(id);
      return next;
    });

    try {
      const currentItems = readLocalEnrollments();
      const currentlyEnrolled = currentItems.some((item) => batchIdOf(item) === id);
      const nextItems = currentlyEnrolled
        ? currentItems.filter((item) => batchIdOf(item) !== id)
        : [...currentItems, batchSummary(batch)];

      const saved = writeLocalEnrollments(nextItems);
      setEnrolledIds(new Set(saved.map(batchIdOf).filter(Boolean)));

      if (currentlyEnrolled) clearSelectedBatchIfNeeded(id);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update My Batches on this device.");
    } finally {
      window.setTimeout(() => {
        setEnrollmentBusyIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }, 160);
    }
  }, [enrollmentBusyIds]);

  const openBatch = useCallback((batch: Batch) => {
    const id = batchIdOf(batch);
    if (!id) return;
    const summary = {
      id,
      batchId: id,
      name: batchNameOf(batch),
      title: batchNameOf(batch),
      imageUrl: batchImageOf(batch),
      language: batchLanguageOf(batch),
      subtitle: batchSubtitleOf(batch),
    };
    try {
      window.localStorage.setItem("selected_batch", id);
      window.localStorage.setItem(SELECTED_BATCH_SUMMARY_KEY, JSON.stringify(summary));
    } catch {}
    document.cookie = `selected_batch=${encodeURIComponent(id)}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`;
    router.push(`/study/batches/${encodeURIComponent(id)}`);
  }, [router]);



  useEffect(() => {
    const syncNetwork = () => setIsOnline(navigator.onLine);
    syncNetwork();
    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);

    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
    };
  }, []);

  useEffect(() => {
    const saved =
      localStorage.getItem(THEME_KEY) ||
      localStorage.getItem(LEGACY_THEME_KEY) ||
      "system";

    setTheme(saved);
    applyTheme(saved);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = () => {
      const current =
        localStorage.getItem(THEME_KEY) ||
        localStorage.getItem(LEGACY_THEME_KEY) ||
        "system";

      if (current === "system") applyTheme("system");
    };

    media.addEventListener?.("change", syncSystemTheme);

    return () => {
      media.removeEventListener?.("change", syncSystemTheme);
    };
  }, []);

  const chooseTheme = useCallback((nextTheme: string) => {
    setTheme(nextTheme);
    localStorage.setItem(THEME_KEY, nextTheme);
    localStorage.setItem(LEGACY_THEME_KEY, nextTheme);
    applyTheme(nextTheme);
    setThemeMenu(false);
  }, []);

  const visibleCountText = useMemo(() => {
    if (loading || !appliedQuery) return "";
    const count = total || batches.length;
    return `${count} result${count === 1 ? "" : "s"}`;
  }, [appliedQuery, batches.length, loading, total]);

  return (
    <div className="pwb-root" data-pw-version="batches-v2-thor-fast-theme">
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />
      <div className="pwb-shell">
        <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} logoUrl={logoUrl} />

        <div className="pwb-main-column" onClick={() => setThemeMenu(false)}>
          <header className="pwb-header">
            <div className="pwb-header-left">
              <button type="button" aria-label="Open menu" className="pwb-icon-button pwb-menu-button" onClick={() => setMenuOpen(true)}>
                {Icons.menu({ size: 20 })}
              </button>
              <button type="button" className="pwb-back" onClick={() => router.back()}>
                {Icons.left({ size: 18 })}<span>Back</span>
              </button>
            </div>

            <div className="pwb-header-right" onClick={(event) => event.stopPropagation()}>
              <div className="pwb-theme-wrap">
                <button
                  type="button"
                  aria-label="Choose theme"
                  className="pwb-icon-button pwb-theme-button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setThemeMenu((current) => !current);
                  }}
                >
                  <span className="pwb-theme-symbol">{getThemeIcon(theme)}</span>
                </button>

                {themeMenu ? (
                  <div
                    className="pwb-theme-menu"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={theme === "light" ? "active" : ""}
                      onClick={() => chooseTheme("light")}
                    >
                      <span>☼</span> Light
                    </button>
                    <button
                      type="button"
                      className={theme === "dark" ? "active" : ""}
                      onClick={() => chooseTheme("dark")}
                    >
                      <span>☾</span> Dark
                    </button>
                    <button
                      type="button"
                      className={theme === "system" ? "active" : ""}
                      onClick={() => chooseTheme("system")}
                    >
                      <span>▤</span> System
                    </button>
                  </div>
                ) : null}
              </div>
              <span className={`pwb-network ${isOnline ? "online" : "offline"}`}>
                <span className="pwb-network-dot" />
                {isOnline ? "Online" : "Offline"}
              </span>
              <span className="pwb-greeting">PW MAX</span>
              <span className="pwb-avatar" aria-label="PW MAX profile">PM</span>
            </div>
          </header>

          <main className="pwb-content">
            <section className="pwb-panel">
              <div className="pwb-panel-title-row">
                <h1 className="pwb-title">Batches</h1>
                {visibleCountText && <span className="pwb-count">{visibleCountText}</span>}
              </div>

              <form className="pwb-search" onSubmit={submitSearch}>
                <span className="pwb-search-icon">{Icons.search({ size: 18 })}</span>
                <input
                  type="search"
                  className="pwb-search-input"
                  value={queryInput}
                  onChange={(event: any) => setQueryInput(event.target.value)}
                  placeholder="Search Your Batch"
                />
                {appliedQuery && <button type="button" className="pwb-clear" onClick={clearSearch}>Clear</button>}
                <button type="submit" className="pwb-search-button" disabled={loading}>Search</button>
              </form>

              <BannerSlider items={banners} />

              {error && (
                <div className="pwb-error">
                  <div><div className="pwb-error-title">Unable to load batches</div><div className="pwb-error-text">{error}</div></div>
                  <button type="button" className="pwb-retry" onClick={() => void loadBatches({ targetPage: 1, query: appliedQuery, append: false })}>Retry</button>
                </div>
              )}

              <div className="pwb-grid">
                {loading && batches.length === 0
                  ? Array.from({ length: 6 }, (_, index) => (
                      <BatchSkeleton key={index} />
                    ))
                  : batches.map((batch, index) => {
                      const id = batchIdOf(batch);
                      return (
                        <BatchCard
                          key={id}
                          batch={batch}
                          enrolled={enrolledIds.has(id)}
                          enrollmentBusy={enrollmentBusyIds.has(id)}
                          priority={index < 8}
                          onOpen={() => openBatch(batch)}
                          onToggleEnrollment={() => void toggleEnrollment(batch)}
                        />
                      );
                    })}
              </div>

              {!loading && !error && batches.length === 0 && (
                <div className="pwb-empty">
                  <div>
                    {Icons.search({ size: 28 })}
                    <h2>{appliedQuery ? `No related batches found for “${appliedQuery}”` : "No batches found"}</h2>
                    <p>Try another batch name, class, exam or language.</p>
                  </div>
                </div>
              )}

              {!loading && nextPage !== null && batches.length > 0 && (
                <div className="pwb-load-more-wrap">
                  <button
                    type="button"
                    className="pwb-load-more"
                    disabled={loadingMore}
                    onClick={loadMore}
                  >
                    {loadingMore ? (
                      <><span className="pwb-spin">{Icons.loader({ size: 16 })}</span> Loading…</>
                    ) : (
                      <>Load More {Icons.right({ size: 15 })}</>
                    )}
                  </button>
                </div>
              )}

              {!loading && batches.length > 0 && nextPage === null && page > 1 && <div className="pwb-end">All batches loaded</div>}
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
