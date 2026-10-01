"use client";

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type AnyRecord = Record<string, unknown>;
type ThemeMode = "system" | "light" | "dark";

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
  subtitle?: string;
  description?: string;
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
  createdAt?: string;
  created_at?: string;
  start_date?: string;
  startDate?: string;
  startsAt?: string;
  end_date?: string;
  endDate?: string;
  endsAt?: string;
  price?: number | string;
  salePrice?: number | string;
  originalPrice?: number | string;
  mrp?: number | string;
  isFree?: boolean | number | string;
  free?: boolean | number | string;
  isNew?: boolean | number | string;
  is_new?: boolean | number | string;
  tag?: string;
  status?: string;
};


type IconProps = {
  size?: number;
  className?: string;
};

const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const SELECTED_BATCH_SUMMARY_KEY = "pwmax:selected-batch-summary";
const THEME_STORAGE_KEY = "pwmax:theme";
const LEGACY_THEME_STORAGE_KEY = "pwmax_theme";

const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const myBatchImageWarmCache = new Set<string>();
const MY_BATCH_ASSET_CACHE = "pwmax-my-batches-assets-v1";

async function cacheMyBatchAssets(items: Batch[]) {
  if (typeof window === "undefined" || !("caches" in window) || !navigator.onLine) return;
  try {
    const cache = await caches.open(MY_BATCH_ASSET_CACHE);
    const urls = Array.from(new Set([LOGO_URL, ...items.map(batchImageOf).filter(Boolean)])).slice(0, 18);
    await Promise.allSettled(
      urls.map(async (url) => {
        const existing = await cache.match(url);
        if (existing) return;
        const response = await fetch(url, { cache: "no-store", mode: "cors" });
        if (response.ok) await cache.put(url, response.clone());
      })
    );
  } catch {}
}

async function cachedAssetObjectUrl(url: string): Promise<string> {
  if (typeof window === "undefined" || !("caches" in window) || !url) return "";
  try {
    const cache = await caches.open(MY_BATCH_ASSET_CACHE);
    const response = await cache.match(url);
    if (!response) return "";
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  } catch {
    return "";
  }
}

