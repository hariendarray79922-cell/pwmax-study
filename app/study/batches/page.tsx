"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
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

type Profile = {
  name: string;
  mobile: string;
  avatarText: string;
};

type IconProps = { size?: number; className?: string };

type ThemeMode = "system" | "light" | "dark";

const PAGE_SIZE = 12;
const SEARCH_PAGE_SIZE = 10;
const THEME_STORAGE_KEY = "pwmax:theme";
const SELECTED_BATCH_SUMMARY_KEY = "pwmax:selected-batch-summary";
const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const PAGE_CSS = String.raw`
  * { box-sizing: border-box; }

  :root {
    --pwb-bg: #f4f7fc;
    --pwb-surface: #ffffff;
    --pwb-soft: #f8fbff;
    --pwb-border: #d9e4f2;
    --pwb-text: #101828;
    --pwb-muted: #667085;
    --pwb-primary: #255eea;
    --pwb-primary-strong: #1749c7;
    --pwb-primary-soft: #eaf1ff;
    --pwb-success: #31ce78;
    --pwb-danger: #d92d4f;
    --pwb-shadow: 0 12px 34px rgba(31, 59, 104, .08);
  }

  html {
    min-height: 100%;
    scroll-behavior: smooth;
    -webkit-text-size-adjust: 100%;
  }

  html[data-pw-theme="dark"] {
    --pwb-bg: #0a1220;
    --pwb-surface: #111c2e;
    --pwb-soft: #0d1727;
    --pwb-border: #283a55;
    --pwb-text: #f3f7ff;
    --pwb-muted: #9aacbf;
    --pwb-primary: #67a3ff;
    --pwb-primary-strong: #3b82f6;
    --pwb-primary-soft: #172a49;
    --pwb-success: #3bd982;
    --pwb-danger: #fb7185;
    --pwb-shadow: 0 16px 40px rgba(0, 0, 0, .24);
  }

  body {
    margin: 0;
    min-height: 100%;
    overflow-x: hidden;
    overscroll-behavior-y: contain;
    background: var(--pwb-bg);
    color: var(--pwb-text);
  }

  button,
  input { font: inherit; }

  button { cursor: pointer; }

  a {
    color: inherit;
    text-decoration: none;
  }

  img {
    display: block;
    max-width: 100%;
  }

  .pwb-root {
    min-height: 100vh;
    color: var(--pwb-text);
    background:
      radial-gradient(circle at 86% 3%, rgba(37, 94, 234, .075), transparent 25%),
      var(--pwb-bg);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  .pwb-page-enter {
    animation: pwb-page-in .24s ease-out both;
  }

  .pwb-shell {
    min-height: 100vh;
    display: flex;
  }

  .pwb-overlay {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 70;
    padding: 0;
    border: 0;
    background: rgba(15, 23, 42, .48);
    backdrop-filter: blur(2px);
  }

  .pwb-sidebar {
    z-index: 50;
    width: 256px;
    min-width: 256px;
    height: 100vh;
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--pwb-surface);
    border-right: 1px solid var(--pwb-border);
    box-shadow: 10px 0 30px rgba(31, 59, 104, .04);
    transform: translateX(0);
    transition: transform 200ms ease-in-out;
  }

  .pwb-brand {
    height: 76px;
    min-height: 76px;
    padding: 0 21px;
    display: flex;
    align-items: center;
    gap: 11px;
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--pwb-surface);
    border-bottom: 1px solid var(--pwb-border);
  }

  .pwb-logo-wrap {
    width: 43px;
    height: 43px;
    min-width: 43px;
    overflow: hidden;
    border-radius: 999px;
    display: grid;
    place-items: center;
    background: var(--pwb-primary-soft);
    box-shadow: 0 7px 18px rgba(37, 94, 234, .16);
  }

  .pwb-logo {
    width: 43px !important;
    height: 43px !important;
    object-fit: cover;
  }

  .pwb-logo-placeholder {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    color: var(--pwb-primary-strong);
    font-size: 13px;
    font-weight: 950;
  }

  .pwb-brand-name {
    color: var(--pwb-text);
    font-size: 17px;
    font-weight: 900;
    letter-spacing: -.15px;
  }

  .pwb-brand-cap {
    margin-left: auto;
    display: grid;
    place-items: center;
    color: var(--pwb-primary);
  }

  .pwb-nav {
    flex: 1;
    min-height: 0;
    padding: 13px 10px;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    scrollbar-color: rgba(100, 116, 139, .3) transparent;
  }

  .pwb-nav-item {
    min-height: 48px;
    margin-bottom: 5px;
    padding: 0 14px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--pwb-text);
    font-size: 14px;
    font-weight: 670;
    transition:
      color 160ms ease,
      background-color 160ms ease,
      transform 160ms ease,
      box-shadow 160ms ease;
  }

  .pwb-nav-item:hover {
    color: var(--pwb-primary-strong);
    background: var(--pwb-primary-soft);
    transform: translateX(2px);
  }

  .pwb-nav-item.active {
    color: #ffffff;
    background: #252a31;
    box-shadow: 0 11px 24px rgba(15, 23, 42, .18);
  }

  html[data-pw-theme="dark"] .pwb-nav-item.active {
    background: linear-gradient(100deg, #255eea, #1749c7);
  }

  .pwb-nav-icon {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    color: var(--pwb-primary);
  }

  .pwb-nav-item.active .pwb-nav-icon {
    color: #ffffff;
  }

  .pwb-main-column {
    min-width: 0;
    flex: 1;
  }

  .pwb-header {
    height: 65px;
    padding: 0 20px;
    position: sticky;
    top: 0;
    z-index: 40;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: color-mix(in srgb, var(--pwb-surface) 88%, transparent);
    border-bottom: 1px solid var(--pwb-border);
    box-shadow: 0 7px 22px rgba(31, 59, 104, .04);
    backdrop-filter: blur(14px);
  }

  .pwb-header-left,
  .pwb-header-right {
    display: flex;
    align-items: center;
  }

  .pwb-header-left { gap: 4px; }

  .pwb-header-right {
    gap: 12px;
    position: relative;
  }

  .pwb-icon-button {
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    display: grid;
    place-items: center;
    color: var(--pwb-text);
    background: transparent;
    transition:
      color 150ms ease,
      background-color 150ms ease,
      transform 150ms ease;
  }

  .pwb-icon-button:hover {
    color: var(--pwb-primary);
    background: var(--pwb-primary-soft);
    transform: translateY(-1px);
  }

  .pwb-menu-button { display: none; }

  .pwb-back {
    height: 38px;
    padding: 0 9px;
    border: 0;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--pwb-text);
    background: transparent;
    font-size: 13px;
    font-weight: 750;
  }

  .pwb-back:hover {
    color: var(--pwb-primary-strong);
    background: var(--pwb-primary-soft);
  }


  .pwb-theme-wrap {
    position: relative;
    z-index: 80;
  }

  .pwb-theme-button {
    font-size: 19px;
    font-weight: 900;
  }

  .pwb-theme-menu {
    width: 196px;
    padding: 6px;
    position: absolute;
    top: 45px;
    right: 0;
    z-index: 81;
    border: 1px solid var(--pwb-border);
    border-radius: 12px;
    background: var(--pwb-surface);
    box-shadow: 0 18px 44px rgba(15, 23, 42, .2);
    transform-origin: top right;
    animation: pwb-menu-in .13s ease-out both;
  }

  .pwb-theme-menu button {
    width: 100%;
    min-height: 42px;
    padding: 0 11px;
    border: 0;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 11px;
    color: var(--pwb-text);
    background: transparent;
    text-align: left;
  }

  .pwb-theme-menu button:hover,
  .pwb-theme-menu button.active {
    color: var(--pwb-primary-strong);
    background: var(--pwb-primary-soft);
  }

  .pwb-theme-menu button span {
    width: 22px;
    display: grid;
    place-items: center;
    font-size: 17px;
  }

  .pwb-theme-menu button b {
    font-size: 13px;
    font-weight: 760;
  }

  .pwb-static-profile {
    display: flex;
    align-items: center;
    gap: 10px;
    user-select: none;
    pointer-events: none;
  }

  .pwb-greeting {
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--pwb-text);
    font-size: 13px;
    font-weight: 780;
  }

  .pwb-avatar {
    width: 38px;
    height: 38px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    color: var(--pwb-primary-strong);
    background: var(--pwb-primary-soft);
    font-size: 11px;
    font-weight: 950;
  }

  .pwb-content {
    width: 100%;
    max-width: 1190px;
    margin: 0 auto;
    padding: 22px 16px 36px;
  }

  .pwb-panel {
    width: 100%;
    padding: 22px;
    overflow: hidden;
    border: 1px solid var(--pwb-border);
    border-radius: 17px;
    background: var(--pwb-surface);
    box-shadow: var(--pwb-shadow);
  }

  .pwb-panel-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .pwb-title {
    margin: 0;
    color: var(--pwb-text);
    font-size: 26px;
    line-height: 1.25;
    font-weight: 920;
    letter-spacing: -.7px;
  }

  .pwb-search {
    width: 100%;
    height: 50px;
    margin-top: 16px;
    padding: 0 7px 0 14px;
    border: 1px solid var(--pwb-border);
    border-radius: 12px;
    display: flex;
    align-items: center;
    gap: 0;
    background: var(--pwb-soft);
    box-shadow: 0 7px 20px rgba(31, 59, 104, .065);
    transition:
      border-color 170ms ease,
      box-shadow 170ms ease,
      transform 170ms ease;
  }

  .pwb-search:focus-within {
    border-color: rgba(37, 94, 234, .55);
    box-shadow:
      0 0 0 4px rgba(37, 94, 234, .09),
      0 8px 24px rgba(31, 59, 104, .08);
    transform: translateY(-1px);
  }

  .pwb-search-icon {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    color: var(--pwb-primary);
  }

  .pwb-search-input {
    min-width: 0;
    height: 100%;
    flex: 1 1 auto;
    padding: 0 12px;
    border: 0;
    outline: 0;
    color: var(--pwb-text);
    background: transparent;
    font-size: 13px;
  }

  .pwb-search-input::placeholder {
    color: var(--pwb-muted);
  }

  .pwb-search-input::-webkit-search-cancel-button {
    display: none;
    -webkit-appearance: none;
  }

  .pwb-search-button {
    height: 36px;
    min-width: 82px;
    padding: 0 16px;
    flex: 0 0 auto;
    border: 0;
    border-radius: 9px;
    color: #ffffff;
    background: linear-gradient(100deg, #255eea, #1749c7);
    box-shadow: 0 8px 18px rgba(37, 94, 234, .2);
    font-size: 11px;
    font-weight: 880;
    transition:
      transform 150ms ease,
      box-shadow 150ms ease,
      opacity 150ms ease;
  }

  .pwb-search-button:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 11px 22px rgba(37, 94, 234, .25);
  }

  .pwb-search-button:disabled {
    cursor: not-allowed;
    opacity: .6;
  }

  .pwb-banner {
    width: 100%;
    height: 190px;
    margin-top: 18px;
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    background: #e6edf7;
    box-shadow: 0 11px 28px rgba(31, 59, 104, .09);
    transform: translateZ(0);
  }

  .pwb-banner-image {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover;
    backface-visibility: hidden;
    animation: pwb-banner-in .36s ease-out both;
  }

  .pwb-banner-empty {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    color: var(--pwb-muted);
    font-size: 13px;
    font-weight: 700;
  }

  .pwb-dots {
    position: absolute;
    left: 50%;
    bottom: 8px;
    transform: translateX(-50%);
    padding: 4px 7px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    gap: 5px;
    background: rgba(15, 23, 42, .5);
  }

  .pwb-dot {
    width: 7px;
    height: 7px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: rgba(255, 255, 255, .6);
    transition:
      width 170ms ease,
      background-color 170ms ease;
  }

  .pwb-dot.active {
    width: 18px;
    background: #ffffff;
  }

  .pwb-error {
    margin-top: 18px;
    padding: 14px;
    border: 1px solid #fecdd3;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: #fff1f2;
  }

  .pwb-error-title {
    color: #9f1239;
    font-size: 14px;
    font-weight: 850;
  }

  .pwb-error-text {
    margin-top: 3px;
    color: #be123c;
    font-size: 12px;
  }

  .pwb-retry {
    padding: 9px 13px;
    border: 0;
    border-radius: 9px;
    color: #ffffff;
    background: #e11d48;
    font-size: 12px;
    font-weight: 820;
  }

  .pwb-grid {
    margin-top: 20px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }

  .pwb-card {
    min-width: 0;
    padding: 14px;
    content-visibility: auto;
    contain-intrinsic-size: 360px;
    border: 1px solid var(--pwb-border);
    border-radius: 13px;
    background: var(--pwb-surface);
    box-shadow: 0 3px 10px rgba(15, 23, 42, .045);
    backface-visibility: hidden;
    transform: translateZ(0);
    transition:
      transform 180ms ease,
      border-color 180ms ease,
      box-shadow 180ms ease;
    animation: pwb-card-in .24s ease-out both;
  }

  .pwb-card:hover {
    border-color: rgba(37, 94, 234, .32);
    box-shadow: 0 14px 32px rgba(15, 23, 42, .1);
    transform: translateY(-3px);
  }

  .pwb-card-button {
    width: 100%;
    padding: 0;
    border: 0;
    color: inherit;
    background: transparent;
    text-align: left;
  }

  .pwb-card-heading {
    min-height: 46px;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 9px;
  }

  .pwb-card-title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--pwb-text);
    font-size: 16px;
    line-height: 21px;
    font-weight: 880;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .pwb-new {
    flex: 0 0 auto;
    padding: 3px 8px;
    border-radius: 6px;
    color: #111827;
    background: #ffd500;
    font-size: 9px;
    line-height: 15px;
    font-weight: 900;
  }

  .pwb-card-image-wrap {
    width: 100%;
    aspect-ratio: 16 / 8.9;
    margin-top: 8px;
    position: relative;
    overflow: hidden;
    border-radius: 9px;
    background: var(--pwb-primary-soft);
  }

  .pwb-card-image {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover;
    backface-visibility: hidden;
    transition: transform 240ms ease;
  }

  .pwb-card:hover .pwb-card-image {
    transform: scale(1.025);
  }

  .pwb-image-fallback {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #eaf2ff, #f8fbff, #edf4ff);
  }

  html[data-pw-theme="dark"] .pwb-image-fallback {
    background: linear-gradient(135deg, #13233d, #192d4c, #10203a);
  }

  .pwb-image-initials {
    width: 66px;
    height: 66px;
    border-radius: 18px;
    display: grid;
    place-items: center;
    color: #ffffff;
    background: linear-gradient(145deg, #255eea, #67a3ff);
    box-shadow: 0 12px 28px rgba(37, 94, 234, .2);
    font-size: 20px;
    font-weight: 900;
  }

  .pwb-language {
    max-width: calc(100% - 16px);
    padding: 4px 8px;
    position: absolute;
    left: 8px;
    bottom: 7px;
    z-index: 2;
    overflow: hidden;
    border-radius: 6px;
    color: #ffffff;
    background: rgba(236, 72, 153, .9);
    box-shadow: 0 5px 14px rgba(15, 23, 42, .16);
    font-size: 9px;
    line-height: 14px;
    font-weight: 800;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pwb-card-details {
    margin-top: 10px;
    display: grid;
    gap: 8px;
  }

  .pwb-detail-row {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--pwb-text);
    font-size: 10.5px;
    line-height: 1.35;
    font-weight: 650;
  }

  .pwb-detail-icon {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    color: var(--pwb-primary);
  }

  .pwb-detail-copy {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pwb-date-row {
    color: var(--pwb-muted);
    font-weight: 550;
  }

  .pwb-date-row b {
    color: var(--pwb-text);
    font-weight: 800;
  }

  .pwb-price-row {
    margin-top: 2px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .pwb-price-left {
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 7px;
  }

  .pwb-price-free {
    color: #00a63e;
    font-size: 15px;
    line-height: 20px;
    font-weight: 950;
  }

  .pwb-price-paid {
    color: var(--pwb-text);
    font-size: 15px;
    line-height: 20px;
    font-weight: 950;
  }

  .pwb-old-price {
    color: #98a2b3;
    font-size: 10px;
    text-decoration: line-through;
  }

  .pwb-free-pill {
    flex: 0 0 auto;
    padding: 4px 7px;
    border-radius: 6px;
    color: #16803b;
    background: #ecfdf3;
    font-size: 8.5px;
    line-height: 14px;
    font-weight: 850;
  }

  .pwb-card-actions {
    margin-top: 10px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .pwb-open-button,
  .pwb-enroll-button {
    width: 100%;
    height: 36px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    font-size: 11px;
    font-weight: 880;
    transition:
      transform 150ms ease,
      color 150ms ease,
      background-color 150ms ease,
      border-color 150ms ease,
      opacity 150ms ease;
  }

  .pwb-open-button {
    border: 1px solid var(--pwb-border);
    color: var(--pwb-text);
    background: var(--pwb-surface);
  }

  .pwb-open-button:hover {
    background: var(--pwb-soft);
    transform: translateY(-1px);
  }

  .pwb-enroll-button {
    padding: 0 10px;
    border: 1px solid var(--pwb-success);
    color: #ffffff;
    background: var(--pwb-success);
  }

  .pwb-enroll-button:hover {
    background: #27bd6b;
    transform: translateY(-1px);
  }

  .pwb-enroll-button.enrolled {
    border-color: #fecaca;
    color: var(--pwb-danger);
    background: #fff1f2;
  }

  .pwb-enroll-button.enrolled:hover {
    background: #ffe4e6;
  }

  .pwb-enroll-button:disabled {
    cursor: not-allowed;
    opacity: .62;
  }

  .pwb-empty {
    min-height: 245px;
    margin-top: 20px;
    padding: 24px;
    border: 1px dashed var(--pwb-border);
    border-radius: 13px;
    display: grid;
    place-items: center;
    color: var(--pwb-text);
    background: var(--pwb-soft);
    text-align: center;
  }

  .pwb-empty h2 {
    margin: 10px 0 0;
    font-size: 18px;
  }

  .pwb-empty p {
    margin: 7px 0 0;
    color: var(--pwb-muted);
    font-size: 13px;
  }

  .pwb-load-more-wrap {
    padding-top: 24px;
    display: flex;
    justify-content: center;
  }

  .pwb-load-more {
    min-width: 172px;
    height: 41px;
    padding: 0 20px;
    border: 1px solid var(--pwb-border);
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--pwb-text);
    background: var(--pwb-surface);
    box-shadow: 0 4px 14px rgba(15, 23, 42, .075);
    font-size: 12px;
    font-weight: 850;
    transition:
      transform 150ms ease,
      background-color 150ms ease,
      opacity 150ms ease;
  }

  .pwb-load-more:hover:not(:disabled) {
    background: var(--pwb-soft);
    transform: translateY(-1px);
  }

  .pwb-load-more:disabled {
    cursor: not-allowed;
    opacity: .65;
  }

  .pwb-end {
    padding-top: 24px;
    color: var(--pwb-muted);
    text-align: center;
    font-size: 11px;
    font-weight: 700;
  }

  .pwb-skeleton {
    overflow: hidden;
  }

  .pwb-skeleton-line,
  .pwb-skeleton-image {
    position: relative;
    overflow: hidden;
    background: #e2e8f0;
  }

  html[data-pw-theme="dark"] .pwb-skeleton-line,
  html[data-pw-theme="dark"] .pwb-skeleton-image {
    background: #25364f;
  }

  .pwb-skeleton-line::after,
  .pwb-skeleton-image::after {
    content: "";
    position: absolute;
    inset: 0;
    transform: translateX(-100%);
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .7), transparent);
    animation: pwb-shimmer 1.15s infinite;
  }

  .pwb-skeleton-line {
    width: 73%;
    height: 19px;
    border-radius: 7px;
  }

  .pwb-skeleton-image {
    width: 100%;
    aspect-ratio: 16 / 9;
    margin-top: 13px;
    border-radius: 9px;
  }

  .pwb-spin {
    animation: pwb-spin .75s linear infinite;
  }

  @keyframes pwb-page-in {
    from { opacity: 0; transform: translateY(3px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes pwb-menu-in {
    from { opacity: 0; transform: translateY(-5px) scale(.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  @keyframes pwb-card-in {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes pwb-banner-in {
    from { opacity: .45; transform: scale(1.012); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes pwb-shimmer {
    100% { transform: translateX(100%); }
  }

  @keyframes pwb-spin {
    to { transform: rotate(360deg); }
  }

  @media (max-width: 1050px) {
    .pwb-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .pwb-content {
      padding-left: 20px;
      padding-right: 20px;
    }
  }

  @media (max-width: 900px) {
    .pwb-overlay.open { display: block; }

    .pwb-sidebar {
      position: fixed;
      inset: 0 auto 0 0;
      z-index: 80;
      transform: translateX(-105%);
    }

    .pwb-sidebar.open {
      transform: translateX(0);
    }

    .pwb-menu-button { display: grid; }

    .pwb-header {
      padding: 0 12px;
    }

    .pwb-content {
      padding: 14px 12px 26px;
    }

    .pwb-greeting {
      max-width: 135px;
    }
  }

  @media (max-width: 650px) {
    .pwb-panel {
      padding: 15px 11px 20px;
      border-radius: 13px;
    }

    .pwb-title {
      font-size: 22px;
    }

    .pwb-search {
      height: 46px;
      margin-top: 13px;
      padding-left: 11px;
      border-radius: 10px;
    }

    .pwb-search-input {
      padding: 0 9px;
      font-size: 12px;
    }

    .pwb-search-button {
      height: 34px;
      min-width: 72px;
      padding: 0 12px;
    }

    .pwb-banner {
      height: 82px;
      margin-top: 13px;
      border-radius: 9px;
    }

    .pwb-grid {
      grid-template-columns: 1fr;
      gap: 14px;
    }

    .pwb-card {
      border-radius: 12px;
    }

    .pwb-error {
      align-items: flex-start;
      flex-direction: column;
    }
  }

  @media (max-width: 430px) {
    .pwb-content {
      padding-left: 8px;
      padding-right: 8px;
    }

    .pwb-panel {
      padding-left: 9px;
      padding-right: 9px;
    }

    .pwb-banner {
      height: 72px;
    }

    .pwb-greeting {
      max-width: 105px;
    }

    .pwb-card {
      padding: 12px;
    }
  }

  @media (hover: none) {
    .pwb-nav-item:hover,
    .pwb-icon-button:hover,
    .pwb-card:hover,
    .pwb-card:hover .pwb-card-image,
    .pwb-search-button:hover:not(:disabled),
    .pwb-open-button:hover,
    .pwb-enroll-button:hover,
    .pwb-load-more:hover:not(:disabled) {
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }

    *,
    *::before,
    *::after {
      animation-duration: .01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: .01ms !important;
      scroll-behavior: auto !important;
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

function batchNewestTime(batch: Batch): number {
  const candidates = [
    batch.createdAt,
    batch.created_at,
    batch.startDate,
    batch.start_date,
    batch.startsAt,
  ];

  for (const value of candidates) {
    const raw = firstText(value);
    if (!raw) continue;

    const time = new Date(raw).getTime();
    if (Number.isFinite(time)) return time;
  }

  return 0;
}

function sortLatestBatches(items: Batch[]): Batch[] {
  return [...uniqueBatches(items)].sort((a, b) => {
    const dateDiff = batchNewestTime(b) - batchNewestTime(a);
    if (dateDiff !== 0) return dateDiff;

    return batchNameOf(a).localeCompare(batchNameOf(b), "en", {
      numeric: true,
      sensitivity: "base",
    });
  });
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

const SEARCH_STOP_WORDS = new Set([
  "batch",
  "batches",
  "class",
  "course",
  "courses",
  "online",
  "new",
  "latest",
  "for",
  "and",
  "the",
]);

function searchCoreToken(query: string): string {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!tokens.length) return "";

  const words = tokens
    .filter((token) => /[a-z]/.test(token))
    .filter((token) => token.length >= 3)
    .filter((token) => !SEARCH_STOP_WORDS.has(token))
    .sort((a, b) => b.length - a.length);

  return words[0] || tokens.find((token) => !/^\d+$/.test(token)) || tokens[0];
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

function batchMatchesSearch(batch: Batch, query: string): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;

  const haystack = batchSearchText(batch);
  const coreToken = searchCoreToken(normalizedQuery);

  if (coreToken && haystack.includes(coreToken)) {
    return true;
  }

  const fallbackTokens = normalizedQuery
    .split(" ")
    .filter(Boolean)
    .filter((token) => !/^\d{4}$/.test(token));

  return fallbackTokens.some((token) => haystack.includes(token));
}

function batchSearchScore(batch: Batch, query: string): number {
  const q = normalizeSearchText(query);
  if (!q) return 0;

  const name = normalizeSearchText(batchNameOf(batch));
  const haystack = batchSearchText(batch);
  const tokens = q.split(" ").filter(Boolean);
  const coreToken = searchCoreToken(q);
  let score = 0;

  if (name === q) score += 1200;
  if (name.startsWith(q)) score += 700;
  if (name.includes(q)) score += 450;
  if (haystack.includes(q)) score += 260;
  if (coreToken && name.includes(coreToken)) score += 320;

  for (const token of tokens) {
    const isYear = /^20\d{2}$/.test(token);

    if (name === token) score += isYear ? 70 : 180;
    else if (name.startsWith(token)) score += isYear ? 50 : 130;
    else if (name.includes(token)) score += isYear ? 35 : 95;

    if (haystack.includes(token)) score += isYear ? 15 : 35;
    else if (!isYear) score -= 45;
  }

  return score;
}

function rankBatchesForSearch(items: Batch[], query: string): Batch[] {
  const clean = uniqueBatches(items);
  const q = normalizeSearchText(query);
  if (!q) return clean;

  return clean
    .map((batch, index) => ({
      batch,
      index,
      score: batchSearchScore(batch, q),
      newest: batchNewestTime(batch),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.newest - a.newest ||
        a.index - b.index
    )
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

type SidebarItem = {
  href: string;
  label: string;
  icon: (props?: IconProps) => ReactNode;
};

function Sidebar({ open, onClose, logoUrl }: { open: boolean; onClose: () => void; logoUrl: string }) {
  const router = useRouter();

  const items: SidebarItem[] = [
    { href: "/study", label: "Study", icon: Icons.book },
    { href: "/study/batches", label: "Batches", icon: Icons.batches },
    { href: "/study/mybatches", label: "My Batches", icon: Icons.cap },
    { href: "https://t.me/pwmax", label: "Join Telegram", icon: Icons.send },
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
            const isActive = item.href === "/study/batches";
            return (
              <a
                key={item.label}
                href={item.href}
                className={`pwb-nav-item ${isActive ? "active" : ""}`}
                target={item.href.startsWith("http") ? "_blank" : undefined}
                rel={item.href.startsWith("http") ? "noopener noreferrer" : undefined}
                aria-current={isActive ? "page" : undefined}
                onClick={(event) => {
                  if (isActive) {
                    event.preventDefault();
                    onClose();
                    return;
                  }

                  if (item.href === "/study") {
                    event.preventDefault();
                    onClose();
                    router.push("/study");
                    return;
                  }

                  onClose();
                }}
              >
                <span className="pwb-nav-icon"><IconComponent size={18} /></span>
                <span>{item.label}</span>
              </a>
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

  if (!items.length) {
    return <div className="pwb-banner"><div className="pwb-banner-empty">Loading banner…</div></div>;
  }

  const current = items[active];
  const image = firstText(current?.url, current?.imageUrl);
  const link = firstText(current?.href, current?.link);

  const visual = (
    <div className="pwb-banner">
      {image ? (
        <img
          src={image}
          alt="PW MAX banner"
          className="pwb-banner-image"
          decoding="async"
          fetchPriority={active === 0 ? "high" : "auto"}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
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
}: {
  batch: Batch;
  enrolled: boolean;
  enrollmentBusy: boolean;
  onOpen: () => void;
  onToggleEnrollment: () => void;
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
              loading="lazy"
              decoding="async"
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
  const [batches, setBatches] = useState<Batch[]>([]);
  const [banners, setBanners] = useState<BannerItem[]>([]);
  const logoUrl = LOGO_URL;
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(() => new Set());
  const [enrollmentBusyIds, setEnrollmentBusyIds] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [profile, setProfile] = useState<Profile>({
    name: "PW MAX User",
    mobile: "",
    avatarText: "PW",
  });
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");

  const batchControllerRef = useRef<AbortController | null>(null);
  const batchRequestIdRef = useRef(0);
  const loadedBatchIdsRef = useRef<Set<string>>(new Set());
  const liveSearchReadyRef = useRef(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!themeMenuOpen) return;

    const closeThemeMenu = (event: PointerEvent) => {
      const target = event.target as Node | null;

      if (target && themeMenuRef.current?.contains(target)) {
        return;
      }

      setThemeMenuOpen(false);
    };

    const closeThemeMenuOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setThemeMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeThemeMenu, true);
    document.addEventListener("keydown", closeThemeMenuOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeThemeMenu, true);
      document.removeEventListener("keydown", closeThemeMenuOnEscape);
    };
  }, [themeMenuOpen]);

  const loadBatches = useCallback(async ({ targetPage, query, append }: { targetPage: number; query: string; append: boolean }) => {
    batchControllerRef.current?.abort();
    const controller = new AbortController();
    batchControllerRef.current = controller;
    const requestId = ++batchRequestIdRef.current;

    if (append) setLoadingMore(true); else setLoading(true);
    setError("");

    if (!append) {
      loadedBatchIdsRef.current = new Set();
    }

    try {
      const normalizedQuery = query.trim().replace(/\s+/g, " ");
      const requestLimit = normalizedQuery ? SEARCH_PAGE_SIZE : PAGE_SIZE;
      const serverQuery = normalizedQuery
        ? searchCoreToken(normalizedQuery)
        : "";

      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(requestLimit),
      });

      if (serverQuery) {
        params.set("q", serverQuery);
      }

      const response = await fetch(`/api/batches?${params.toString()}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => ({}))) as BatchResponse;
      if (!response.ok || payload.success === false) {
        throw new Error(payload.message || payload.error || `Unable to load batches (${response.status})`);
      }
      if (requestId !== batchRequestIdRef.current) return;

      const rawIncoming = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.data) ? payload.data : [];
      
      // For search, filter and rank client-side
      let incoming = rawIncoming;
      if (normalizedQuery) {
        incoming = rawIncoming.filter((batch) => batchMatchesSearch(batch, normalizedQuery));
      }
      
      const currentPage = Number(payload.page ?? payload.pagination?.page ?? targetPage);
      const reportedTotal = payload.total ?? payload.pagination?.total;
      const hasReportedTotal = reportedTotal !== undefined && reportedTotal !== null;
      const currentTotal = Number(hasReportedTotal ? reportedTotal : incoming.length);
      
      const incomingIds = incoming.map(batchIdOf).filter(Boolean);
      const newIncomingCount = append
        ? incomingIds.filter((id) => !loadedBatchIdsRef.current.has(id)).length
        : incomingIds.length;

      let resolvedNextPage: number | null = null;

      if (typeof payload.nextPage === "number") {
        resolvedNextPage = payload.nextPage;
      } else if (hasReportedTotal) {
        resolvedNextPage =
          currentPage * requestLimit < currentTotal
            ? currentPage + 1
            : null;
      } else if (rawIncoming.length >= requestLimit) {
        // Some APIs return nextPage: null even when a full page was returned.
        // Try one more page; an empty/duplicate response will stop pagination.
        resolvedNextPage = currentPage + 1;
      }

      if (append && newIncomingCount === 0) {
        resolvedNextPage = null;
      }

      setBatches((current) => {
        let merged = append ? [...current, ...incoming] : incoming;
        
        // Deduplicate
        merged = uniqueBatches(merged);
        
        // Sort: for search, rank by relevance; otherwise by date
        const nextBatches = normalizedQuery
          ? rankBatchesForSearch(merged, normalizedQuery)
          : sortLatestBatches(merged);

        loadedBatchIdsRef.current = new Set(
          nextBatches.map(batchIdOf).filter(Boolean)
        );

        return nextBatches;
      });

      setPage(currentPage);
      setTotal(Number.isFinite(currentTotal) ? currentTotal : incoming.length);
      setNextPage(resolvedNextPage);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (requestId !== batchRequestIdRef.current) return;
      setError(caught instanceof Error ? caught.message : "Unable to load batches.");
      if (!append) setBatches([]);
    } finally {
      if (requestId === batchRequestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch("/api/profile", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
          headers: { accept: "application/json" },
        });

        const payload = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          profile?: Partial<Profile>;
          data?: Partial<Profile>;
        };

        if (!response.ok || payload.success === false) return;

        const source = payload.profile || payload.data;
        if (!source) return;

        const name = firstText(source.name) || "PW MAX User";
        setProfile({
          name,
          mobile: firstText(source.mobile),
          avatarText: firstText(source.avatarText) || initials(name),
        });
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
      }
    })();

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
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
    };

    applyTheme();
    window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);

    if (themeMode !== "system") return;

    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [themeMode]);

  const chooseTheme = useCallback((mode: ThemeMode) => {
    setThemeMode(mode);
    setThemeMenuOpen(false);
  }, []);

  useEffect(() => {
    void loadBatches({ targetPage: 1, query: "", append: false });
    return () => batchControllerRef.current?.abort();
  }, [loadBatches]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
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
        const items = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.data) ? payload.data : [];
        setBanners(items.filter((item) => Boolean(firstText(item.url, item.imageUrl))));
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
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

  // Live search with a short debounce.
  useEffect(() => {
    if (!liveSearchReadyRef.current) {
      liveSearchReadyRef.current = true;
      return;
    }

    const query = queryInput.trim().replace(/\s+/g, " ");
    if (query === appliedQuery) return;

    const timer = window.setTimeout(() => {
      setAppliedQuery(query);
      void loadBatches({ targetPage: 1, query, append: false });
    }, 280);

    return () => window.clearTimeout(timer);
  }, [appliedQuery, loadBatches, queryInput]);

  const submitSearch = useCallback((event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const query = queryInput.trim();
    setAppliedQuery(query);
    void loadBatches({ targetPage: 1, query, append: false });
  }, [loadBatches, queryInput]);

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

  return (
    <div className="pwb-root pwb-page-enter" data-pw-version="batches-v15-current-subdomain">
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />
      <div className="pwb-shell">
        <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} logoUrl={logoUrl} />

        <div className="pwb-main-column">
          <header className="pwb-header">
            <div className="pwb-header-left">
              <button type="button" aria-label="Open menu" className="pwb-icon-button pwb-menu-button" onClick={() => setMenuOpen(true)}>
                {Icons.menu({ size: 20 })}
              </button>
              <button type="button" className="pwb-back" onClick={() => router.back()}>
                {Icons.left({ size: 18 })}<span>Back</span>
              </button>
            </div>

            <div className="pwb-header-right">
              <div className="pwb-theme-wrap" ref={themeMenuRef}>
                <button
                  type="button"
                  aria-label="Open theme menu"
                  title={`Theme: ${themeMode}`}
                  className="pwb-icon-button pwb-theme-button"
                  onClick={() => setThemeMenuOpen((value) => !value)}
                >
                  <span aria-hidden="true">
                    {themeMode === "system" ? "◐" : themeMode === "light" ? "☀" : "☾"}
                  </span>
                </button>

                {themeMenuOpen && (
                  <div className="pwb-theme-menu">
                    <button type="button" className={themeMode === "light" ? "active" : ""} onClick={() => chooseTheme("light")}>
                      <span>☀</span><b>Light</b>
                    </button>
                    <button type="button" className={themeMode === "dark" ? "active" : ""} onClick={() => chooseTheme("dark")}>
                      <span>☾</span><b>Dark</b>
                    </button>
                    <button type="button" className={themeMode === "system" ? "active" : ""} onClick={() => chooseTheme("system")}>
                      <span>▣</span><b>System</b>
                    </button>
                  </div>
                )}
              </div>

              <div
                className="pwb-static-profile"
                aria-label={`Current profile: ${profile.name}`}
                title={profile.mobile || profile.name}
              >
                <span className="pwb-greeting">{profile.name}</span>
                <span className="pwb-avatar" aria-hidden="true">
                  {profile.avatarText || initials(profile.name)}
                </span>
              </div>
            </div>
          </header>

          <main className="pwb-content">
            <section className="pwb-panel">
              <div className="pwb-panel-title-row">
                <h1 className="pwb-title">Batches</h1>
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
                {loading
                  ? Array.from({ length: 6 }, (_, index) => <BatchSkeleton key={index} />)
                  : batches.map((batch) => {
                      const id = batchIdOf(batch);
                      return (
                        <BatchCard
                          key={id}
                          batch={batch}
                          enrolled={enrolledIds.has(id)}
                          enrollmentBusy={enrollmentBusyIds.has(id)}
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
                    ) : appliedQuery ? (
                      <>Load 10 More Related Batches {Icons.right({ size: 15 })}</>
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
