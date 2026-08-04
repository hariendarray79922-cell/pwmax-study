"use client";

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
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
};

type Profile = {
  name: string;
  mobile: string;
  avatarText: string;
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

const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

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

  .pwm-xp {
    min-height: 30px;
    padding: 0 12px;
    border: 1px solid rgba(245, 158, 11, .28);
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(245, 158, 11, .10);
    color: #d97706;
    font-size: 11px;
    font-weight: 900;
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

  .pwm-skeleton-grid {
    margin-top: 22px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }

  .pwm-skeleton-card {
    padding: 14px;
    border: 1px solid var(--pwm-border);
    border-radius: 20px;
    background: var(--pwm-surface);
    box-shadow: 0 12px 32px rgba(37, 99, 235, .06);
  }

  .pwm-skeleton-line,
  .pwm-skeleton-image,
  .pwm-skeleton-button {
    position: relative;
    overflow: hidden;
    border-radius: 10px;
    background: color-mix(in srgb, var(--pwm-muted) 17%, transparent);
  }

  .pwm-skeleton-line::after,
  .pwm-skeleton-image::after,
  .pwm-skeleton-button::after {
    content: "";
    position: absolute;
    inset: 0;
    transform: translateX(-100%);
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--pwm-surface) 65%, transparent),
      transparent
    );
    animation: pwm-shimmer 1.1s infinite;
  }

  @keyframes pwm-shimmer {
    100% { transform: translateX(100%); }
  }

  .pwm-skeleton-line.title {
    width: 76%;
    height: 20px;
  }

  .pwm-skeleton-image {
    width: 100%;
    aspect-ratio: 16 / 8.8;
    margin-top: 14px;
    border-radius: 14px;
  }

  .pwm-skeleton-line.small {
    width: 58%;
    height: 12px;
    margin-top: 14px;
  }

  .pwm-skeleton-actions {
    margin-top: 14px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
  }

  .pwm-skeleton-button {
    height: 39px;
  }

  .pwm-empty {
    min-height: 330px;
    margin-top: 20px;
    display: grid;
    place-items: center;
    text-align: center;
    border: 1px solid #d8e5f6;
    border-radius: 18px;
    background:
      radial-gradient(circle at 50% 0%, rgba(37, 99, 235, .09), transparent 45%),
      linear-gradient(180deg, #fbfdff 0%, #f5f9ff 100%);
    padding: 28px;
  }

  .pwm-empty-card {
    width: min(100%, 430px);
    padding: 30px 24px;
    border: 1px solid #dbe7f6;
    border-radius: 20px;
    background: rgba(255, 255, 255, .92);
    box-shadow: 0 16px 42px rgba(37, 99, 235, .08);
  }

  .pwm-empty-icon {
    width: 66px;
    height: 66px;
    margin: 0 auto 16px;
    border-radius: 20px;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #eaf2ff, #dbeafe);
    color: #1d4ed8;
    box-shadow: 0 10px 25px rgba(37, 99, 235, .12);
  }

  .pwm-empty h2 {
    margin: 0;
    color: var(--pwm-text);
    font-size: 21px;
    font-weight: 950;
  }

  .pwm-empty p {
    max-width: 350px;
    margin: 9px auto 0;
    color: var(--pwm-muted);
    font-size: 13px;
    line-height: 20px;
  }

  .pwm-empty button {
    margin-top: 20px;
    min-width: 140px;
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

  .pwm-empty button:hover {
    transform: translateY(-1px);
    box-shadow: 0 15px 32px rgba(37, 99, 235, .26);
  }

  html[data-pw-theme="dark"] .pwm-empty {
    border-color: #2b3a52;
    background:
      radial-gradient(circle at 50% 0%, rgba(59, 130, 246, .14), transparent 45%),
      linear-gradient(180deg, #101827 0%, #0f172a 100%);
  }

  html[data-pw-theme="dark"] .pwm-empty-card {
    border-color: #2b3a52;
    background: rgba(17, 24, 39, .92);
  }

  .pwm-overlay {
    display: none;
  }

  @media (max-width: 1000px) {
    .pwm-grid,
    .pwm-skeleton-grid {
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

    .pwm-grid,
    .pwm-skeleton-grid {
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

export default function MyBatchesPage() {
  const router = useRouter();

  const [menuOpen, setMenuOpen] = useState(false);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [ready, setReady] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const [profile, setProfile] = useState<Profile>({
    name: "PW MAX User",
    mobile: "",
    avatarText: "PW",
  });
  const [profileOpen, setProfileOpen] = useState(false);

  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(() => {
    setBatches(readEnrolledBatches());
    setReady(true);
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("storage", refresh);

    return () => {
      window.removeEventListener("storage", refresh);
    };
  }, [refresh]);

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
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    };

    applyTheme();

    if (themeMode !== "system") return;

    media.addEventListener("change", applyTheme);

    return () => {
      media.removeEventListener("change", applyTheme);
    };
  }, [themeMode]);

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
    if (!profileOpen) return;

    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && profileMenuRef.current?.contains(target)) return;
      setProfileOpen(false);
    };

    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileOpen(false);
    };

    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [profileOpen]);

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
    <div className="pwm-root" data-pw-version="mybatches-reference-final">
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />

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
                router.push("/study/contact");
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
              <div className="pwm-xp" aria-label="Experience points">
                <span aria-hidden="true">★</span>
                <span>0 XP</span>
              </div>

              <div className="pwm-theme-wrap" ref={themeMenuRef}>
                <button
                  type="button"
                  className="pwm-icon-button"
                  aria-label="Open theme menu"
                  title={`Theme: ${themeMode}`}
                  onClick={() => {
                    setProfileOpen(false);
                    setThemeMenuOpen((value) => !value);
                  }}
                >
                  {themeMode === "light"
                    ? "☀"
                    : themeMode === "dark"
                      ? "☾"
                      : "◐"}
                </button>

                {themeMenuOpen && (
                  <div className="pwm-theme-menu">
                    <button
                      type="button"
                      className={themeMode === "light" ? "active" : ""}
                      onClick={() => chooseTheme("light")}
                    >
                      <span>☀</span>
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
                      <span>◐</span>
                      <b>System</b>
                    </button>
                  </div>
                )}
              </div>

              <div className="pwm-profile-static">
                <span className="pwm-profile-name-header">
                  {profile.name}
                </span>

                <div className="pwm-profile-wrap" ref={profileMenuRef}>
                  <button
                    type="button"
                    className="pwm-avatar"
                    aria-label="Open profile"
                    onClick={() => {
                      setThemeMenuOpen(false);
                      setProfileOpen((value) => !value);
                    }}
                  >
                    {profile.avatarText || initials(profile.name)}
                  </button>

                  {profileOpen && (
                    <div className="pwm-profile-popover">
                      <div className="pwm-profile-name">
                        {profile.name}
                      </div>
                      <div className="pwm-profile-mobile">
                        {profile.mobile || "PW MAX Student"}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          <section className="pwm-content">
            <div className="pwm-panel">
              <div className="pwm-title-row">
                <h1 className="pwm-title">My Batches</h1>
              </div>

              {!ready ? (
                <div className="pwm-skeleton-grid" aria-label="Loading batches">
                  {[0, 1, 2].map((item) => (
                    <div className="pwm-skeleton-card" key={item}>
                      <div className="pwm-skeleton-line title" />
                      <div className="pwm-skeleton-image" />
                      <div className="pwm-skeleton-line small" />
                      <div className="pwm-skeleton-actions">
                        <div className="pwm-skeleton-button" />
                        <div className="pwm-skeleton-button" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : batches.length > 0 ? (
                <div className="pwm-grid">
                  {batches.map((batch) => {
                    const id = batchIdOf(batch);
                    const title = batchNameOf(batch);
                    const image = batchImageOf(batch);
                    const subtitle =
                      batchSubtitleOf(batch) || "Your enrolled batch";

                    return (
                      <article key={id} className="pwm-card">
                        <h2 className="pwm-card-title">{title}</h2>

                        <div className="pwm-image-wrap">
                          {image ? (
                            <img
                              src={image}
                              alt={title}
                              className="pwm-image"
                              loading="lazy"
                            />
                          ) : (
                            <div className="pwm-fallback">
                              {initials(title)}
                            </div>
                          )}
                        </div>

                        <p className="pwm-subtitle">{subtitle}</p>

                        <div className="pwm-actions">
                          <button
                            type="button"
                            className="pwm-study"
                            onClick={() => openBatch(batch)}
                          >
                            Study
                          </button>

                          <button
                            type="button"
                            className="pwm-unenroll"
                            onClick={() => unenroll(batch)}
                          >
                            Unenroll
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="pwm-empty">
                  <div className="pwm-empty-card">
                    <div className="pwm-empty-icon">
                      {Icons.cap({ size: 30 })}
                    </div>

                    <h2>You are not enrolled in any batches yet.</h2>

                    <p>
                      Enroll from the Batches page and your selected batch will appear here.
                    </p>

                    <button
                      type="button"
                      onClick={() => router.push("/study/batches")}
                    >
                      View Batches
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
