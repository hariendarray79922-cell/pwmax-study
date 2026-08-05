"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type DataRecord = Record<string, any>;
type TabKey = "description" | "classes" | "tests" | "infinity";
type ThemeMode = "system" | "light" | "dark";

type Profile = {
  name: string;
  mobile: string;
  avatarText: string;
};

const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";
const TELEGRAM_URL = "https://t.me/pwmax";
const THEME_KEY = "pwmax:theme";
const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const SELECTED_BATCH_SUMMARY_KEY = "pwmax:selected-batch-summary";

const CSS = String.raw`
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; scroll-behavior: auto; }
  body {
    background: var(--pbd-bg);
    color: var(--pbd-text);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  button, input { font: inherit; }
  button { cursor: pointer; }
  a { color: inherit; text-decoration: none; }
  img { display: block; max-width: 100%; }

  :root {
    --pbd-bg: #f7f9fd;
    --pbd-surface: #ffffff;
    --pbd-soft: #f8fafc;
    --pbd-border: #dbe4f0;
    --pbd-text: #0f172a;
    --pbd-muted: #64748b;
    --pbd-blue: #2563eb;
    --pbd-blue-strong: #1d4ed8;
    --pbd-purple: #705cff;
    --pbd-shadow: 0 8px 24px rgba(15, 23, 42, .07);
  }

  html[data-pw-theme="dark"] {
    --pbd-bg: #07101f;
    --pbd-surface: #0f1a2b;
    --pbd-soft: #152238;
    --pbd-border: #263a57;
    --pbd-text: #f8fafc;
    --pbd-muted: #9fb0c7;
    --pbd-blue: #60a5fa;
    --pbd-blue-strong: #3b82f6;
    --pbd-purple: #8273ff;
    --pbd-shadow: 0 12px 30px rgba(0, 0, 0, .28);
  }

  .pbd-root {
    min-height: 100vh;
    background:
      radial-gradient(circle at 92% 3%, rgba(112, 92, 255, .08), transparent 24%),
      var(--pbd-bg);
    color: var(--pbd-text);
  }

  .pbd-shell { min-height: 100vh; display: flex; }

  .pbd-overlay {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 80;
    border: 0;
    background: rgba(15, 23, 42, .45);
  }

  .pbd-sidebar {
    width: 256px;
    min-width: 256px;
    height: 100vh;
    position: sticky;
    top: 0;
    z-index: 90;
    display: flex;
    flex-direction: column;
    background: var(--pbd-surface);
    border-right: 1px solid var(--pbd-border);
  }

  .pbd-brand {
    height: 74px;
    min-height: 74px;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 0 22px;
    border-bottom: 1px solid var(--pbd-border);
  }

  .pbd-logo-wrap {
    width: 40px;
    height: 40px;
    min-width: 40px;
    overflow: hidden;
    display: grid;
    place-items: center;
    border-radius: 999px;
    background: #eff6ff;
  }

  .pbd-logo { width: 40px !important; height: 40px !important; object-fit: cover; }
  .pbd-brand-name { font-size: 16px; font-weight: 850; letter-spacing: .02em; }
  .pbd-brand-cap { margin-left: auto; color: var(--pbd-blue); display: grid; place-items: center; }

  .pbd-nav {
    min-height: 0;
    flex: 1;
    padding: 16px 8px;
    overflow-y: auto;
  }

  .pbd-nav-link {
    min-height: 46px;
    margin-bottom: 4px;
    padding: 0 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    border-radius: 8px;
    color: var(--pbd-text);
    font-size: 14px;
    font-weight: 600;
    transition: background .12s ease, color .12s ease, transform .12s ease;
  }

  .pbd-nav-link:hover { background: color-mix(in srgb, var(--pbd-blue) 9%, transparent); }
  .pbd-nav-link:active { transform: scale(.985); }
  .pbd-nav-link.active {
    color: #ffffff;
    background: linear-gradient(100deg, #2563eb, #1d4ed8);
    box-shadow: 0 10px 24px rgba(37, 99, 235, .20);
  }

  .pbd-nav-icon { width: 20px; min-width: 20px; display: grid; place-items: center; }

  .pbd-main-column { min-width: 0; flex: 1; }

  .pbd-header {
    height: 58px;
    position: sticky;
    top: 0;
    z-index: 70;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 18px;
    border-bottom: 1px solid var(--pbd-border);
    background: color-mix(in srgb, var(--pbd-surface) 94%, transparent);
    box-shadow: 0 1px 4px rgba(15, 23, 42, .05);
    backdrop-filter: blur(12px);
  }

  .pbd-header-left,
  .pbd-header-right {
    display: flex;
    align-items: center;
  }

  .pbd-header-left { gap: 4px; }
  .pbd-header-right { gap: 10px; position: relative; }

  .pbd-icon-button,
  .pbd-back {
    height: 36px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--pbd-text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .pbd-icon-button { width: 36px; }
  .pbd-back { gap: 5px; padding: 0 8px; font-size: 13px; font-weight: 600; }
  .pbd-icon-button:hover,
  .pbd-back:hover { background: var(--pbd-soft); }

  .pbd-menu-button { display: none; }
  .pbd-greeting {
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 600;
  }

  .pbd-avatar {
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 999px;
    background: var(--pbd-soft);
    color: var(--pbd-text);
    font-size: 11px;
    font-weight: 800;
  }

  .pbd-popover {
    width: 230px;
    padding: 13px;
    position: absolute;
    right: 0;
    top: 44px;
    z-index: 120;
    border: 1px solid var(--pbd-border);
    border-radius: 13px;
    background: var(--pbd-surface);
    box-shadow: 0 18px 44px rgba(15, 23, 42, .20);
  }

  .pbd-popover-name { font-size: 14px; font-weight: 800; }
  .pbd-popover-mobile { margin-top: 4px; color: var(--pbd-muted); font-size: 12px; }
  .pbd-logout {
    width: 100%;
    height: 36px;
    margin-top: 12px;
    border: 0;
    border-radius: 8px;
    background: #fff1f2;
    color: #be123c;
    font-size: 12px;
    font-weight: 750;
  }

  .pbd-theme-wrap { position: relative; }
  .pbd-theme-menu { width: 176px; padding: 6px; }
  .pbd-theme-menu button {
    width: 100%;
    min-height: 38px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 9px;
    background: transparent;
    color: var(--pbd-text);
    text-align: left;
    font-size: 12px;
    font-weight: 700;
  }
  .pbd-theme-menu button:hover,
  .pbd-theme-menu button.active {
    background: color-mix(in srgb, var(--pbd-blue) 12%, transparent);
    color: var(--pbd-blue);
  }

  .pbd-content {
    width: 100%;
    max-width: 1240px;
    margin: 0 auto;
    padding: 20px 18px 34px;
  }

  .pbd-hero {
    overflow: hidden;
    border: 1px solid var(--pbd-border);
    border-radius: 20px 20px 0 0;
    background: var(--pbd-surface);
    box-shadow: var(--pbd-shadow);
  }

  .pbd-hero-head {
    min-height: 86px;
    position: relative;
    overflow: hidden;
    padding: 24px 22px;
    display: flex;
    align-items: center;
    background:
      linear-gradient(110deg, rgba(112, 92, 255, .98), rgba(116, 94, 255, .94)),
      var(--pbd-purple);
    color: #ffffff;
  }

  .pbd-hero-head::before,
  .pbd-hero-head::after {
    content: "";
    position: absolute;
    border-radius: 18px;
    background: rgba(255, 255, 255, .11);
  }

  .pbd-hero-head::before {
    width: 76px;
    height: 70px;
    right: 32px;
    top: 18px;
  }

  .pbd-hero-head::after {
    width: 78px;
    height: 70px;
    right: -6px;
    top: -16px;
  }

  .pbd-hero-title {
    margin: 0;
    position: relative;
    z-index: 2;
    font-size: 24px;
    line-height: 1.25;
    font-weight: 900;
    letter-spacing: -.45px;
  }

  .pbd-tab-bar {
    min-height: 42px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 0 16px 0 12px;
    background: var(--pbd-surface);
    border-top: 1px solid rgba(255,255,255,.12);
  }

  .pbd-tabs {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
  }

  .pbd-tab {
    height: 42px;
    padding: 0 10px;
    position: relative;
    border: 0;
    background: transparent;
    color: var(--pbd-text);
    white-space: nowrap;
    font-size: 12px;
    font-weight: 750;
  }

  .pbd-tab::after {
    content: "";
    height: 3px;
    position: absolute;
    left: 7px;
    right: 7px;
    bottom: 0;
    border-radius: 999px 999px 0 0;
    background: transparent;
  }

  .pbd-tab:hover { color: var(--pbd-purple); }
  .pbd-tab.active { color: var(--pbd-purple); }
  .pbd-tab.active::after { background: var(--pbd-purple); }

  .pbd-hero-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .pbd-outline-button {
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--pbd-border);
    border-radius: 7px;
    background: var(--pbd-surface);
    color: var(--pbd-text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 750;
  }

  .pbd-outline-button:hover { background: var(--pbd-soft); }

  .pbd-panel {
    margin-top: 22px;
    padding: 22px;
    border: 1px solid var(--pbd-border);
    border-radius: 10px;
    background: var(--pbd-surface);
    box-shadow: var(--pbd-shadow);
  }

  .pbd-panel-title {
    margin: 0 0 16px;
    font-size: 20px;
    line-height: 1.3;
    font-weight: 900;
    letter-spacing: -.3px;
  }

  .pbd-description-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 352px;
    gap: 22px;
    align-items: start;
  }

  .pbd-includes-card,
  .pbd-batch-card {
    border: 1px solid var(--pbd-border);
    border-radius: 10px;
    background: var(--pbd-surface);
    box-shadow: var(--pbd-shadow);
  }

  .pbd-includes-card { padding: 22px; }
  .pbd-includes-title { margin: 0 0 16px; font-size: 19px; font-weight: 900; }

  .pbd-detail-list { display: grid; gap: 12px; }
  .pbd-detail-row {
    min-width: 0;
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 12px;
    align-items: start;
  }

  .pbd-detail-icon {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 999px;
    background: var(--pbd-soft);
    color: #f59e0b;
    font-size: 14px;
  }

  .pbd-detail-copy {
    min-width: 0;
    color: var(--pbd-text);
    font-size: 13px;
    line-height: 1.6;
  }

  .pbd-detail-copy b { font-weight: 850; }
  .pbd-long-description {
    margin-top: 18px;
    padding-top: 16px;
    border-top: 1px solid var(--pbd-border);
    color: var(--pbd-muted);
    font-size: 13px;
    line-height: 1.7;
    white-space: pre-line;
  }

  .pbd-batch-card { overflow: hidden; }
  .pbd-batch-image-wrap {
    width: 100%;
    aspect-ratio: 16 / 8;
    overflow: hidden;
    background: var(--pbd-soft);
  }

  .pbd-batch-image { width: 100% !important; height: 100% !important; object-fit: cover; }
  .pbd-image-fallback {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #dcfce7, #d1fae5, #ccfbf1);
    color: #166534;
    font-size: 28px;
    font-weight: 900;
  }

  .pbd-batch-card-body { padding: 14px; }
  .pbd-batch-subtitle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .pbd-batch-subtitle { color: var(--pbd-muted); font-size: 12px; }
  .pbd-language {
    flex: 0 0 auto;
    padding: 3px 7px;
    border: 1px solid #fbcfe8;
    border-radius: 5px;
    background: #fdf2f8;
    color: #db2777;
    font-size: 10px;
    font-weight: 700;
  }

  .pbd-enroll-note {
    margin-top: 13px;
    padding: 12px;
    border-radius: 8px;
    background: #ecfdf3;
    color: #0f5132;
    font-size: 12px;
  }

  .pbd-primary-button {
    width: 100%;
    height: 38px;
    margin-top: 14px;
    padding: 0 14px;
    border: 0;
    border-radius: 7px;
    background: #0f172a;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 850;
  }

  .pbd-primary-button:hover { background: #172554; }
  .pbd-primary-button.enrolled { background: #15803d; }

  .pbd-loading,
  .pbd-empty,
  .pbd-error {
    min-height: 190px;
    display: grid;
    place-items: center;
    padding: 22px;
    border: 1px dashed var(--pbd-border);
    border-radius: 10px;
    background: var(--pbd-soft);
    text-align: center;
    color: var(--pbd-muted);
    font-size: 13px;
  }

  .pbd-error { color: #be123c; background: #fff1f2; border-color: #fecdd3; }

  .pbd-spinner {
    width: 24px;
    height: 24px;
    margin: 0 auto 10px;
    border: 3px solid color-mix(in srgb, var(--pbd-blue) 22%, transparent);
    border-top-color: var(--pbd-blue);
    border-radius: 999px;
    animation: pbd-spin .75s linear infinite;
  }

  @keyframes pbd-spin { to { transform: rotate(360deg); } }

  .pbd-class-row {
    display: flex;
    gap: 14px;
    overflow-x: auto;
    padding: 2px 0 12px;
  }

  .pbd-class-card {
    width: 220px;
    min-width: 220px;
    overflow: hidden;
    border: 1px solid var(--pbd-border);
    border-radius: 9px;
    background: var(--pbd-surface);
    box-shadow: 0 4px 14px rgba(15, 23, 42, .06);
  }

  .pbd-class-media {
    height: 110px;
    position: relative;
    overflow: hidden;
    background: linear-gradient(135deg, #eef2f7, #e2e8f0);
  }

  .pbd-class-media img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover;
    object-position: center top;
  }

  .pbd-class-fallback {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    color: #334155;
    font-size: 28px;
    font-weight: 900;
  }

  .pbd-teacher-strip {
    min-height: 27px;
    margin-top: -27px;
    position: relative;
    z-index: 2;
    padding: 6px 8px;
    background: rgba(8, 15, 28, .96);
    color: #ffffff;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: center;
    font-size: 11px;
    font-weight: 800;
  }

  .pbd-class-body { padding: 9px; }
  .pbd-class-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--pbd-border);
  }

  .pbd-status {
    padding: 4px 7px;
    border-radius: 5px;
    color: #ffffff;
    font-size: 9px;
    font-weight: 850;
    text-transform: uppercase;
  }

  .pbd-status.live { background: #ef4444; }
  .pbd-status.upcoming { background: #9333ea; }
  .pbd-status.ended { background: #10b981; }
  .pbd-status.other { background: #64748b; }

  .pbd-class-time { color: var(--pbd-muted); font-size: 10px; white-space: nowrap; }
  .pbd-class-title {
    min-height: 33px;
    margin-top: 8px;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    color: var(--pbd-text);
    font-size: 11px;
    line-height: 15px;
    font-weight: 800;
  }

  .pbd-subjects-title { margin: 24px 0 14px; font-size: 21px; font-weight: 900; }
  .pbd-subject-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
  }

  .pbd-subject-card {
    min-width: 0;
    min-height: 70px;
    padding: 13px 15px;
    border: 1px solid var(--pbd-border);
    border-radius: 8px;
    background: var(--pbd-surface);
    display: flex;
    align-items: center;
    gap: 13px;
    box-shadow: 0 3px 10px rgba(15, 23, 42, .05);
  }

  .pbd-subject-icon {
    width: 34px;
    height: 34px;
    min-width: 34px;
    display: grid;
    place-items: center;
    border-radius: 9px;
    background: color-mix(in srgb, var(--pbd-blue) 9%, transparent);
    color: var(--pbd-blue);
    font-size: 18px;
  }

  .pbd-subject-copy { min-width: 0; }
  .pbd-subject-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 850;
  }
  .pbd-subject-count { margin-top: 3px; color: var(--pbd-muted); font-size: 10px; }

  .pbd-test-filters {
    margin-bottom: 18px;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .pbd-filter-chip {
    height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 5px;
    background: #0f172a;
    color: #ffffff;
    font-size: 11px;
    font-weight: 800;
  }

  .pbd-test-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }

  .pbd-test-card {
    padding: 18px;
    border: 1px solid var(--pbd-border);
    border-radius: 8px;
    background: var(--pbd-surface);
  }

  .pbd-test-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .pbd-test-name { font-size: 15px; line-height: 20px; font-weight: 900; }
  .pbd-test-state {
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--pbd-soft);
    color: var(--pbd-muted);
    font-size: 9px;
    font-weight: 800;
  }

  .pbd-test-info { margin-top: 10px; display: grid; gap: 7px; color: var(--pbd-muted); font-size: 11px; }
  .pbd-test-actions {
    margin-top: 16px;
    padding-top: 14px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    border-top: 1px solid var(--pbd-border);
  }

  .pbd-test-action {
    height: 36px;
    border: 1px solid var(--pbd-border);
    border-radius: 5px;
    background: var(--pbd-surface);
    color: var(--pbd-text);
    font-size: 11px;
    font-weight: 800;
  }

  .pbd-test-action.primary {
    border-color: #0f172a;
    background: #0f172a;
    color: #ffffff;
  }

  .pbd-infinity-card {
    min-height: 74px;
    padding: 14px;
    border: 1px solid var(--pbd-border);
    border-radius: 8px;
    background: var(--pbd-soft);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .pbd-infinity-label { color: var(--pbd-muted); font-size: 10px; }
  .pbd-infinity-name { margin-top: 5px; font-size: 15px; font-weight: 900; }
  .pbd-open-small {
    height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 7px;
    background: #0f172a;
    color: #ffffff;
    font-size: 11px;
    font-weight: 800;
  }

  .pbd-toast {
    max-width: min(420px, calc(100vw - 28px));
    position: fixed;
    right: 18px;
    top: 76px;
    z-index: 200;
    padding: 12px 14px;
    border-radius: 10px;
    background: #0f172a;
    color: #ffffff;
    box-shadow: 0 16px 40px rgba(15, 23, 42, .28);
    font-size: 12px;
    line-height: 1.5;
  }

  .pbd-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 180;
    padding: 18px;
    display: grid;
    place-items: center;
    background: rgba(15, 23, 42, .50);
  }

  .pbd-modal {
    width: min(560px, 100%);
    max-height: min(620px, calc(100vh - 36px));
    overflow: auto;
    padding: 18px;
    border: 1px solid var(--pbd-border);
    border-radius: 14px;
    background: var(--pbd-surface);
    box-shadow: 0 24px 70px rgba(15, 23, 42, .30);
  }

  .pbd-modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .pbd-modal-title { margin: 0; font-size: 18px; font-weight: 900; }
  .pbd-close {
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 8px;
    background: var(--pbd-soft);
    color: var(--pbd-text);
  }

  .pbd-announcement-list { margin-top: 15px; display: grid; gap: 10px; }
  .pbd-announcement-item {
    padding: 12px;
    border: 1px solid var(--pbd-border);
    border-radius: 9px;
    background: var(--pbd-soft);
  }
  .pbd-announcement-title { font-size: 13px; font-weight: 850; }
  .pbd-announcement-copy { margin-top: 5px; color: var(--pbd-muted); font-size: 12px; line-height: 1.6; }

  html[data-pw-theme="dark"] .pbd-language {
    border-color: #71304e;
    background: #32172a;
    color: #f9a8d4;
  }

  html[data-pw-theme="dark"] .pbd-enroll-note {
    background: #0f3026;
    color: #bbf7d0;
  }

  html[data-pw-theme="dark"] .pbd-error {
    background: #3a1420;
    border-color: #7f1d1d;
    color: #fecdd3;
  }

  @media (max-width: 1050px) {
    .pbd-description-grid { grid-template-columns: minmax(0, 1fr) 310px; }
    .pbd-subject-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .pbd-test-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }

  @media (max-width: 900px) {
    .pbd-overlay.open { display: block; }
    .pbd-sidebar {
      position: fixed;
      left: 0;
      top: 0;
      transform: translateX(-105%);
      transition: transform .18s ease;
    }
    .pbd-sidebar.open { transform: translateX(0); }
    .pbd-menu-button { display: inline-flex; }
    .pbd-header { padding: 0 10px; }
    .pbd-greeting { display: none; }
    .pbd-content { padding: 14px 12px 28px; }
    .pbd-description-grid { grid-template-columns: 1fr; }
  }

  @media (max-width: 700px) {
    .pbd-hero { border-radius: 14px 14px 0 0; }
    .pbd-hero-head { min-height: 76px; padding: 20px 16px; }
    .pbd-hero-title { font-size: 20px; }
    .pbd-tab-bar {
      align-items: stretch;
      flex-direction: column;
      padding: 0;
      gap: 0;
    }
    .pbd-tabs { padding: 0 8px; }
    .pbd-hero-actions { padding: 9px 10px; border-top: 1px solid var(--pbd-border); }
    .pbd-panel { margin-top: 14px; padding: 15px 12px; }
    .pbd-includes-card { padding: 16px 13px; }
    .pbd-subject-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .pbd-test-grid { grid-template-columns: 1fr; }
  }

  @media (max-width: 480px) {
    .pbd-outline-button { padding: 0 9px; }
    .pbd-outline-button span { display: none; }
    .pbd-subject-grid { grid-template-columns: 1fr; }
    .pbd-class-card { width: 204px; min-width: 204px; }
  }
`;

