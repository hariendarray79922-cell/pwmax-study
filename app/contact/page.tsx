"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const TELEGRAM_URL = "https://t.me/pw_max";
const TELEGRAM_HANDLE = "@pw_max";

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

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const common = {
    width: size,
    height: size,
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
      <svg {...common}>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
        <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z" />
      </svg>
    );

  if (name === "batches")
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    );

  if (name === "my")
    return (
      <svg {...common}>
        <path d="m3 8 9-5 9 5-9 5z" />
        <path d="M7 11v5c3 2 7 2 10 0v-5" />
      </svg>
    );

  if (name === "telegram")
    return (
      <svg {...common}>
        <path d="M22 2 9.5 14.5" />
        <path d="m22 2-7 20-5.5-7.5L2 9z" />
      </svg>
    );

  if (name === "heart")
    return (
      <svg {...common}>
        <path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z" />
      </svg>
    );

  if (name === "tracker")
    return (
      <svg {...common}>
        <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
        <path d="m4 6 4-3 4 3 4-3 4 3" />
      </svg>
    );

  if (name === "test")
    return (
      <svg {...common}>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3.5h6M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2" />
      </svg>
    );

  if (name === "contact")
    return (
      <svg {...common}>
        <path d="M4 5h16v14H4z" />
        <circle cx="9" cy="11" r="2" />
        <path d="M6.5 16c.8-2 4.2-2 5 0M14 9h3M14 13h3" />
      </svg>
    );

  if (name === "cap")
    return (
      <svg {...common}>
        <path d="m3 8 9-5 9 5-9 5z" />
        <path d="M7 11v5c3 2 7 2 10 0v-5" />
        <path d="M21 8v6" />
      </svg>
    );

  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