function preloadMyBatchImages(items: Batch[]) {
  if (typeof window === "undefined") return;

  const urls = Array.from(
    new Set(items.map(batchImageOf).filter(Boolean))
  ).slice(0, 16);

  for (const url of urls) {
    if (myBatchImageWarmCache.has(url)) continue;
    myBatchImageWarmCache.add(url);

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

  html, body {
    margin: 0;
    min-height: 100%;
  }

  body {
    background: var(--pwm-bg);
    color: var(--pwm-text);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  button, input { font: inherit; }
  button { cursor: pointer; }
  a { color: inherit; text-decoration: none; }
  img { display: block; max-width: 100%; }

  :root {
    --pwm-bg: #f6f8fc;
    --pwm-surface: #ffffff;
    --pwm-surface-soft: #f8fbff;
    --pwm-border: #d9e5f4;
    --pwm-text: #111827;
    --pwm-muted: #64748b;
    --pwm-blue: #2563eb;
    --pwm-blue-strong: #1d4ed8;
    --pwm-sidebar-active: #252a30;
  }

  html[data-pw-theme="dark"] {
    --pwm-bg: #0b1220;
    --pwm-surface: #111827;
    --pwm-surface-soft: #172033;
    --pwm-border: #2b3a52;
    --pwm-text: #f8fafc;
    --pwm-muted: #94a3b8;
    --pwm-sidebar-active: #2563eb;
  }

  .pwm-root {
    min-height: 100vh;
    background:
      radial-gradient(circle at 88% 4%, rgba(37, 99, 235, .09), transparent 25%),
      linear-gradient(180deg, var(--pwm-surface-soft) 0%, var(--pwm-bg) 100%);
    color: var(--pwm-text);
  }

  .pwm-shell {
    min-height: 100vh;
    display: flex;
  }

  .pwm-sidebar {
    width: 256px;
    min-width: 256px;
    height: 100vh;
    position: sticky;
    top: 0;
    z-index: 30;
    background: var(--pwm-surface);
    border-right: 1px solid var(--pwm-border);
  }

  .pwm-brand {
    height: 76px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 22px;
    border-bottom: 1px solid var(--pwm-border);
  }

  .pwm-logo {
    width: 40px;
    height: 40px;
    border-radius: 999px;
    object-fit: cover;
    box-shadow: 0 5px 18px rgba(37, 99, 235, .15);
  }

  .pwm-brand-name {
    font-size: 16px;
    font-weight: 950;
    color: var(--pwm-text);
  }

  .pwm-nav {
    padding: 16px 8px;
  }

  .pwm-nav-item {
    width: 100%;
    min-height: 46px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 16px;
    margin-bottom: 4px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--pwm-text);
    text-align: left;
    font-size: 14px;
    font-weight: 650;
  }

  .pwm-nav-item:hover {
    background: color-mix(in srgb, var(--pwm-blue) 8%, transparent);
  }

  .pwm-nav-item.active {
    background: var(--pwm-sidebar-active);
    color: #ffffff;
    box-shadow: 0 10px 24px rgba(15, 23, 42, .14);
  }

  .pwm-main {
    min-width: 0;
    flex: 1;
  }

  .pwm-header {
    height: 64px;
    position: sticky;
    top: 0;
    z-index: 25;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 0 18px;
    background: color-mix(in srgb, var(--pwm-surface) 94%, transparent);
    border-bottom: 1px solid var(--pwm-border);
    backdrop-filter: blur(12px);
  }

  .pwm-header-left,
  .pwm-header-right {
    display: flex;
    align-items: center;
  }

  .pwm-header-right {
    gap: 12px;
  }

  .pwm-menu-button {
    display: none;
    width: 38px;
    height: 38px;
    place-items: center;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--pwm-text);
  }

  .pwm-back {
    min-height: 38px;
    padding: 0 11px;
    border: 0;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: transparent;
    color: var(--pwm-text);
    font-size: 13px;
    font-weight: 800;
  }

  .pwm-back:hover,
  .pwm-icon-button:hover {
    background: color-mix(in srgb, var(--pwm-blue) 9%, transparent);
  }

  .pwm-icon-button {
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: transparent;
    color: var(--pwm-text);
    font-size: 17px;
  }

  .pwm-theme-wrap,
  .pwm-profile-wrap {
    position: relative;
  }

  .pwm-theme-menu,
  .pwm-profile-popover {
    position: absolute;
    right: 0;
    top: 46px;
    z-index: 100;
    border: 1px solid var(--pwm-border);
    border-radius: 14px;
    background: var(--pwm-surface);
    box-shadow: 0 20px 48px rgba(15, 23, 42, .20);
  }

  .pwm-theme-menu {
    width: 190px;
    padding: 6px;
  }

  .pwm-theme-menu button {
    width: 100%;
    min-height: 40px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    background: transparent;
    color: var(--pwm-text);
    text-align: left;
  }

  .pwm-theme-menu button:hover,
  .pwm-theme-menu button.active {
    background: color-mix(in srgb, var(--pwm-blue) 12%, transparent);
    color: var(--pwm-blue);
  }

  .pwm-profile-static {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .pwm-profile-name-header {
    max-width: 155px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--pwm-text);
    font-size: 12px;
    font-weight: 800;
  }

  .pwm-avatar {
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    display: grid;
    place-items: center;
    background: #eaf2ff;
    color: var(--pwm-blue-strong);
    font-size: 12px;
    font-weight: 950;
  }

  .pwm-profile-popover {
    width: 230px;
    padding: 14px;
  }

  .pwm-profile-name {
    color: var(--pwm-text);
    font-size: 14px;
    font-weight: 950;
  }

  .pwm-profile-mobile {
    margin-top: 4px;
    color: var(--pwm-muted);
    font-size: 12px;
  }

  .pwm-content {
    width: 100%;
    max-width: 1160px;
    margin: 0 auto;
    padding: 22px 16px 38px;
  }

  .pwm-panel {
    min-height: 430px;
    padding: 22px;
    border: 1px solid var(--pwm-border);
    border-radius: 20px;
    background:
      radial-gradient(circle at 100% 0%, rgba(96, 165, 250, .10), transparent 28%),
      var(--pwm-surface);
    box-shadow: 0 18px 50px rgba(37, 99, 235, .08);
  }

  .pwm-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .pwm-title {
    margin: 0;
    font-size: 24px;
    font-weight: 950;
    letter-spacing: -.5px;
    color: var(--pwm-text);
  }

  .pwm-count {
    padding: 7px 10px;
    border-radius: 999px;
    background: #eaf2ff;
    color: var(--pwm-blue-strong);
    font-size: 11px;
    font-weight: 900;
  }

  .pwm-grid {
    margin-top: 22px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }

  .pwm-card {
    position: relative;
    overflow: hidden;
    padding: 14px;
    border: 1px solid var(--pwm-border);
    border-radius: 20px;
    background: var(--pwm-surface);
    box-shadow: 0 12px 32px rgba(37, 99, 235, .075);
    transition:
      transform .18s ease,
      box-shadow .18s ease,
      border-color .18s ease;
  }

  .pwm-card::before {
    content: "";
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(90deg, #2563eb, #60a5fa, #93c5fd);
  }

  .pwm-card:hover {
    transform: translateY(-4px);
    border-color: #b8cdf0;
    box-shadow: 0 22px 48px rgba(37, 99, 235, .14);
  }

  .pwm-card-title {
    min-height: 44px;
    margin: 4px 0 10px;
    color: var(--pwm-text);
    font-size: 16px;
    line-height: 21px;
    font-weight: 900;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }

  .pwm-image-wrap {
    width: 100%;
    aspect-ratio: 16 / 8.8;
    overflow: hidden;
    border: 1px solid var(--pwm-border);
    border-radius: 14px;
    background: var(--pwm-surface-soft);
  }

  .pwm-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .pwm-fallback {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #eaf2ff, #f8fbff);
    color: var(--pwm-blue-strong);
    font-size: 22px;
    font-weight: 950;
  }

  .pwm-subtitle {
    min-height: 34px;
    margin: 12px 0 0;
    color: var(--pwm-muted);
    font-size: 12px;
    line-height: 17px;
    font-weight: 650;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }

  .pwm-actions {
    margin-top: 14px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
  }

  .pwm-study,
  .pwm-unenroll {
    height: 39px;
    border-radius: 11px;
    font-size: 11px;
    font-weight: 900;
  }

  .pwm-study {
    border: 1px solid #cfe0f6;
    background: var(--pwm-surface-soft);
    color: var(--pwm-blue-strong);
  }

  .pwm-study:hover {
    background: color-mix(in srgb, var(--pwm-blue) 10%, var(--pwm-surface));
  }

  .pwm-unenroll {
    border: 1px solid #fecaca;
    background: #fff1f2;
    color: #be123c;
  }

  .pwm-unenroll:hover {
    background: #ffe4e6;
  }

  .pwm-empty {
    min-height: 330px;
    margin-top: 20px;
    display: grid;
    place-items: center;
    text-align: center;
    border: 1px dashed #b9cae3;
    border-radius: 18px;
    background:
      radial-gradient(circle at 50% 0%, rgba(37, 99, 235, .08), transparent 40%),
      var(--pwm-surface-soft);
    padding: 28px;
  }

  .pwm-empty-icon {
    width: 64px;
    height: 64px;
    margin: 0 auto 16px;
    border-radius: 18px;
    display: grid;
    place-items: center;
    background: #eaf2ff;
    color: var(--pwm-blue-strong);
  }

  .pwm-empty h2 {
    margin: 0;
    color: var(--pwm-text);
    font-size: 21px;
    font-weight: 950;
  }

  .pwm-empty p {
    max-width: 430px;
    margin: 9px auto 0;
    color: var(--pwm-muted);
    font-size: 13px;
    line-height: 20px;
  }

  .pwm-empty button {
    margin-top: 20px;
    height: 42px;
    padding: 0 20px;
    border: 0;
    border-radius: 12px;
    background: linear-gradient(100deg, #2563eb, #1d4ed8);
    color: #ffffff;
    font-size: 12px;
    font-weight: 900;
    box-shadow: 0 12px 28px rgba(37, 99, 235, .20);
  }

  .pwm-overlay {
    display: none;
  }

  @media (max-width: 1000px) {
    .pwm-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 820px) {
    .pwm-sidebar {
      position: fixed;
      left: 0;
      transform: translateX(-105%);
      transition: transform .18s ease;
    }

    .pwm-sidebar.open {
      transform: translateX(0);
    }

    .pwm-overlay {
      position: fixed;
      inset: 0;
      z-index: 28;
      border: 0;
      background: rgba(15, 23, 42, .36);
    }

    .pwm-overlay.open {
      display: block;
    }

    .pwm-menu-button {
      display: grid;
    }

    .pwm-content {
      padding: 14px 12px 28px;
    }
  }

  @media (max-width: 620px) {
    .pwm-header {
      height: 58px;
      padding: 0 10px;
    }

    .pwm-profile-name-header {
      display: none;
    }

    .pwm-panel {
      padding: 16px 12px 20px;
      border-radius: 16px;
    }

    .pwm-grid {
      grid-template-columns: 1fr;
      gap: 15px;
    }

    .pwm-card {
      border-radius: 18px;
      padding: 13px;
    }

    .pwm-title {
      font-size: 22px;
    }
  }

  /* ========================================================
     PW MAX My Batches v1 — THOR / Study-page final family
     ======================================================== */

  .pwm-root {
    background: #f7f9fc;
  }

  .pwm-sidebar {
    width: 230px;
    min-width: 230px;
    border-right-color: #e5eaf1;
  }

  .pwm-brand {
    min-height: 58px;
    height: 58px;
    padding: 0 16px;
  }

  .pwm-logo {
    width: 34px;
    height: 34px;
  }

  .pwm-brand-name {
    font-size: 15px;
    font-weight: 750;
  }

  .pwm-nav {
    padding: 12px 7px;
  }

  .pwm-nav-item {
    min-height: 40px;
    padding: 0 13px;
    margin-bottom: 4px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
  }

  .pwm-nav-item.active {
    background: #28303b;
    color: #fff;
  }

  .pwm-header {
    min-height: 58px;
    height: 58px;
    padding: 0 16px;
  }

  .pwm-icon-button {
    width: 36px;
    height: 36px;
    color: #0f172a;
    font-size: 25px;
    font-weight: 800;
  }

  .pwm-theme-menu {
    width: 164px;
    padding: 6px;
    border-radius: 10px;
  }

  .pwm-theme-menu button {
    height: 38px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
  }

  .pwm-network {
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

  .pwm-network.online {
    color: #15803d;
    background: #f0fdf4;
    border-color: #bbf7d0;
  }

  .pwm-network.offline {
    color: #b91c1c;
    background: #fff1f2;
    border-color: #fecaca;
  }

  .pwm-network-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  .pwm-profile-static {
    gap: 9px;
    pointer-events: none;
    user-select: none;
  }

  .pwm-profile-name-header {
    font-size: 12px;
    font-weight: 600;
  }

  .pwm-avatar {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 700;
  }

  .pwm-content {
    max-width: 1180px;
    padding: 20px 16px 32px;
  }

  .pwm-panel {
    padding: 20px;
    border-color: #dfe5ed;
    border-radius: 10px;
    box-shadow: 0 2px 9px rgba(15,23,42,.045);
  }

  .pwm-title {
    font-size: 19px;
    font-weight: 700;
  }

  .pwm-count {
    font-size: 11px;
    font-weight: 600;
  }

  .pwm-grid {
    margin-top: 16px;
    grid-template-columns: repeat(3,minmax(0,1fr));
    gap: 12px;
  }

  .pwm-card {
    padding: 10px;
    border-color: #dfe5ed;
    border-radius: 9px;
    box-shadow: 0 1px 4px rgba(15,23,42,.035);
    content-visibility: auto;
    contain-intrinsic-size: 330px 280px;
  }

  .pwm-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 7px 18px rgba(15,23,42,.075);
  }

  .pwm-card-title {
    font-size: 14px;
    line-height: 18px;
    font-weight: 650;
  }

  .pwm-image-wrap {
    margin-top: 7px;
    border-radius: 7px;
    background: #eef2f6;
  }

  .pwm-image {
    backface-visibility: hidden;
    transform: translateZ(0);
  }

  .pwm-subtitle {
    margin-top: 8px;
    font-size: 10.8px;
    line-height: 15px;
    font-weight: 500;
  }

  .pwm-actions {
    margin-top: 9px;
    gap: 7px;
  }

  .pwm-study,
  .pwm-unenroll {
    height: 34px;
    border-radius: 6px;
    font-size: 10.8px;
    font-weight: 650;
  }

  .pwm-study {
    background: #28303b;
  }

  .pwm-study:hover {
    background: #111827;
  }

  /* Dark */
  html[data-pw-theme="dark"] .pwm-root {
    background: #020617;
  }

  html[data-pw-theme="dark"] .pwm-study {
    background: #e5e7eb;
    color: #111827;
  }

  html[data-pw-theme="dark"] .pwm-study:hover {
    background: #fff;
  }

  @media (max-width: 1050px) {
    .pwm-grid {
      grid-template-columns: repeat(2,minmax(0,1fr));
    }
  }

  @media (max-width: 900px) {
    .pwm-sidebar {
      width: min(270px,84vw);
      min-width: min(270px,84vw);
    }

    .pwm-content {
      padding: 14px 10px 24px;
    }

    .pwm-panel {
      padding: 14px 11px 18px;
    }
  }

  @media (max-width: 650px) {
    .pwm-grid {
      grid-template-columns: 1fr;
      gap: 10px;
    }

    .pwm-card {
      border-radius: 8px;
    }
  }

  @media (max-width: 480px) {
    .pwm-network {
      width: 25px;
      padding: 0;
      justify-content: center;
      font-size: 0;
    }

    .pwm-profile-name-header {
      display: none;
    }

    .pwm-icon-button {
      width: 32px;
      height: 32px;
      font-size: 23px;
    }
  }


  /* My Batches v2 — white Study button, enrolled count removed */
  .pwm-study{
    background:#ffffff!important;
    color:#111827!important;
    border:1px solid #d7dee8!important;
    box-shadow:none!important;
  }

  .pwm-study:hover{
    background:#f8fafc!important;
    color:#111827!important;
    border-color:#cbd5e1!important;
  }

  html[data-pw-theme="dark"] .pwm-study{
    background:#ffffff!important;
    color:#111827!important;
    border-color:#d7dee8!important;
  }

  html[data-pw-theme="dark"] .pwm-study:hover{
    background:#f1f5f9!important;
    color:#111827!important;
  }

  /* Mobile menu icon: always visible in light + dark. */
  .pwm-menu-button{
    color:#0f172a!important;
    background:transparent!important;
    border:1px solid transparent!important;
  }
  .pwm-menu-button svg{
    display:block!important;
    width:20px!important;
    height:20px!important;
    stroke:currentColor!important;
    opacity:1!important;
  }
  html[data-pw-theme="dark"] .pwm-menu-button{
    color:#f8fafc!important;
    background:#111827!important;
    border-color:#263247!important;
  }
  html[data-pw-theme="dark"] .pwm-menu-button:hover{
    background:#172033!important;
  }

  .pwm-network-toast{
    position:fixed;
    top:70px;
    right:14px;
    z-index:220;
    display:flex;
    align-items:center;
    gap:8px;
    min-height:38px;
    padding:0 13px;
    border:1px solid var(--pwm-border);
    border-radius:10px;
    background:var(--pwm-surface);
    color:var(--pwm-text);
    box-shadow:0 12px 32px rgba(15,23,42,.16);
    font-size:12px;
    font-weight:800;
  }
  .pwm-network-toast.offline{ border-color:#fecaca; color:#b91c1c; }
  .pwm-network-toast.online{ border-color:#bbf7d0; color:#15803d; }
  .pwm-network-toast-dot{
    width:7px; height:7px; border-radius:999px; background:currentColor;
  }

  @media(max-width:820px){
    .pwm-menu-button{
      display:grid!important;
      place-items:center!important;
      flex:0 0 38px!important;
      width:38px!important;
      height:38px!important;
    }
  }
  @media(max-width:480px){
    .pwm-network-toast{
      top:64px;
      left:10px;
      right:10px;
      justify-content:center;
    }
  }

  /* THOR-style My Batches card + shell */
  .pwm-sidebar{
    width:255px!important;
    min-width:255px!important;
  }
  .pwm-brand{
    height:74px!important;
    min-height:74px!important;
    padding:0 16px!important;
  }
  .pwm-header{
    height:74px!important;
    min-height:74px!important;
    padding:0 20px!important;
    box-shadow:none!important;
  }
  .pwm-content{
    max-width:none!important;
    padding:24px 16px 28px!important;
  }
  .pwm-panel{
    min-height:480px!important;
    padding:24px!important;
    border-radius:8px!important;
    box-shadow:none!important;
    background:var(--pwm-surface)!important;
  }
  .pwm-title{
    font-size:24px!important;
    line-height:31px!important;
    font-weight:800!important;
    letter-spacing:-.2px!important;
  }
  .pwm-grid{
    margin-top:24px!important;
    display:grid!important;
    grid-template-columns:repeat(auto-fill,minmax(300px,332px))!important;
    justify-content:start!important;
    gap:16px!important;
  }
  .pwm-card{
    width:100%!important;
    max-width:332px!important;
    padding:16px!important;
    border-radius:12px!important;
    box-shadow:none!important;
    overflow:hidden!important;
  }
  .pwm-card::before{display:none!important;}
  .pwm-card:hover{
    transform:translateY(-2px)!important;
    box-shadow:0 8px 22px rgba(15,23,42,.09)!important;
  }
  .pwm-card-heading{
    min-height:28px!important;
    margin:0 0 12px!important;
    display:flex!important;
    align-items:center!important;
    justify-content:space-between!important;
    gap:10px!important;
  }
  .pwm-card-title{
    min-height:0!important;
    margin:0!important;
    font-size:18px!important;
    line-height:24px!important;
    font-weight:800!important;
    -webkit-line-clamp:1!important;
  }
  .pwm-new{
    flex:0 0 auto!important;
    min-width:42px!important;
    height:23px!important;
    padding:0 9px!important;
    display:inline-flex!important;
    align-items:center!important;
    justify-content:center!important;
    border-radius:4px!important;
    background:#ffd51f!important;
    color:#111827!important;
    font-size:11px!important;
    font-weight:700!important;
  }
  .pwm-image-wrap{
    position:relative!important;
    width:100%!important;
    aspect-ratio:2 / 1!important;
    margin:0!important;
    border:0!important;
    border-radius:8px!important;
    overflow:hidden!important;
  }
  .pwm-image{object-fit:cover!important;}
  .pwm-language{
    position:absolute!important;
    left:8px!important;
    bottom:7px!important;
    z-index:3!important;
    max-width:calc(100% - 16px)!important;
    padding:3px 9px!important;
    border-radius:5px!important;
    background:#31c96b!important;
    color:#fff!important;
    font-size:11px!important;
    line-height:17px!important;
    font-weight:600!important;
    white-space:nowrap!important;
    overflow:hidden!important;
    text-overflow:ellipsis!important;
  }
  .pwm-card-details{
    margin-top:10px!important;
    display:grid!important;
    gap:9px!important;
  }
  .pwm-detail-row{
    min-width:0!important;
    display:flex!important;
    align-items:center!important;
    gap:8px!important;
    color:var(--pwm-text)!important;
    font-size:12px!important;
    line-height:17px!important;
    font-weight:600!important;
  }
  .pwm-detail-icon{
    flex:0 0 auto!important;
    width:17px!important;
    display:grid!important;
    place-items:center!important;
    color:#8ca0bb!important;
  }
  .pwm-detail-copy{
    min-width:0!important;
    overflow:hidden!important;
    text-overflow:ellipsis!important;
    white-space:nowrap!important;
  }
  .pwm-date-row{
    color:var(--pwm-muted)!important;
    font-size:11px!important;
    font-weight:500!important;
  }
  .pwm-date-row b{color:var(--pwm-text)!important;font-weight:800!important;}
  .pwm-price-row{
    margin-top:2px!important;
    display:flex!important;
    align-items:center!important;
    justify-content:space-between!important;
    gap:10px!important;
  }
  .pwm-price-left{display:flex!important;align-items:baseline!important;gap:8px!important;}
  .pwm-price-main{color:#20d167!important;font-size:18px!important;font-weight:850!important;}
  .pwm-price-paid{color:var(--pwm-text)!important;font-size:17px!important;font-weight:850!important;}
  .pwm-old-price{color:#8ca0bb!important;font-size:11px!important;text-decoration:line-through!important;}
  .pwm-free-pill{
    flex:0 0 auto!important;
    padding:4px 10px!important;
    border-radius:4px!important;
    background:#27c85f!important;
    color:#fff!important;
    font-size:10px!important;
    line-height:16px!important;
    font-weight:700!important;
  }
  .pwm-actions{
    margin-top:13px!important;
    grid-template-columns:1fr 1fr!important;
    gap:8px!important;
  }
  .pwm-study,.pwm-unenroll{
    height:41px!important;
    border-radius:6px!important;
    display:flex!important;
    align-items:center!important;
    justify-content:center!important;
    gap:8px!important;
    font-size:13px!important;
    font-weight:700!important;
  }
  .pwm-study{
    background:transparent!important;
    color:var(--pwm-text)!important;
    border:1px solid var(--pwm-border)!important;
  }
  .pwm-study:hover{background:var(--pwm-surface-soft)!important;color:var(--pwm-text)!important;}
  .pwm-unenroll{
    border:1px solid #ef2634!important;
    background:#ef2634!important;
    color:#fff!important;
  }
  .pwm-unenroll:hover{background:#dc1f2d!important;border-color:#dc1f2d!important;}

  html[data-pw-theme="dark"] .pwm-root{background:#090e13!important;}
  html[data-pw-theme="dark"] .pwm-sidebar,
  html[data-pw-theme="dark"] .pwm-brand,
  html[data-pw-theme="dark"] .pwm-header,
  html[data-pw-theme="dark"] .pwm-panel{background:#0b1015!important;border-color:#343b45!important;}
  html[data-pw-theme="dark"] .pwm-card{background:#111827!important;border-color:#344054!important;}
  html[data-pw-theme="dark"] .pwm-image-wrap{background:#0f172a!important;}
  html[data-pw-theme="dark"] .pwm-nav-item.active{background:#e3e7ea!important;color:#111827!important;}
  html[data-pw-theme="dark"] .pwm-study{background:#0b1015!important;color:#fff!important;border-color:#46505c!important;}
  html[data-pw-theme="dark"] .pwm-study:hover{background:#151c24!important;color:#fff!important;}

  @media(max-width:900px){
    .pwm-sidebar{width:min(270px,84vw)!important;min-width:min(270px,84vw)!important;}
    .pwm-header{height:58px!important;min-height:58px!important;padding:0 10px!important;}
    .pwm-content{padding:14px 10px 24px!important;}
    .pwm-panel{padding:16px 12px 20px!important;}
    .pwm-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;}
    .pwm-card{max-width:none!important;}
  }
  @media(max-width:650px){
    .pwm-grid{grid-template-columns:1fr!important;gap:12px!important;}
    .pwm-card{padding:12px!important;border-radius:9px!important;}
    .pwm-title{font-size:21px!important;}
    .pwm-card-title{font-size:16px!important;}
  }


  /* FINAL: theme control must stay visible in dark/mobile mode. */
  .pwm-theme-wrap{
    z-index:190!important;
  }

  .pwm-icon-button{
    position:relative!important;
    opacity:1!important;
    visibility:visible!important;
  }

  html[data-pw-theme="dark"] .pwm-icon-button{
    color:#f8fafc!important;
    -webkit-text-fill-color:#f8fafc!important;
    background:transparent!important;
    border:1px solid transparent!important;
    opacity:1!important;
  }

  html[data-pw-theme="dark"] .pwm-icon-button:hover,
  html[data-pw-theme="dark"] .pwm-icon-button:focus-visible{
    color:#ffffff!important;
    -webkit-text-fill-color:#ffffff!important;
    background:#172033!important;
    border-color:#334155!important;
  }

  html[data-pw-theme="dark"] .pwm-theme-menu{
    z-index:260!important;
    background:#0b1220!important;
    border-color:#334155!important;
    color:#f8fafc!important;
  }

  html[data-pw-theme="dark"] .pwm-theme-menu button{
    color:#f8fafc!important;
    -webkit-text-fill-color:#f8fafc!important;
  }

  html[data-pw-theme="dark"] .pwm-theme-menu button:hover,
  html[data-pw-theme="dark"] .pwm-theme-menu button.active{
    background:#172033!important;
    color:#ffffff!important;
    -webkit-text-fill-color:#ffffff!important;
  }

  @media(max-width:620px){
    .pwm-theme-wrap{
      display:flex!important;
      align-items:center!important;
      justify-content:center!important;
      flex:0 0 auto!important;
    }
    .pwm-icon-button{
      display:grid!important;
      place-items:center!important;
      width:34px!important;
      height:34px!important;
      min-width:34px!important;
      min-height:34px!important;
      font-size:24px!important;
      line-height:1!important;
    }
    .pwm-theme-menu{
      top:40px!important;
      right:-42px!important;
      width:156px!important;
    }
  }

`;

function SvgIcon({
  children,
  size = 18,
  className,
}: IconProps & { children?: ReactNode }) {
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
    >
      {children}
    </svg>
  );
}

const Icons = {
  menu: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </SvgIcon>
  ),
  back: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="m15 18-6-6 6-6" />
    </SvgIcon>
  ),
  book: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </SvgIcon>
  ),
  batches: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="M2 3h20" />
      <path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" />
      <path d="m7 21 5-5 5 5" />
    </SvgIcon>
  ),
  cap: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z" />
      <path d="M22 10v6" />
      <path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" />
    </SvgIcon>
  ),
  telegram: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </SvgIcon>
  ),
  heart: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.3l7.8-7.8 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    </SvgIcon>
  ),
  clipboard: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4.5V3h6v1.5M9 11l2 2 4-4" />
    </SvgIcon>
  ),
  contact: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M9 5V3h6v2M8 16c.7-1.5 2-2.3 4-2.3s3.3.8 4 2.3" />
      <circle cx="12" cy="10" r="2" />
    </SvgIcon>
  ),
  user: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <circle cx="12" cy="7" r="3" />
      <path d="M5.5 21a6.5 6.5 0 0 1 13 0" />
    </SvgIcon>
  ),
  calendar: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </SvgIcon>
  ),
  unlink: (props: IconProps = {}) => (
    <SvgIcon {...props}>
      <path d="m18 6-12 12" />
      <path d="M8.5 8.5 7 10a4 4 0 0 0 5.7 5.7l1.4-1.4" />
      <path d="m15.5 15.5 1.5-1.5A4 4 0 0 0 11.3 8.3L9.9 9.7" />
    </SvgIcon>
  ),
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

  return firstText(
    item.url,
    item.imageUrl,
    item.image_url,
    item.secureUrl,
    item.fileUrl,
    item.src
  );
}

function batchIdOf(batch: Batch): string {
  return firstText(
    batch.scheduleBatchId,
    batch.batchId,
    batch.batch_id,
    batch.externalId,
    batch.id,
    batch._id
  );
}

function batchNameOf(batch: Batch): string {
  return (
    firstText(batch.name, batch.title, batch.batchName, batch.batch_name) ||
    "Untitled Batch"
  );
}

function batchImageOf(batch: Batch): string {
  for (const value of [
    batch.image_url,
    batch.imageUrl,
    batch.image,
    batch.thumbnailUrl,
    batch.thumbnail,
    batch.bannerUrl,
    batch.banner,
  ]) {
    const image = objectImage(value);
    if (image) return image;
  }
  return "";
}

function batchSubtitleOf(batch: Batch): string {
  return firstText(
    batch.subtitle,
    batch.exam,
    batch.category,
    batch.description
  );
}

function batchLanguageOf(batch: Batch): string {
  return firstText(batch.language, batch.lang) || "Hinglish";
}

function batchStartDateOf(batch: Batch): string {
  return firstText(batch.start_date, batch.startDate, batch.startsAt);
}

function batchEndDateOf(batch: Batch): string {
  return firstText(batch.end_date, batch.endDate, batch.endsAt);
}

function formatBatchDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function numberValue(...values: unknown[]): number {
  for (const value of values) {
    if (value === null || value === undefined || String(value).trim() === "") continue;
    const parsed = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]+/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function truthy(value: unknown): boolean {
  if (value === true || value === 1) return true;
  return ["true", "1", "yes", "new", "active"].includes(String(value || "").trim().toLowerCase());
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

function isNewBatch(batch: Batch): boolean {
  if (truthy(batch.isNew) || truthy(batch.is_new)) return true;
  if (/\bnew\b/i.test(firstText(batch.tag, batch.status))) return true;
  const created = firstText(batch.createdAt, batch.created_at);
  if (!created) return false;
  const createdAt = new Date(created).getTime();
  return Number.isFinite(createdAt) && Date.now() - createdAt <= 45 * 24 * 60 * 60 * 1000;
}

function initials(name: string): string {
  const parts = name
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 2);

  return parts.map((item) => item.charAt(0).toUpperCase()).join("") || "PW";
}

function uniqueBatches(items: Batch[]): Batch[] {
  const seen = new Set<string>();

  return items.filter((batch) => {
    const id = batchIdOf(batch);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function parseStoredBatches(raw: string | null): Batch[] {
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item) => {
        if (typeof item === "string") {
          return {
            id: item,
            batchId: item,
            name: "Enrolled Batch",
          } as Batch;
        }

        return item && typeof item === "object" ? (item as Batch) : null;
      })
      .filter((item): item is Batch => Boolean(item && batchIdOf(item)));
  } catch {
    return [];
  }
}

function readEnrolledBatches(): Batch[] {
  if (typeof window === "undefined") return [];

  const primary = parseStoredBatches(
    window.localStorage.getItem(ENROLLED_BATCHES_KEY)
  );

  if (primary.length) return uniqueBatches(primary);

  const legacy = parseStoredBatches(
    window.localStorage.getItem(LEGACY_ENROLLED_BATCHES_KEY)
  );

  if (legacy.length) return uniqueBatches(legacy);

  try {
    const rawIds = window.localStorage.getItem(ENROLLED_BATCH_IDS_KEY);
    const ids = rawIds ? JSON.parse(rawIds) : [];

    if (Array.isArray(ids)) {
      return uniqueBatches(
        ids.map((id) => ({
          id: String(id),
          batchId: String(id),
          name: "Enrolled Batch",
        }))
      );
    }
  } catch {}

  return [];
}

function writeEnrolledBatches(items: Batch[]): Batch[] {
  if (typeof window === "undefined") return items;

  const clean = uniqueBatches(items);
  const ids = clean.map(batchIdOf).filter(Boolean);

  if (clean.length) {
    const payload = JSON.stringify(clean);
    window.localStorage.setItem(ENROLLED_BATCHES_KEY, payload);
    window.localStorage.setItem(LEGACY_ENROLLED_BATCHES_KEY, payload);
    window.localStorage.setItem(
      ENROLLED_BATCH_IDS_KEY,
      JSON.stringify(ids)
    );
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
    document.cookie =
      "selected_batch=; Path=/; Max-Age=0; SameSite=Lax; Secure";
  }
}

function OfflineBatchImage({
  src,
  alt,
  eager,
  fallbackText,
}: {
  src: string;
  alt: string;
  eager: boolean;
  fallbackText: string;
}) {
  const [displaySrc, setDisplaySrc] = useState(src);
  const [failed, setFailed] = useState(!src);
  const objectUrlRef = useRef("");

  useEffect(() => {
    setDisplaySrc(src);
    setFailed(!src);
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = "";
      }
    };
  }, [src]);

  const recoverFromCache = useCallback(async () => {
    if (!src) {
      setFailed(true);
      return;
    }
    const cachedUrl = await cachedAssetObjectUrl(src);
    if (!cachedUrl) {
      setFailed(true);
      return;
    }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = cachedUrl;
    setDisplaySrc(cachedUrl);
    setFailed(false);
  }, [src]);

  useEffect(() => {
    if (!navigator.onLine && src) void recoverFromCache();
  }, [recoverFromCache, src]);

  if (failed || !displaySrc) {
    return <div className="pwm-fallback">{fallbackText}</div>;
  }

  return (
    <img
      src={displaySrc}
      alt={alt}
      className="pwm-image"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : "auto"}
      onError={() => void recoverFromCache()}
    />
  );
}

export default function MyBatchesPage() {
  const router = useRouter();

  const [menuOpen, setMenuOpen] = useState(false);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [ready, setReady] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [networkToast, setNetworkToast] = useState<"online" | "offline" | "">("");
  const networkReadyRef = useRef(false);
  const networkToastTimerRef = useRef<number | null>(null);

  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  const hydrateEnrolledDetails = useCallback(async (localItems: Batch[]) => {
    if (typeof window === "undefined" || !navigator.onLine || !localItems.length) return;

    const enriched = await Promise.all(
      localItems.map(async (batch) => {
        const id = batchIdOf(batch);
        if (!id) return batch;
        try {
          const response = await fetch(`/api/db-batch?batchId=${encodeURIComponent(id)}`, {
            method: "GET",
            cache: "no-store",
          });
          const payload = await response.json().catch(() => null);
          const detail = payload?.data && typeof payload.data === "object" ? payload.data : null;
          return response.ok && detail ? ({ ...batch, ...detail } as Batch) : batch;
        } catch {
          return batch;
        }
      })
    );

    const clean = writeEnrolledBatches(enriched);
    setBatches(clean);
    preloadMyBatchImages(clean);
    void cacheMyBatchAssets(clean);
  }, []);

  const refresh = useCallback(() => {
    const items = readEnrolledBatches();
    setBatches(items);
    preloadMyBatchImages(items);
    void cacheMyBatchAssets(items);
    setReady(true);
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void hydrateEnrolledDetails(items);
    }
  }, [hydrateEnrolledDetails]);

  useEffect(() => {
    refresh();
    window.addEventListener("storage", refresh);

    return () => {
      window.removeEventListener("storage", refresh);
    };
  }, [refresh]);

  useEffect(() => {
    const saved =
      window.localStorage.getItem(THEME_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    const initial: ThemeMode =
      saved === "light" || saved === "dark" || saved === "system"
        ? saved
        : "system";

    setThemeMode(initial);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const applyTheme = () => {
      const resolved =
        themeMode === "system"
          ? media.matches
            ? "dark"
            : "light"
          : themeMode;

      document.documentElement.dataset.pwTheme = resolved;
      document.documentElement.style.colorScheme = resolved;
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
      window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, themeMode);
    };

    applyTheme();

    if (themeMode !== "system") return;

    media.addEventListener("change", applyTheme);

    return () => {
      media.removeEventListener("change", applyTheme);
    };
  }, [themeMode]);

  useEffect(() => {
    if (!themeMenuOpen) return;

    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && themeMenuRef.current?.contains(target)) return;
      setThemeMenuOpen(false);
    };

    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThemeMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [themeMenuOpen]);



  useEffect(() => {
    const showNetworkToast = (state: "online" | "offline") => {
      setNetworkToast(state);
      if (networkToastTimerRef.current) window.clearTimeout(networkToastTimerRef.current);
      networkToastTimerRef.current = window.setTimeout(() => setNetworkToast(""), 3600);
    };

    const syncNetwork = () => {
      const next = navigator.onLine;
      setIsOnline(next);
      if (networkReadyRef.current) showNetworkToast(next ? "online" : "offline");
      networkReadyRef.current = true;
      if (next) {
        const items = readEnrolledBatches();
        void cacheMyBatchAssets(items);
      }
    };

    syncNetwork();
    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);

    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
      if (networkToastTimerRef.current) window.clearTimeout(networkToastTimerRef.current);
    };
  }, []);

  const chooseTheme = useCallback((mode: ThemeMode) => {
    setThemeMode(mode);
    setThemeMenuOpen(false);
  }, []);

  const openBatch = useCallback(
    (batch: Batch) => {
      const id = batchIdOf(batch);
      if (!id) return;

      try {
        window.localStorage.setItem("selected_batch", id);
        window.localStorage.setItem(
          SELECTED_BATCH_SUMMARY_KEY,
          JSON.stringify({
            id,
            batchId: id,
            name: batchNameOf(batch),
            title: batchNameOf(batch),
            imageUrl: batchImageOf(batch),
            subtitle: batchSubtitleOf(batch),
          })
        );
      } catch {}

      document.cookie = `selected_batch=${encodeURIComponent(
        id
      )}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`;

      router.push(`/study/batches/${encodeURIComponent(id)}`);
    },
    [router]
  );

  const unenroll = useCallback((batch: Batch) => {
    const id = batchIdOf(batch);
    if (!id) return;

    const next = readEnrolledBatches().filter(
      (item) => batchIdOf(item) !== id
    );

    setBatches(writeEnrolledBatches(next));
    clearSelectedBatchIfNeeded(id);
  }, []);

  return (
    <div className="pwm-root" data-pw-version="mybatches-v4-thor-style-offline">
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />

      {networkToast ? (
        <div className={`pwm-network-toast ${networkToast}`} role="status" aria-live="polite">
          <span className="pwm-network-toast-dot" />
          <span>{networkToast === "offline" ? "You are offline — My Batches is using saved data" : "Welcome back online"}</span>
        </div>
      ) : null}

      <button
        type="button"
        aria-label="Close navigation"
        className={`pwm-overlay ${menuOpen ? "open" : ""}`}
        onClick={() => setMenuOpen(false)}
      />

      <div className="pwm-shell">
        <aside className={`pwm-sidebar ${menuOpen ? "open" : ""}`}>
          <div className="pwm-brand">
            <img
              src={LOGO_URL}
              alt="PW MAX"
              className="pwm-logo"
              onError={(event) => {
                event.currentTarget.src = "/logo.png";
              }}
            />
            <span className="pwm-brand-name">PW MAX</span>
          </div>

          <nav className="pwm-nav">
            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/study");
              }}
            >
              {Icons.book({ size: 18 })}
              <span>Study</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/tracker");
              }}
            >
              {Icons.clipboard({ size: 18 })}
              <span>Tracker</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/study/batches");
              }}
            >
              {Icons.batches({ size: 18 })}
              <span>Batches</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item active"
              onClick={() => setMenuOpen(false)}
            >
              {Icons.cap({ size: 18 })}
              <span>My Batches</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                window.open("https://t.me/pw_max", "_blank", "noopener,noreferrer");
              }}
            >
              {Icons.telegram({ size: 18 })}
              <span>Join Telegram</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/study/donate-batch");
              }}
            >
              {Icons.heart({ size: 18 })}
              <span>Donate Batch</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/study/books");
              }}
            >
              {Icons.book({ size: 18 })}
              <span>Digital Books</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/study/test-series");
              }}
            >
              {Icons.clipboard({ size: 18 })}
              <span>Test Series</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => {
                setMenuOpen(false);
                router.push("/contact");
              }}
            >
              {Icons.contact({ size: 18 })}
              <span>Contact Us</span>
            </button>
          </nav>
        </aside>

        <main className="pwm-main">
          <header className="pwm-header">
            <div className="pwm-header-left">
              <button
                type="button"
                className="pwm-menu-button"
                aria-label="Open navigation"
                onClick={() => setMenuOpen(true)}
              >
                {Icons.menu({ size: 20 })}
              </button>

              <button
                type="button"
                className="pwm-back"
                onClick={() => router.push("/study/batches")}
              >
                {Icons.back({ size: 18 })}
                <span>Back</span>
              </button>
            </div>

            <div className="pwm-header-right">
              <div className="pwm-theme-wrap" ref={themeMenuRef}>
                <button
                  type="button"
                  className="pwm-icon-button"
                  aria-label="Open theme menu"
                  title={`Theme: ${themeMode}`}
                  onClick={() => {
                    setThemeMenuOpen((value) => !value);
                  }}
                >
                  {themeMode === "light"
                    ? "☼"
                    : themeMode === "dark"
                      ? "☾"
                      : "▤"}
                </button>

                {themeMenuOpen && (
                  <div className="pwm-theme-menu">
                    <button
                      type="button"
                      className={themeMode === "light" ? "active" : ""}
                      onClick={() => chooseTheme("light")}
                    >
                      <span>☼</span>
                      <b>Light</b>
                    </button>

                    <button
                      type="button"
                      className={themeMode === "dark" ? "active" : ""}
                      onClick={() => chooseTheme("dark")}
                    >
                      <span>☾</span>
                      <b>Dark</b>
                    </button>

                    <button
                      type="button"
                      className={themeMode === "system" ? "active" : ""}
                      onClick={() => chooseTheme("system")}
                    >
                      <span>▤</span>
                      <b>System</b>
                    </button>
                  </div>
                )}
              </div>

              <span className={`pwm-network ${isOnline ? "online" : "offline"}`}>
                <span className="pwm-network-dot" />
                {isOnline ? "Online" : "Offline"}
              </span>

              <div className="pwm-profile-static">
                <span className="pwm-profile-name-header">PW MAX</span>
                <span className="pwm-avatar" aria-label="PW MAX profile">PM</span>
              </div>
            </div>
          </header>

          <section className="pwm-content">
            <div className="pwm-panel">
              <div className="pwm-title-row">
                <h1 className="pwm-title">My Batches</h1>
              </div>

              {!ready ? null : batches.length > 0 ? (
                <div className="pwm-grid">
                  {batches.map((batch, index) => {
                    const id = batchIdOf(batch);
                    const title = batchNameOf(batch);
                    const image = batchImageOf(batch);
                    const subtitle = batchSubtitleOf(batch) || "Your enrolled batch";
                    const language = batchLanguageOf(batch);
                    const startDate = formatBatchDate(batchStartDateOf(batch));
                    const endDate = formatBatchDate(batchEndDateOf(batch));
                    const price = batchPriceOf(batch);
                    const originalPrice = batchOriginalPriceOf(batch);
                    const free = batchIsFree(batch);

                    return (
                      <article key={id} className="pwm-card">
                        <div className="pwm-card-heading">
                          <h2 className="pwm-card-title">{title}</h2>
                          {isNewBatch(batch) ? <span className="pwm-new">New</span> : null}
                        </div>

                        <div className="pwm-image-wrap">
                          <OfflineBatchImage
                            src={image}
                            alt={title}
                            eager={index < 8}
                            fallbackText={initials(title)}
                          />
                          <span className="pwm-language">{language}</span>
                        </div>

                        <div className="pwm-card-details">
                          <div className="pwm-detail-row">
                            <span className="pwm-detail-icon">{Icons.user({ size: 16 })}</span>
                            <span className="pwm-detail-copy">{subtitle}</span>
                          </div>

                          {(startDate || endDate) ? (
                            <div className="pwm-detail-row pwm-date-row">
                              <span className="pwm-detail-icon">{Icons.calendar({ size: 16 })}</span>
                              <span className="pwm-detail-copy">
                                {startDate ? <>Starts on <b>{startDate}</b></> : null}
                                {startDate && endDate ? " | " : null}
                                {endDate ? <>Ends on <b>{endDate}</b></> : null}
                              </span>
                            </div>
                          ) : null}

                          <div className="pwm-price-row">
                            <div className="pwm-price-left">
                              <span className={free ? "pwm-price-main" : "pwm-price-paid"}>
                                {free ? "₹ FREE" : `₹${price.toLocaleString("en-IN")}`}
                              </span>
                              {(originalPrice > price || free) ? (
                                <span className="pwm-old-price">₹{Math.max(originalPrice, price).toLocaleString("en-IN")}</span>
                              ) : null}
                            </div>
                            {free ? <span className="pwm-free-pill">100% Free For Students</span> : null}
                          </div>
                        </div>

                        <div className="pwm-actions">
                          <button
                            type="button"
                            className="pwm-study"
                            onClick={() => openBatch(batch)}
                          >
                            {Icons.cap({ size: 16 })}
                            <span>Study</span>
                          </button>

                          <button
                            type="button"
                            className="pwm-unenroll"
                            onClick={() => unenroll(batch)}
                          >
                            {Icons.unlink({ size: 16 })}
                            <span>Unenroll</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="pwm-empty">
                  <div>
                    <div className="pwm-empty-icon">
                      {Icons.cap({ size: 30 })}
                    </div>

                    <h2>No Enrolled Batches</h2>

                    <p>
                      You have not enrolled in any batch yet. Go to Batches
                      and click Enroll Now. Your enrolled batches will
                      automatically appear here.
                    </p>

                    <button
                      type="button"
                      onClick={() => router.push("/study/batches")}
                    >
                      Browse Batches
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