function SvgIcon({
  children,
  size = 19,
}: {
  children: ReactNode;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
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
  book: () => (
    <SvgIcon>
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </SvgIcon>
  ),
  batches: () => (
    <SvgIcon>
      <path d="M2 3h20" />
      <path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" />
      <path d="m7 21 5-5 5 5" />
    </SvgIcon>
  ),
  cap: () => (
    <SvgIcon>
      <path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z" />
      <path d="M22 10v6" />
      <path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" />
    </SvgIcon>
  ),
  send: () => (
    <SvgIcon>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </SvgIcon>
  ),
  heart: () => (
    <SvgIcon>
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.3l7.8-7.8 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    </SvgIcon>
  ),
  clipboard: () => (
    <SvgIcon>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4.5V3h6v1.5M9 11l2 2 4-4" />
    </SvgIcon>
  ),
  contact: () => (
    <SvgIcon>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M9 5V3h6v2M8 16c.7-1.5 2-2.3 4-2.3s3.3.8 4 2.3" />
      <circle cx="12" cy="10" r="2" />
    </SvgIcon>
  ),
  menu: () => (
    <SvgIcon size={21}>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </SvgIcon>
  ),
  left: () => (
    <SvgIcon size={18}>
      <path d="m15 18-6-6 6-6" />
    </SvgIcon>
  ),
  moon: () => (
    <SvgIcon size={18}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </SvgIcon>
  ),
  share: () => (
    <SvgIcon size={16}>
      <path d="M18 8a3 3 0 1 0-2.8-4" />
      <path d="M6 14a3 3 0 1 0 0 6 3 3 0 0 0 2.8-4" />
      <path d="m8.7 15.5 6.6-4M8.7 8.5l6.6 4" />
      <circle cx="6" cy="7" r="3" />
    </SvgIcon>
  ),
  bell: () => (
    <SvgIcon size={16}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </SvgIcon>
  ),
  close: () => (
    <SvgIcon size={18}>
      <path d="m6 6 12 12M18 6 6 18" />
    </SvgIcon>
  ),
};

const NAV_ITEMS = [
  { href: "/study", label: "Study", icon: Icons.book },
  { href: "/study/batches", label: "Batches", icon: Icons.batches, active: true },
  { href: "/study/mybatches", label: "My Batches", icon: Icons.cap },
  { href: TELEGRAM_URL, label: "Join Telegram", icon: Icons.send, external: true },
  { href: "/study/donate-batch", label: "Donate Batch", icon: Icons.heart },
  { href: "/study/test-series", label: "Test Series", icon: Icons.clipboard },
  { href: "/contact", label: "Contact Us", icon: Icons.contact },
];

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "description", label: "📘 Description" },
  { key: "classes", label: "🎁 All Classes" },
  { key: "tests", label: "📝 Tests" },
  { key: "infinity", label: "♾️ Infinity Learning" },
];