function Sidebar({
  open,
  close,
}: {
  open: boolean;
  close: () => void;
}) {
  const path = usePathname();

  const items = [
    ["/study", "Study", "study"],
    ["/tracker", "Tracker", "tracker"],
    ["/study/batches", "Batches", "batches"],
    ["/study/mybatches", "My Batches", "my"],
    [TELEGRAM_URL, "Join Telegram", "telegram"],
    ["/study/donate-batch", "Donate Batch", "heart"],
    ["/study/books", "Digital Books", "study"],
    ["/study/test-series", "Test Series", "test"],
    ["/contact", "Contact Us", "contact"],
  ];

  return (
    <>
      <button
        className={`backdrop ${open ? "show" : ""}`}
        onClick={close}
        aria-label="Close menu"
      />

      <aside className={`side ${open ? "open" : ""}`}>
        <div className="brand">
          <img
            src={LOGO_URL}
            alt="PW MAX"
            loading="eager"
            decoding="async"
            fetchPriority="high"
            onError={(event) => {
              const img = event.currentTarget;
              if (!img.dataset.fallback) {
                img.dataset.fallback = "1";
                img.src = "/logo.png";
              }
            }}
          />
          <span className="brand-name">PW MAX</span>
          <span className="brand-cap">
            <Icon name="cap" />
          </span>
        </div>

        <nav>
          {items.map(([href, label, icon]) => {
            const external = href.startsWith("http");
            const active =
              !external &&
              (path === href ||
                (href === "/study/batches" &&
                  path.startsWith("/study/batches/")));

            return external ? (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="nav-icon">
                  <Icon name={icon} />
                </span>
                <span>{label}</span>
              </a>
            ) : (
              <Link
                key={label}
                href={href}
                className={active ? "active" : ""}
                onClick={close}
              >
                <span className="nav-icon">
                  <Icon name={icon} />
                </span>
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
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

            <div className="top-title">
              <span>PW MAX</span>
              <strong>Contact & Support</strong>
            </div>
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

export default function ContactPage() {
  return (
    <Shell>
      <section className="contact-page" data-pw-version="contact-v1">
        <div className="contact-card">
          <div className="contact-badge">
            <Icon name="telegram" size={18} />
            Official Support
          </div>

          <h1>Contact &amp; Info</h1>

          <p className="intro">
            <strong>PW MAX</strong> is your all-in-one study companion,
            designed to help you learn, practice and grow. For support,
            feedback, batch help or partnership queries, contact us on
            Telegram.
          </p>

          <div className="contact-info">
            <div>
              <span>Official Channel</span>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {TELEGRAM_HANDLE}
              </a>
            </div>

            <div>
              <span>Contact / Support</span>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {TELEGRAM_HANDLE}
              </a>
            </div>
          </div>

          <a
            className="contact-owner"
            href={TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="telegram" size={22} />
            <span>Contact on Telegram</span>
          </a>

          <p className="support-note">
            For support, feedback, copyright or partnership inquiries,
            reach out through the official PW MAX Telegram.
          </p>
        </div>

        <footer className="contact-footer">
          © {new Date().getFullYear()} PW MAX. All rights reserved.
        </footer>
      </section>

      <style jsx global>{`
        :root {
          --bg: #f5f8fc;
          --panel: #ffffff;
          --panel2: #f8fbff;
          --text: #0f172a;
          --muted: #64748b;
          --border: #dbe5f1;
          --soft: #eef2f7;
          --active: #252a31;
          --activeText: #ffffff;
          --brand: #5b50f6;
          --brand2: #8b5cf6;
          --green: #10b981;
        }

        html[data-pw-theme="dark"] {
          --bg: #0b1220;
          --panel: #111827;
          --panel2: #172033;
          --text: #f8fafc;
          --muted: #94a3b8;
          --border: #2b3a52;
          --soft: #1e293b;
          --active: #252a31;
          --activeText: #ffffff;
          --brand: #7c66ff;
          --brand2: #a855f7;
          --green: #34d399;
        }

        * {
          box-sizing: border-box;
        }

        html,
        body {
          margin: 0;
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
          min-height: 100vh;
          background: var(--bg);
          color: var(--text);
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
          transition: 0.15s;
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
          width: calc(100% - 256px);
          min-width: 0;
          min-height: 100vh;
          margin-left: 256px;
        }

        .top {
          height: 58px;
          padding: 0 20px;
          position: sticky;
          top: 0;
          z-index: 35;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 1px solid var(--border);
          background: color-mix(in srgb, var(--panel) 96%, transparent);
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
          backdrop-filter: blur(10px);
        }

        .top-left {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .top-title {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
        }

        .top-title span {
          color: var(--brand);
          font-weight: 800;
        }

        .top-title strong {
          font-weight: 600;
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
          z-index: 100;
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
          min-height: calc(100vh - 58px);
          background:
            radial-gradient(
              circle at 20% 0%,
              color-mix(in srgb, var(--brand) 8%, transparent),
              transparent 35%
            ),
            radial-gradient(
              circle at 90% 15%,
              color-mix(in srgb, var(--green) 8%, transparent),
              transparent 32%
            ),
            var(--bg);
        }

        .contact-page {
          min-height: calc(100vh - 58px);
          padding: 64px 20px 0;
          display: flex;
          flex-direction: column;
        }

        .contact-card {
          width: min(100%, 620px);
          margin: 0 auto;
          padding: 34px 38px 30px;
          border: 1px solid
            color-mix(in srgb, var(--brand) 70%, var(--border));
          border-radius: 16px;
          background:
            linear-gradient(
              180deg,
              color-mix(in srgb, var(--panel2) 94%, transparent),
              var(--panel)
            );
          box-shadow: 0 16px 50px rgba(15, 23, 42, 0.08);
        }

        .contact-badge {
          width: max-content;
          margin: 0 auto 14px;
          padding: 7px 11px;
          display: flex;
          align-items: center;
          gap: 7px;
          border-radius: 999px;
          background: color-mix(in srgb, var(--brand) 9%, var(--panel));
          color: var(--brand);
          font-size: 12px;
          font-weight: 700;
        }

        .contact-card h1 {
          margin: 0;
          text-align: center;
          font-size: 36px;
          line-height: 44px;
          letter-spacing: -0.03em;
          color: var(--green);
        }

        .intro {
          max-width: 540px;
          margin: 18px auto 0;
          color: var(--text);
          font-size: 17px;
          line-height: 1.65;
          text-align: center;
        }

        .intro strong {
          color: color-mix(
            in srgb,
            var(--brand) 80%,
            var(--text)
          );
        }

        .contact-info {
          margin-top: 28px;
          display: grid;
          gap: 12px;
        }

        .contact-info > div {
          min-height: 48px;
          padding: 0 14px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 18px;
          border: 1px solid var(--border);
          border-radius: 10px;
          background: color-mix(in srgb, var(--soft) 55%, var(--panel));
        }

        .contact-info span {
          color: color-mix(
            in srgb,
            var(--brand) 75%,
            var(--text)
          );
          font-size: 14px;
          font-weight: 700;
        }

        .contact-info a {
          color: var(--green);
          font-size: 14px;
          font-weight: 700;
        }

        .contact-owner {
          width: max-content;
          min-width: 230px;
          height: 54px;
          margin: 32px auto 0;
          padding: 0 22px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          border-radius: 9px;
          background: linear-gradient(
            100deg,
            var(--brand2),
            #6366f1 45%,
            #10b981
          );
          color: #fff;
          font-size: 16px;
          font-weight: 800;
          box-shadow: 0 12px 26px
            color-mix(in srgb, var(--brand) 24%, transparent);
          transition: 0.18s;
        }

        .contact-owner:hover {
          transform: translateY(-1px);
          box-shadow: 0 16px 32px
            color-mix(in srgb, var(--brand) 30%, transparent);
        }

        .support-note {
          margin: 23px 0 0;
          color: var(--muted);
          font-size: 12px;
          line-height: 18px;
          text-align: center;
        }

        .contact-footer {
          margin-top: auto;
          padding: 34px 12px 16px;
          color: var(--muted);
          font-size: 12px;
          text-align: center;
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
            padding-top: 58px;
          }

          .top {
            height: 58px;
            padding: 0 10px;
            position: fixed;
            left: 0;
            right: 0;
            top: 0;
            z-index: 90;
          }

          .hamb {
            display: grid;
            place-items: center;
          }

          .contact-page {
            min-height: calc(100vh - 58px);
            padding: 28px 12px 0;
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

          .top-title strong {
            display: none;
          }

          .contact-card {
            padding: 28px 18px 24px;
            border-radius: 14px;
          }

          .contact-card h1 {
            font-size: 29px;
            line-height: 36px;
          }

          .intro {
            font-size: 15px;
            line-height: 1.6;
          }

          .contact-info > div {
            min-height: 56px;
            align-items: flex-start;
            justify-content: center;
            flex-direction: column;
            gap: 3px;
          }

          .contact-owner {
            width: 100%;
            min-width: 0;
          }
        }
      `}</style>
    </Shell>
  );
}
