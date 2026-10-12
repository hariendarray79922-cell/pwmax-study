"use client";

import Link from "next/link";
import StudySidebar from "../../../components/StudySidebar";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const TEST_SERIES_URL = "https://test.pwthor.live";
const TELEGRAM_URL = "https://t.me/pw_max";

const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";

function applyTheme(theme: string) {
  if (typeof window === "undefined") return;

  localStorage.setItem(THEME_KEY, theme);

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
  return "◐";
}

function Icon({ name }: { name: string }) {
  const c = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  if (name === "study")
    return (
      <svg {...c}>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
        <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z" />
      </svg>
    );

  if (name === "batches")
    return (
      <svg {...c}>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    );

  if (name === "my")
    return (
      <svg {...c}>
        <path d="m3 8 9-5 9 5-9 5z" />
        <path d="M7 11v5c3 2 7 2 10 0v-5" />
      </svg>
    );

  if (name === "telegram")
    return (
      <svg {...c}>
        <path d="M22 2 9.5 14.5" />
        <path d="m22 2-7 20-5.5-7.5L2 9z" />
      </svg>
    );

  if (name === "heart")
    return (
      <svg {...c}>
        <path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z" />
      </svg>
    );

  if (name === "test")
    return (
      <svg {...c}>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3.5h6M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2" />
      </svg>
    );

  if (name === "cap")
    return (
      <svg {...c}>
        <path d="m3 8 9-5 9 5-9 5z" />
        <path d="M7 11v5c3 2 7 2 10 0v-5" />
        <path d="M21 8v6" />
      </svg>
    );

  return (
    <svg {...c}>
      <path d="M4 5h16v14H4z" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6.5 16c.8-2 4.2-2 5 0M14 9h3M14 13h3" />
    </svg>
  );
}

function Sidebar({ open, close }: { open: boolean; close: () => void }) {
  return <StudySidebar open={open} onClose={close} />;
}

function Shell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [online, setOnline] = useState(true);
  const [theme, setTheme] = useState("system");
  const [themeMenu, setThemeMenu] = useState(false);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();

    window.addEventListener("online", update);
    window.addEventListener("offline", update);

    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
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

    const sync = () => {
      const current =
        localStorage.getItem(THEME_KEY) ||
        localStorage.getItem(LEGACY_THEME_KEY) ||
        "system";

      if (current === "system") applyTheme("system");
    };

    media.addEventListener?.("change", sync);

    return () => media.removeEventListener?.("change", sync);
  }, []);

  function chooseTheme(next: string) {
    setTheme(next);
    localStorage.setItem(THEME_KEY, next);
    localStorage.setItem(LEGACY_THEME_KEY, next);
    applyTheme(next);
    setThemeMenu(false);
  }

  return (
    <div className="app" onClick={() => setThemeMenu(false)}>
      <Sidebar open={menu} close={() => setMenu(false)} />

      <div className="main">
        <header className="top">
          <div className="top-left">
            <button
              className="hamb"
              onClick={(event) => {
                event.stopPropagation();
                setMenu(true);
              }}
              aria-label="Open menu"
            >
              ☰
            </button>

            <span className="page-title">Test Series</span>
          </div>

          <div
            className="right"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="theme-wrap">
              <button
                className="theme"
                onClick={() => setThemeMenu((value) => !value)}
                aria-label="Theme"
              >
                {getThemeIcon(theme)}
              </button>

              {themeMenu ? (
                <div className="theme-menu">
                  <button
                    className={theme === "light" ? "selected" : ""}
                    onClick={() => chooseTheme("light")}
                  >
                    ☼ <span>Light</span>
                  </button>
                  <button
                    className={theme === "dark" ? "selected" : ""}
                    onClick={() => chooseTheme("dark")}
                  >
                    ☾ <span>Dark</span>
                  </button>
                  <button
                    className={theme === "system" ? "selected" : ""}
                    onClick={() => chooseTheme("system")}
                  >
                    ◐ <span>System</span>
                  </button>
                </div>
              ) : null}
            </div>

            <span className={`online ${online ? "" : "off"}`}>
              <i />
              <span className="online-text">
                {online ? "Online" : "Offline"}
              </span>
            </span>

            <span className="user-name">PW MAX</span>
            <span className="avatar">PM</span>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}