function textOf(...values: any[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function listOf(payload: any): DataRecord[] {
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload)) return payload;
  return [];
}

function objectOf(payload: any): DataRecord {
  const value =
    payload?.item ||
    payload?.batch ||
    payload?.data?.data ||
    payload?.data ||
    payload ||
    {};
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function safeDate(value: any): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : null;
}

function dateLabel(value: any): string {
  const date = safeDate(value);
  if (!date) return textOf(value) || "Not announced";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function timeLabel(value: any): string {
  const date = safeDate(value);
  if (!date) return textOf(value) || "--:--";
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function localDateKey(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function stripHtml(value: any): string {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

function batchName(batch: DataRecord | null): string {
  return textOf(
    batch?.name,
    batch?.title,
    batch?.batchName,
    batch?.batch_name
  ) || "Selected Batch";
}

function batchImage(batch: DataRecord | null): string {
  return textOf(
    batch?.image_url,
    batch?.imageUrl,
    batch?.image,
    batch?.thumbnailUrl,
    batch?.thumbnail,
    batch?.bannerUrl,
    batch?.banner
  );
}

function batchLanguage(batch: DataRecord | null): string {
  return textOf(batch?.language, batch?.lang) || "Hinglish";
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "PW"
  );
}

function classStatus(item: DataRecord): "live" | "upcoming" | "ended" | "other" {
  const raw = textOf(item.status, item.tag, item.state, item.classStatus).toLowerCase();
  const now = Date.now();
  const start = safeDate(item.startTime || item.start_time || item.date)?.getTime() || 0;
  const end = safeDate(item.endTime || item.end_time)?.getTime() || 0;

  if (raw.includes("live") || raw.includes("ongoing")) return "live";
  if (raw.includes("upcoming") || raw.includes("scheduled") || (start && start > now)) {
    return "upcoming";
  }
  if (
    raw.includes("ended") ||
    raw.includes("completed") ||
    raw.includes("past") ||
    (end && end < now) ||
    (start && start < now)
  ) {
    return "ended";
  }
  return "other";
}

function teacherName(item: DataRecord): string {
  return textOf(
    item.teacherName,
    item.facultyName,
    item.teacher?.name,
    item.teacherDetails?.name,
    item.faculty?.name,
    item.facultyDetails?.name
  ) || "PW Faculty";
}

function teacherImage(item: DataRecord): string {
  const direct = textOf(
    item.teacherImageUrl,
    item.teacherImage,
    item.facultyImageUrl,
    item.facultyImage,
    item.teacher?.imageUrl,
    item.teacher?.image,
    item.teacherDetails?.imageUrl
  );
  if (direct) return direct;
  return `/api/teacher-avatar?name=${encodeURIComponent(teacherName(item))}&id=${encodeURIComponent(
    textOf(item.teacherId, item.facultyId, item.teacher?._id)
  )}`;
}

function classTitle(item: DataRecord): string {
  return (
    textOf(
      item.title,
      item.topic,
      item.name,
      item.subjectName,
      item.subject?.name
    ) || "Scheduled Class"
  );
}

function subjectName(item: DataRecord): string {
  return (
    textOf(
      typeof item.subject === "string" ? item.subject : "",
      item.name,
      item.title,
      item.subjectName,
      item.subject?.name
    ) || "Subject"
  );
}

function subjectCount(item: DataRecord): number {
  const value = Number(
    item.tagCount ||
      item.chapterCount ||
      item.chapters ||
      item.topicCount ||
      item.count ||
      0
  );
  return Number.isFinite(value) ? value : 0;
}

function parseStored(raw: string | null): DataRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object");
  } catch {
    return [];
  }
}

async function fetchJson(path: string, signal?: AbortSignal): Promise<any> {
  const response = await fetch(path, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    signal,
    headers: {
      accept: "application/json",
      "x-pwmax-client": "batch-detail-tabwise-v1",
    },
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      textOf(payload?.message, payload?.error) || `Request failed (${response.status})`
    );
  }

  return payload;
}

function Sidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <>
      <button
        type="button"
        aria-label="Close menu"
        className={`pbd-overlay ${open ? "open" : ""}`}
        onClick={onClose}
      />
      <aside className={`pbd-sidebar ${open ? "open" : ""}`}>
        <div className="pbd-brand">
          <div className="pbd-logo-wrap">
            <img className="pbd-logo" src={LOGO_URL} alt="PW MAX" />
          </div>
          <span className="pbd-brand-name">PW MAX</span>
          <span className="pbd-brand-cap">
            <Icons.cap />
          </span>
        </div>

        <nav className="pbd-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;

            if (item.external) {
              return (
                <a
                  key={item.href}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pbd-nav-link"
                  onClick={onClose}
                >
                  <span className="pbd-nav-icon">
                    <Icon />
                  </span>
                  <span>{item.label}</span>
                </a>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                scroll={false}
                className={`pbd-nav-link ${item.active ? "active" : ""}`}
                onClick={onClose}
              >
                <span className="pbd-nav-icon">
                  <Icon />
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}

function Shell({
  children,
  profile,
}: {
  children: ReactNode;
  profile: Profile;
}) {
  const router = useRouter();
  const [sideOpen, setSideOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [themeOpen, setThemeOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const themeRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const applyTheme = useCallback((mode: ThemeMode) => {
    const dark =
      mode === "dark" ||
      (mode === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);

    document.documentElement.dataset.pwTheme = dark ? "dark" : "light";
  }, []);

  useEffect(() => {
    const saved = (localStorage.getItem(THEME_KEY) || "system") as ThemeMode;
    setTheme(saved);
    applyTheme(saved);

    [
      "/study",
      "/study/batches",
      "/study/mybatches",
      "/study/donate-batch",
      "/study/test-series",
      "/contact",
    ].forEach((href) => router.prefetch(href));
  }, [applyTheme, router]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (themeOpen && themeRef.current && !themeRef.current.contains(target)) {
        setThemeOpen(false);
      }
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [profileOpen, themeOpen]);

  function chooseTheme(mode: ThemeMode) {
    setTheme(mode);
    localStorage.setItem(THEME_KEY, mode);
    applyTheme(mode);
    setThemeOpen(false);
  }

  async function logout() {
    await fetch("/api/auth/logout?next=/auth?next=/study", {
      credentials: "include",
      cache: "no-store",
      redirect: "manual",
    }).catch(() => undefined);

    router.replace("/auth?next=/study", { scroll: false });
  }

  return (
    <div className="pbd-root" data-pw-version="batch-detail-tabwise-type-build-fixed-final">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <div className="pbd-shell">
        <Sidebar open={sideOpen} onClose={() => setSideOpen(false)} />

        <div className="pbd-main-column">
          <header className="pbd-header">
            <div className="pbd-header-left">
              <button
                type="button"
                className="pbd-icon-button pbd-menu-button"
                aria-label="Open menu"
                onClick={() => setSideOpen(true)}
              >
                <Icons.menu />
              </button>

              <button
                type="button"
                className="pbd-back"
                onPointerEnter={() => router.prefetch("/study/batches")}
                onFocus={() => router.prefetch("/study/batches")}
                onClick={() => router.push("/study/batches", { scroll: false })}
              >
                <Icons.left />
                Back
              </button>
            </div>

            <div className="pbd-header-right">
              <div className="pbd-theme-wrap" ref={themeRef}>
                <button
                  type="button"
                  className="pbd-icon-button"
                  aria-label="Theme"
                  onClick={() => {
                    setThemeOpen((value) => !value);
                    setProfileOpen(false);
                  }}
                >
                  <Icons.moon />
                </button>

                {themeOpen ? (
                  <div className="pbd-popover pbd-theme-menu">
                    {(["system", "light", "dark"] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={theme === mode ? "active" : ""}
                        onClick={() => chooseTheme(mode)}
                      >
                        <span>{mode === "system" ? "⚙️" : mode === "light" ? "☀️" : "🌙"}</span>
                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <span className="pbd-greeting">{profile.name}</span>

              <div ref={profileRef}>
                <button
                  type="button"
                  className="pbd-avatar"
                  onClick={() => {
                    setProfileOpen((value) => !value);
                    setThemeOpen(false);
                  }}
                >
                  {profile.avatarText}
                </button>

                {profileOpen ? (
                  <div className="pbd-popover">
                    <div className="pbd-popover-name">{profile.name}</div>
                    <div className="pbd-popover-mobile">
                      {profile.mobile || "PW MAX Student"}
                    </div>
                    <button type="button" className="pbd-logout" onClick={logout}>
                      Log out
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          {children}
        </div>
      </div>
    </div>
  );
}

function LoadingBox({ label }: { label: string }) {
  return (
    <div className="pbd-loading">
      <div>
        <div className="pbd-spinner" />
        {label}
      </div>
    </div>
  );
}

function BatchImageCard({
  batch,
  enrolled,
  onEnroll,
}: {
  batch: DataRecord | null;
  enrolled: boolean;
  onEnroll: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = batchImage(batch);
  const name = batchName(batch);

  return (
    <aside className="pbd-batch-card">
      <div className="pbd-batch-image-wrap">
        {image && !imageFailed ? (
          <img
            className="pbd-batch-image"
            src={image}
            alt={name}
            loading="eager"
            decoding="async"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="pbd-image-fallback">{initials(name)}</div>
        )}
      </div>

      <div className="pbd-batch-card-body">
        <div className="pbd-batch-subtitle-row">
          <span className="pbd-batch-subtitle">
            {textOf(batch?.exam, batch?.category, batch?.subtitle) || "PW MAX Batch"}
          </span>
          <span className="pbd-language">{batchLanguage(batch)}</span>
        </div>

        <div className="pbd-enroll-note">🎯 Enroll Now, To Ease Access</div>

        <button
          type="button"
          className={`pbd-primary-button ${enrolled ? "enrolled" : ""}`}
          onClick={onEnroll}
        >
          {enrolled ? "ENROLLED ✓" : "ENROLL NOW 🔖"}
        </button>
      </div>
    </aside>
  );
}

function DescriptionTab({
  batch,
  enrolled,
  onEnroll,
}: {
  batch: DataRecord | null;
  enrolled: boolean;
  onEnroll: () => void;
}) {
  const start = textOf(
    batch?.startDate,
    batch?.start_date,
    batch?.startsAt,
    batch?.batchStartDate
  );
  const end = textOf(
    batch?.endDate,
    batch?.end_date,
    batch?.endsAt,
    batch?.batchEndDate
  );
  const validity = textOf(
    batch?.validity,
    batch?.validityDate,
    batch?.validTill,
    batch?.expiryDate
  );
  const mode = textOf(
    batch?.mode,
    batch?.lectureMode,
    batch?.classMode,
    batch?.type
  ) || "Live Online";
  const schedule = textOf(
    batch?.schedule,
    batch?.scheduleText,
    batch?.classSchedule
  );
  const description = stripHtml(
    batch?.description ||
      batch?.longDescription ||
      batch?.shortDescription ||
      batch?.subtitle
  );

  const detailRows = [
    start || end
      ? {
          icon: "📅",
          content: (
            <>
              <b>Course Duration:</b>
              <br />
              {start ? `Course Start: ${dateLabel(start)}` : ""}
              {start && end ? <br /> : null}
              {end ? `Course End: ${dateLabel(end)}` : ""}
            </>
          ),
        }
      : null,
    validity
      ? {
          icon: "⭐",
          content: (
            <>
              <b>Validity:</b> {dateLabel(validity)}
            </>
          ),
        }
      : null,
    {
      icon: "⭐",
      content: (
        <>
          <b>Mode of Lectures:</b> {mode}
        </>
      ),
    },
    schedule
      ? {
          icon: "⭐",
          content: (
            <>
              <b>Schedule:</b> {schedule}
            </>
          ),
        }
      : null,
    {
      icon: "⭐",
      content: <>Classes, notes, tests and batch resources in one place.</>,
    },
  ].filter(Boolean) as Array<{ icon: string; content: ReactNode }>;

  return (
    <div className="pbd-description-grid">
      <section className="pbd-includes-card">
        <h2 className="pbd-includes-title">This Batch Includes</h2>

        <div className="pbd-detail-list">
          {detailRows.map((row, index) => (
            <div className="pbd-detail-row" key={`${row.icon}-${index}`}>
              <div className="pbd-detail-icon">{row.icon}</div>
              <div className="pbd-detail-copy">{row.content}</div>
            </div>
          ))}
        </div>

        {description ? (
          <div className="pbd-long-description">{description}</div>
        ) : null}
      </section>

      <BatchImageCard batch={batch} enrolled={enrolled} onEnroll={onEnroll} />
    </div>
  );
}

function ClassImage({ item }: { item: DataRecord }) {
  const [failed, setFailed] = useState(false);
  const src = teacherImage(item);
  const name = teacherName(item);

  return (
    <div className="pbd-class-media">
      {!failed && src ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="pbd-class-fallback">{initials(name)}</div>
      )}
    </div>
  );
}

function ClassesTab({
  schedules,
  subjects,
  batchId,
  router,
  showToast,
}: {
  schedules: DataRecord[];
  subjects: DataRecord[];
  batchId: string;
  router: ReturnType<typeof useRouter>;
  showToast: (message: string) => void;
}) {
  function openClass(item: DataRecord) {
    const status = classStatus(item);

    if (status === "upcoming") {
      showToast(`Class will be live at ${timeLabel(item.startTime || item.date)}.`);
      return;
    }

    const childId = textOf(item.childId, item.id, item._id);
    const subjectId = textOf(item.subjectId, item.batchSubjectId);

    if (!childId) {
      showToast("Video details are not available for this class.");
      return;
    }

    const query = new URLSearchParams({
      batchId,
      parentId: batchId,
      childId,
      ChildId: childId,
      scheduleId: childId,
      subjectId,
      SubjectId: subjectId,
      type: "penpencilvdo",
      Type: "penpencilvdo",
      vType: "BATCHES",
      isLocked: String(Boolean(item.isLocked)),
    });

    router.push(`/watch?${query.toString()}`, { scroll: false });
  }

  return (
    <>
      <h2 className="pbd-panel-title">Today&apos;s Class</h2>

      {schedules.length ? (
        <div className="pbd-class-row">
          {schedules.map((item, index) => {
            const status = classStatus(item);
            const name = teacherName(item);

            return (
              <button
                type="button"
                className="pbd-class-card"
                key={textOf(item.id, item._id, item.childId) || `class-${index}`}
                onClick={() => openClass(item)}
              >
                <ClassImage item={item} />
                <div className="pbd-teacher-strip">{name}</div>
                <div className="pbd-class-body">
                  <div className="pbd-class-meta">
                    <span className={`pbd-status ${status}`}>{status}</span>
                    <span className="pbd-class-time">
                      ◷ {timeLabel(item.startTime || item.date)}
                    </span>
                  </div>
                  <div className="pbd-class-title">{classTitle(item)}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="pbd-empty">Classes not Scheduled yet</div>
      )}

      <h2 className="pbd-subjects-title">Subjects</h2>

      {subjects.length ? (
        <div className="pbd-subject-grid">
          {subjects.map((item, index) => (
            <div
              className="pbd-subject-card"
              key={textOf(item.id, item._id, item.batchSubjectId) || `subject-${index}`}
            >
              <div className="pbd-subject-icon">
                {["📢", "⚛️", "🧪", "🌱", "🧬", "📐"][index % 6]}
              </div>
              <div className="pbd-subject-copy">
                <div className="pbd-subject-name">{subjectName(item)}</div>
                <div className="pbd-subject-count">
                  {subjectCount(item)} Chapters
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="pbd-empty">No subjects available for this batch.</div>
      )}
    </>
  );
}

function TestsTab({
  tests,
  router,
  showToast,
}: {
  tests: DataRecord[];
  router: ReturnType<typeof useRouter>;
  showToast: (message: string) => void;
}) {
  return (
    <>
      <h2 className="pbd-panel-title">📝 Tests</h2>

      <div className="pbd-test-filters">
        <button type="button" className="pbd-filter-chip">
          All Tests
        </button>
      </div>

      {tests.length ? (
        <div className="pbd-test-grid">
          {tests.map((test, index) => {
            const name = textOf(test.name, test.title, test.testName) || `Test ${index + 1}`;
            const duration = Number(test.duration || test.maxDuration || 0);
            const questions = Number(test.totalQuestions || test.questions || 0);
            const marks = Number(test.totalMarks || test.marks || test.maxMarks || 0);
            const state = textOf(test.state, test.status) || "Available";

            return (
              <article
                className="pbd-test-card"
                key={textOf(test.id, test._id, test.testId) || `test-${index}`}
              >
                <div className="pbd-test-head">
                  <div className="pbd-test-name">{name}</div>
                  <span className="pbd-test-state">{state}</span>
                </div>

                <div className="pbd-test-info">
                  <span>⌛ Duration: {duration || "--"} mins</span>
                  <span>📄 Questions: {questions || "--"}</span>
                  <span>🎯 Marks: {marks || "--"}</span>
                </div>

                <div className="pbd-test-actions">
                  <button
                    type="button"
                    className="pbd-test-action primary"
                    onClick={() => router.push("/study/test-series", { scroll: false })}
                  >
                    Start Test
                  </button>
                  <button
                    type="button"
                    className="pbd-test-action"
                    onClick={() => showToast("Syllabus will appear when provided by the API.")}
                  >
                    View Syllabus
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="pbd-empty">No tests available for this batch.</div>
      )}
    </>
  );
}

function InfinityTab({
  items,
  batch,
  showToast,
}: {
  items: DataRecord[];
  batch: DataRecord | null;
  showToast: (message: string) => void;
}) {
  const rows = items.length
    ? items
    : [
        {
          id: "batch-infinity",
          name: batchName(batch),
          program: "Khazana Program",
        },
      ];

  return (
    <>
      <h2 className="pbd-panel-title">♾️ Infinity Learning</h2>

      <div style={{ display: "grid", gap: 12 }}>
        {rows.map((item, index) => (
          <div
            className="pbd-infinity-card"
            key={textOf(item.id, item._id) || `infinity-${index}`}
          >
            <div>
              <div className="pbd-infinity-label">
                {textOf(item.program, item.label, item.category) || "Khazana Program"}
              </div>
              <div className="pbd-infinity-name">
                {textOf(item.name, item.title) || batchName(batch)}
              </div>
            </div>

            <button
              type="button"
              className="pbd-open-small"
              onClick={() =>
                showToast(
                  items.length
                    ? "Opening Infinity Learning."
                    : "Infinity Learning is not available for this batch yet."
                )
              }
            >
              Open
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

export default function BatchDetailPage() {
  const router = useRouter();
  const params = useParams();

  const routeValue =
    (params as DataRecord)?.batchId ??
    (params as DataRecord)?.batchld ??
    (params as DataRecord)?.id ??
    "";

  const routeBatchId = Array.isArray(routeValue)
    ? String(routeValue[0] || "")
    : String(routeValue || "");

  const [profile, setProfile] = useState<Profile>({
    name: "PW MAX",
    mobile: "",
    avatarText: "PW",
  });
  const [activeTab, setActiveTab] = useState<TabKey>("description");
  const [resolvedBatchId, setResolvedBatchId] = useState("");
  const [batch, setBatch] = useState<DataRecord | null>(null);
  const [schedules, setSchedules] = useState<DataRecord[]>([]);
  const [subjects, setSubjects] = useState<DataRecord[]>([]);
  const [tests, setTests] = useState<DataRecord[]>([]);
  const [infinityItems, setInfinityItems] = useState<DataRecord[]>([]);
  const [enrolled, setEnrolled] = useState(false);
  const [toast, setToast] = useState("");
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<DataRecord[]>([]);
  const [announcementLoading, setAnnouncementLoading] = useState(false);
  const [tabLoading, setTabLoading] = useState<Record<TabKey, boolean>>({
    description: false,
    classes: false,
    tests: false,
    infinity: false,
  });
  const [tabErrors, setTabErrors] = useState<Record<TabKey, string>>({
    description: "",
    classes: "",
    tests: "",
    infinity: "",
  });

  const loadedTabsRef = useRef<Set<TabKey>>(new Set());
  const pendingTabsRef = useRef<Set<TabKey>>(new Set());
  const controllersRef = useRef<Partial<Record<TabKey, AbortController>>>({});

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2400);
  }, []);

  useEffect(() => {
    void fetchJson("/api/profile")
      .then((payload) => {
        const data = objectOf(payload?.profile || payload);
        const name = textOf(data.name, data.fullName) || "PW MAX";
        const mobile = textOf(data.mobile, data.phone);
        setProfile({
          name,
          mobile,
          avatarText: initials(name),
        });
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!routeBatchId) return;

    const controller = new AbortController();
    let active = true;

    void fetchJson(
      `/api/db-batch?batchId=${encodeURIComponent(routeBatchId)}`,
      controller.signal
    )
      .then((payload) => {
        if (!active) return;
        const data = objectOf(payload?.data || payload);
        const realId = textOf(
          payload?.batchId,
          data.scheduleBatchId,
          data.batchId,
          data.externalId,
          data.id,
          routeBatchId
        );

        setResolvedBatchId(realId || routeBatchId);
        setBatch(data);
        document.cookie = `selected_batch=${encodeURIComponent(
          realId || routeBatchId
        )}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`;

        localStorage.setItem("selected_batch", realId || routeBatchId);
        localStorage.setItem(
          SELECTED_BATCH_SUMMARY_KEY,
          JSON.stringify({
            ...data,
            id: data.id || routeBatchId,
            batchId: realId || routeBatchId,
            scheduleBatchId: realId || routeBatchId,
          })
        );
      })
      .catch(() => {
        if (!active) return;
        setResolvedBatchId(routeBatchId);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [routeBatchId]);

  useEffect(() => {
    if (!resolvedBatchId) return;

    const primaryStored = parseStored(
      localStorage.getItem(ENROLLED_BATCHES_KEY)
    );
    const legacyStored = parseStored(
      localStorage.getItem(LEGACY_ENROLLED_BATCHES_KEY)
    );
    const stored: DataRecord[] = primaryStored.length
      ? primaryStored
      : legacyStored;

    let ids: string[] = [];

    try {
      const raw = localStorage.getItem(ENROLLED_BATCH_IDS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      ids = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {}

    const found =
      stored.some((item) =>
        [
          item.id,
          item.batchId,
          item.scheduleBatchId,
          item.externalId,
        ]
          .map(String)
          .includes(resolvedBatchId)
      ) || ids.includes(resolvedBatchId);

    setEnrolled(found);
  }, [resolvedBatchId]);

  const loadTab = useCallback(
    async (tab: TabKey, batchId: string) => {
      if (
        !batchId ||
        loadedTabsRef.current.has(tab) ||
        pendingTabsRef.current.has(tab)
      ) {
        return;
      }

      pendingTabsRef.current.add(tab);
      controllersRef.current[tab]?.abort();

      const controller = new AbortController();
      controllersRef.current[tab] = controller;

      setTabLoading((current) => ({ ...current, [tab]: true }));
      setTabErrors((current) => ({ ...current, [tab]: "" }));

      try {
        if (tab === "description") {
          const payload = await fetchJson(
            `/api/batch-details?batchId=${encodeURIComponent(batchId)}`,
            controller.signal
          );

          if (payload?.success === false) {
            throw new Error(
              textOf(payload?.message, payload?.error) || "Description fetch failed."
            );
          }

          const details = objectOf(payload);
          setBatch((current) => ({ ...(current || {}), ...details }));
        }

        if (tab === "classes") {
          const date = localDateKey();

          const [schedulePayload, subjectPayload] = await Promise.all([
            fetchJson(
              `/api/todays-schedule?batchId=${encodeURIComponent(
                batchId
              )}&date=${encodeURIComponent(date)}&startDate=${encodeURIComponent(
                date
              )}&endDate=${encodeURIComponent(date)}`,
              controller.signal
            ),
            fetchJson(
              `/api/batch-subjects?batchId=${encodeURIComponent(batchId)}`,
              controller.signal
            ),
          ]);

          setSchedules(listOf(schedulePayload));
          setSubjects(listOf(subjectPayload));
        }

        if (tab === "tests") {
          const payload = await fetchJson(
            `/api/batch-tests?batchId=${encodeURIComponent(batchId)}`,
            controller.signal
          );
          setTests(listOf(payload));
        }

        if (tab === "infinity") {
          const payload = await fetchJson(
            `/api/infinity-learning?batchId=${encodeURIComponent(batchId)}`,
            controller.signal
          );
          setInfinityItems(listOf(payload));
        }

        loadedTabsRef.current.add(tab);
      } catch (error: any) {
        if (error?.name !== "AbortError") {
          setTabErrors((current) => ({
            ...current,
            [tab]: String(error?.message || error || "Unable to load this tab."),
          }));
        }
      } finally {
        pendingTabsRef.current.delete(tab);
        setTabLoading((current) => ({ ...current, [tab]: false }));
      }
    },
    []
  );

  useEffect(() => {
    if (!resolvedBatchId) return;
    void loadTab(activeTab, resolvedBatchId);
  }, [activeTab, loadTab, resolvedBatchId]);

  useEffect(() => {
    return () => {
      Object.values(controllersRef.current).forEach((controller) =>
        controller?.abort()
      );
    };
  }, []);

  const displayName = useMemo(() => batchName(batch), [batch]);

  async function enrollBatch() {
    if (!resolvedBatchId || enrolled) {
      if (enrolled) showToast("This batch is already enrolled.");
      return;
    }

    const summary: DataRecord = {
      ...(batch || {}),
      id: textOf(batch?.id, routeBatchId, resolvedBatchId),
      batchId: resolvedBatchId,
      scheduleBatchId: resolvedBatchId,
      externalId: textOf(batch?.externalId, resolvedBatchId),
      name: displayName,
      title: displayName,
      imageUrl: batchImage(batch),
      image_url: batchImage(batch),
      language: batchLanguage(batch),
    };

    const current = parseStored(localStorage.getItem(ENROLLED_BATCHES_KEY));
    const withoutDuplicate = current.filter((item) => {
      const id = textOf(
        item.scheduleBatchId,
        item.batchId,
        item.externalId,
        item.id
      );
      return id !== resolvedBatchId;
    });

    const next: DataRecord[] = [...withoutDuplicate, summary];

    localStorage.setItem(ENROLLED_BATCHES_KEY, JSON.stringify(next));
    localStorage.setItem(LEGACY_ENROLLED_BATCHES_KEY, JSON.stringify(next));
    localStorage.setItem(
      ENROLLED_BATCH_IDS_KEY,
      JSON.stringify(
        next
          .map((item) =>
            textOf(
              item.scheduleBatchId,
              item.batchId,
              item.externalId,
              item.id
            )
          )
          .filter(Boolean)
      )
    );

    setEnrolled(true);
    showToast("Batch enrolled successfully.");

    void fetch("/api/batches/enroll", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batchId: resolvedBatchId }),
    }).catch(() => undefined);
  }

  async function shareBatch() {
    const url = window.location.href;

    try {
      if (navigator.share) {
        await navigator.share({ title: displayName, url });
        return;
      }

      await navigator.clipboard.writeText(url);
      showToast("Batch link copied.");
    } catch {
      showToast("Unable to share this batch.");
    }
  }

  async function openAnnouncements() {
    setAnnouncementsOpen(true);

    if (announcementLoading || announcements.length || !resolvedBatchId) return;

    setAnnouncementLoading(true);

    try {
      const payload = await fetchJson(
        `/api/batch-announcements?batchId=${encodeURIComponent(resolvedBatchId)}`
      );
      setAnnouncements(listOf(payload));
    } catch {
      setAnnouncements([]);
    } finally {
      setAnnouncementLoading(false);
    }
  }

  const error = tabErrors[activeTab];
  const loading = tabLoading[activeTab] || !resolvedBatchId;

  return (
    <Shell profile={profile}>
      <main className="pbd-content">
        <section className="pbd-hero">
          <div className="pbd-hero-head">
            <h1 className="pbd-hero-title">{displayName}</h1>
          </div>

          <div className="pbd-tab-bar">
            <div className="pbd-tabs" role="tablist" aria-label="Batch details">
              {TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  className={`pbd-tab ${activeTab === tab.key ? "active" : ""}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="pbd-hero-actions">
              <button
                type="button"
                className="pbd-outline-button"
                onClick={shareBatch}
              >
                <Icons.share />
                <span>Share Batch</span>
              </button>
              <button
                type="button"
                className="pbd-outline-button"
                onClick={openAnnouncements}
              >
                <Icons.bell />
                <span>Announcement</span>
              </button>
            </div>
          </div>
        </section>

        <section className="pbd-panel">
          {loading ? (
            <LoadingBox label={`Loading ${TABS.find((tab) => tab.key === activeTab)?.label || "tab"}...`} />
          ) : error ? (
            <div className="pbd-error">{error}</div>
          ) : activeTab === "description" ? (
            <DescriptionTab
              batch={batch}
              enrolled={enrolled}
              onEnroll={enrollBatch}
            />
          ) : activeTab === "classes" ? (
            <ClassesTab
              schedules={schedules}
              subjects={subjects}
              batchId={resolvedBatchId}
              router={router}
              showToast={showToast}
            />
          ) : activeTab === "tests" ? (
            <TestsTab tests={tests} router={router} showToast={showToast} />
          ) : (
            <InfinityTab
              items={infinityItems}
              batch={batch}
              showToast={showToast}
            />
          )}
        </section>
      </main>

      {toast ? <div className="pbd-toast">{toast}</div> : null}

      {announcementsOpen ? (
        <div
          className="pbd-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) {
              setAnnouncementsOpen(false);
            }
          }}
        >
          <section className="pbd-modal" role="dialog" aria-modal="true">
            <div className="pbd-modal-head">
              <h2 className="pbd-modal-title">Announcements</h2>
              <button
                type="button"
                className="pbd-close"
                aria-label="Close announcements"
                onClick={() => setAnnouncementsOpen(false)}
              >
                <Icons.close />
              </button>
            </div>

            {announcementLoading ? (
              <LoadingBox label="Loading announcements..." />
            ) : announcements.length ? (
              <div className="pbd-announcement-list">
                {announcements.map((item, index) => (
                  <article
                    className="pbd-announcement-item"
                    key={textOf(item.id, item._id) || `announcement-${index}`}
                  >
                    <div className="pbd-announcement-title">
                      {textOf(item.title, item.name) || "Announcement"}
                    </div>
                    <div className="pbd-announcement-copy">
                      {stripHtml(
                        item.description ||
                          item.message ||
                          item.content ||
                          item.text
                      ) || "No additional details."}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="pbd-empty">No announcements available.</div>
            )}
          </section>
        </div>
      ) : null}
    </Shell>
  );
}