export default function TestSeriesPage() {
  return (
    <Shell>
      <section className="test-series-page native-tests" data-pw-version="native-batch-tests-v2">
        <div className="native-test-center">
          <div className="native-test-hero" role="region" aria-label="PW MAX Test Series">
            <div className="native-test-icon" aria-hidden="true">✓</div>
            <h1>PW MAX Test Series</h1>
            <p>Choose your batch to open its tests and DPPs inside PW MAX.</p>
            <Link className="native-test-primary" href="/study/batches">
              Browse tests by batch
            </Link>
            <p className="native-test-hint">
              Select a batch, then open its <strong>All Tests</strong> section.
              Your tests and submissions remain on the PW MAX platform.
            </p>
          </div>
          <div className="native-test-external">
            Need the separate test portal?
            <a href={TEST_SERIES_URL} target="_blank" rel="noopener noreferrer">
              Open external test portal in new tab
            </a>
            <span>External portal availability is managed separately.</span>
          </div>
        </div>
      </section>

      <style jsx global>{`
        :root {
          --bg: #f5f8fc;
          --panel: #ffffff;
          --text: #0f172a;
          --muted: #64748b;
          --border: #dbe5f1;
          --soft: #eef2f7;
          --active: #252a31;
          --activeText: #ffffff;
          --brand: #5b50f6;
        }

        html[data-pw-theme="dark"] {
          --bg: #0b1220;
          --panel: #111827;
          --text: #f8fafc;
          --muted: #94a3b8;
          --border: #2b3a52;
          --soft: #1e293b;
          --active: #252a31;
          --activeText: #ffffff;
          --brand: #7c66ff;
        }

        * {
          box-sizing: border-box;
        }

        html,
        body {
          margin: 0;
          overflow: hidden;
          background: var(--bg);
          color: var(--text);
          font-family: Inter, Arial, system-ui, sans-serif;
        }

        button {
          font: inherit;
          color: inherit;
        }

        a {
          color: inherit;
          text-decoration: none;
        }

        .app {
          display: flex;
          width: 100%;
          min-height: 100vh;
          background: var(--bg);
        }

        .side {
          width: 256px;
          min-width: 256px;
          height: 100vh;
          position: fixed;
          left: 0;
          top: 0;
          z-index: 40;
          background: var(--panel);
          border-right: 1px solid var(--border);
        }

        .brand {
          height: 74px;
          padding: 0 24px;
          display: flex;
          align-items: center;
          gap: 10px;
          border-bottom: 1px solid var(--border);
        }

        .brand img {
          width: 40px;
          height: 40px;
          flex: 0 0 40px;
          border-radius: 50%;
          object-fit: cover;
          background: var(--soft);
        }

        .brand-name {
          font-size: 16px;
          font-weight: 700;
        }

        .brand-cap {
          margin-left: auto;
          display: grid;
          place-items: center;
        }

        .side nav {
          padding: 16px 7px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .side nav a {
          min-height: 46px;
          padding: 13px 16px;
          display: flex;
          align-items: center;
          gap: 12px;
          border-radius: 7px;
          color: var(--text);
          font-size: 14px;
          font-weight: 500;
        }

        .side nav a:hover {
          background: var(--soft);
        }

        .side nav a.active {
          background: var(--active);
          color: var(--activeText);
        }

        .nav-icon {
          width: 20px;
          min-width: 20px;
          height: 20px;
          display: grid;
          place-items: center;
        }

        .main {
          flex: 1;
          min-width: 0;
          height: 100vh;
          margin-left: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .top {
          height: 58px;
          min-height: 58px;
          padding: 0 20px;
          position: relative;
          z-index: 35;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 1px solid var(--border);
          background: color-mix(in srgb, var(--panel) 96%, transparent);
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
        }

        .top-left {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .page-title {
          font-size: 14px;
          font-weight: 700;
        }

        .hamb,
        .theme {
          border: 0;
          background: transparent;
          cursor: pointer;
        }

        .hamb {
          display: none;
          width: 38px;
          height: 38px;
          border-radius: 9px;
          font-size: 18px;
        }

        .right {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 14px;
          position: relative;
        }

        .theme-wrap {
          position: relative;
        }

        .theme {
          width: 36px;
          height: 36px;
          display: grid;
          place-items: center;
          border-radius: 9px;
          font-size: 26px;
        }

        .theme:hover {
          background: var(--soft);
        }

        .theme-menu {
          position: absolute;
          right: 0;
          top: 42px;
          z-index: 120;
          width: 170px;
          overflow: hidden;
          border: 1px solid var(--border);
          border-radius: 9px;
          background: var(--panel);
          box-shadow: 0 10px 30px rgba(15, 23, 42, 0.18);
        }

        .theme-menu button {
          width: 100%;
          height: 43px;
          padding: 0 14px;
          display: flex;
          align-items: center;
          gap: 10px;
          border: 0;
          background: var(--panel);
          cursor: pointer;
        }

        .theme-menu button:hover,
        .theme-menu button.selected {
          background: var(--soft);
        }

        .online {
          min-height: 27px;
          padding: 0 9px;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: 1px solid #bbf7d0;
          border-radius: 999px;
          background: #f0fdf4;
          color: #166534;
          font-size: 10px;
          font-weight: 600;
        }

        .online i {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #22c55e;
        }

        .online.off {
          border-color: #fecaca;
          background: #fff1f2;
          color: #b91c1c;
        }

        .online.off i {
          background: #ef4444;
        }

        .user-name {
          font-size: 13px;
        }

        .avatar {
          width: 34px;
          height: 34px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 50%;
          background: var(--soft);
          font-size: 13px;
        }

        .content {
          min-height: 0;
          flex: 1;
          overflow: hidden;
          background: var(--bg);
        }

        .test-series-fallback {
          position: absolute;
          bottom: 16px;
          left: 16px;
          z-index: 4;
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          max-width: calc(100% - 32px);
          padding: 10px 14px;
          border: 1px solid var(--border);
          border-radius: 10px;
          background: var(--panel);
          color: var(--text);
          box-shadow: 0 4px 18px rgba(0, 0, 0, .12);
          font-size: 12px;
        }
        .test-series-fallback a {
          color: var(--brand);
          font-weight: 700;
          text-decoration: underline;
        }

        .test-series-page {
          width: 100%;
          height: 100%;
          position: relative;
          overflow: auto;
          background: var(--bg);
        }
        .native-test-center {
          min-height: 100%;
          padding: clamp(20px, 5vw, 54px);
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          gap: 24px;
        }
        .native-test-hero {
          display: flex;
          width: min(100%, 580px);
          flex-direction: column;
          align-items: center;
          text-align: center;
          padding: clamp(24px, 5vw, 52px);
          background: var(--panel);
          border: 1px solid var(--border);
          border-radius: 22px;
          box-shadow: 0 12px 30px rgba(15, 23, 42, .06);
        }
        .native-test-icon {
          display: grid;
          place-items: center;
          width: 58px;
          height: 58px;
          font-size: 27px;
          font-weight: 800;
          border-radius: 17px;
          color: #fff;
          background: var(--brand);
        }
        .native-test-hero h1 {
          margin: 18px 0 5px;
          font-size: clamp(24px, 4vw, 32px);
          letter-spacing: -.02em;
        }
        .native-test-hero > p {
          margin: 6px 0 0;
          line-height: 1.55;
          color: var(--muted);
          font-size: 14px;
        }
        .native-test-primary {
          display: inline-flex;
          justify-content: center;
          margin-top: 22px;
          width: min(100%, 300px);
          border-radius: 10px;
          background: var(--brand);
          color: #fff !important;
          padding: 14px 18px;
          font-weight: 750;
          text-decoration: none;
        }
        .native-test-primary:hover { filter: brightness(1.09); }
        .native-test-external {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 5px;
          text-align: center;
          color: var(--muted);
          font-size: 12px;
        }
        .native-test-external a {
          color: var(--brand);
          font-weight: 700;
          text-decoration: underline;
          padding: 6px;
        }
        .native-test-external span { font-size: 11px; }
        @media (prefers-reduced-motion: reduce) {
          .native-test-primary { transition: none; }
        }

        .test-frame {
          width: 100%;
          height: 100%;
          display: block;
          border: 0;
          opacity: 0;
          background: #ffffff;
          transition: opacity 0.15s ease;
        }

        .test-frame.loaded {
          opacity: 1;
        }

        .frame-loading {
          position: absolute;
          inset: 0;
          z-index: 2;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          background: var(--panel);
          color: var(--muted);
          text-align: center;
        }

        .test-frame-recovery {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          max-width: 390px;
          padding: 20px;
        }
        .test-frame-recovery-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 10px;
        }
        .test-frame-recovery-actions a {
          padding: 10px 14px;
          border-radius: 8px;
          background: var(--soft);
          color: var(--text);
          border: 1px solid var(--border);
          font-weight: 700;
          text-decoration: none;
        }
        .test-frame-recovery-actions a:first-child {
          background: var(--brand);
          color: #fff;
          border-color: var(--brand);
        }
        .frame-loading strong {
          color: var(--text);
          font-size: 15px;
        }

        .frame-loading span {
          font-size: 12px;
        }

        .spinner {
          width: 31px;
          height: 31px;
          margin-bottom: 4px;
          border: 3px solid var(--border);
          border-top-color: var(--brand);
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        .backdrop {
          display: none;
          position: fixed;
          inset: 0;
          z-index: 85;
          border: 0;
          background: rgba(15, 23, 42, 0.45);
        }

        @media (max-width: 900px) {
          .side {
            width: min(280px, 86vw);
            min-width: 0;
            z-index: 95;
            transform: translateX(-105%);
            transition: transform 0.2s;
            box-shadow: 18px 0 42px rgba(15, 23, 42, 0.18);
          }

          .side.open {
            transform: translateX(0);
          }

          .backdrop.show {
            display: block;
          }

          .main {
            width: 100%;
            margin-left: 0;
            height: 100vh;
          }

          .top {
            height: 58px;
            min-height: 58px;
            padding: 0 10px;
          }

          .hamb {
            display: grid;
            place-items: center;
          }
        }

        @media (max-width: 600px) {
          .user-name {
            display: none;
          }

          .online-text {
            display: none;
          }

          .online {
            width: 28px;
            min-width: 28px;
            height: 28px;
            min-height: 28px;
            padding: 0;
            justify-content: center;
          }

          .avatar {
            width: 32px;
            height: 32px;
          }

          .right {
            gap: 8px;
          }
        }
      `}</style>
    </Shell>
  );
}
