"use client";

import { useEffect, useMemo, useState } from "react";

type Profile = {
  name?: string;
  mobile?: string;
  avatarText?: string;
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
};

const TELEGRAM_URL = "https://t.me/pwmax";

type NavItem = {
  href: string;
  label: string;
  icon: string;
  active?: boolean;
  external?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/study", label: "Study", icon: "⌂", active: true },
  { href: "/study/batches", label: "Batches", icon: "▦" },
  { href: "/study/mybatches", label: "My Batches", icon: "🎓" },
  { href: "/study/tests", label: "Test Series", icon: "✓" },
  { href: TELEGRAM_URL, label: "Join Telegram", icon: "➤", external: true },
  { href: "/contact", label: "Contact Us", icon: "☎" },
];

type QuickLink = {
  href: string;
  title: string;
  text: string;
  icon: string;
  external?: boolean;
};

const QUICK_LINKS: QuickLink[] = [
  {
    href: "/study/batches",
    title: "Browse Batches",
    text: "Explore all available batches from the database.",
    icon: "▦",
  },
  {
    href: "/study/mybatches",
    title: "My Batches",
    text: "Open the batches saved on this device.",
    icon: "🎓",
  },
  {
    href: "/study/tests",
    title: "Test Series",
    text: "Practice and check your preparation.",
    icon: "✓",
  },
  {
    href: TELEGRAM_URL,
    title: "Join Telegram",
    text: "Get updates and important announcements.",
    icon: "➤",
    external: true,
  },
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join("") || "PW";
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export default function StudyPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profile, setProfile] = useState<Profile>({
    name: "PW MAX User",
    mobile: "",
    avatarText: "PW",
  });
  const [banners, setBanners] = useState<BannerItem[]>([]);
  const [activeBanner, setActiveBanner] = useState(0);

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
          profile?: Profile;
        };

        if (response.ok && payload.success !== false && payload.profile) {
          const name = firstText(payload.profile.name) || "PW MAX User";

          setProfile({
            name,
            mobile: firstText(payload.profile.mobile),
            avatarText:
              firstText(payload.profile.avatarText) || initials(name),
          });
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    })();

    return () => controller.abort();
  }, []);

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

        const items = Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.data)
            ? payload.data
            : [];

        setBanners(
          items.filter((item) =>
            Boolean(firstText(item.url, item.imageUrl))
          )
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    })();

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (banners.length <= 1) return;

    const timer = window.setInterval(() => {
      setActiveBanner((current) => (current + 1) % banners.length);
    }, 3500);

    return () => window.clearInterval(timer);
  }, [banners.length]);

  const currentBanner = banners[activeBanner];
  const bannerImage = firstText(currentBanner?.url, currentBanner?.imageUrl);
  const bannerLink = firstText(currentBanner?.href, currentBanner?.link);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  return (
    <div className="pws-root">
      <style>{PAGE_CSS}</style>

      <button
        aria-label="Close navigation"
        className={`pws-overlay ${menuOpen ? "open" : ""}`}
        onClick={() => setMenuOpen(false)}
      />

      <aside className={`pws-sidebar ${menuOpen ? "open" : ""}`}>
        <a href="/study" className="pws-brand">
          <span className="pws-logo">PW</span>
          <span>
            <b>PW MAX</b>
            <small>Study Portal</small>
          </span>
        </a>

        <nav className="pws-nav">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className={`pws-nav-item ${item.href === "/study" ? "active" : ""}`}
              target={item.href.startsWith("http") ? "_blank" : undefined}
              rel={item.href.startsWith("http") ? "noopener noreferrer" : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <span className="pws-nav-icon">{item.icon}</span>
              <span>{item.label}</span>
            </a>
          ))}
        </nav>

        <div className="pws-sidebar-foot">
          <small>PW MAX</small>
          <span>Learn without limits</span>
        </div>
      </aside>

      <div className="pws-main">
        <header className="pws-header">
          <button
            type="button"
            className="pws-icon-button pws-menu"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
          >
            ☰
          </button>

          <div className="pws-header-title">
            <small>STUDY HOME</small>
            <b>PW MAX</b>
          </div>

          <div className="pws-profile-wrap">
            <button
              type="button"
              className="pws-profile-button"
              onClick={() => setProfileOpen((value) => !value)}
            >
              <span className="pws-greeting">
                {greeting}, {profile.name || "PW MAX User"}
              </span>
              <span className="pws-avatar">
                {profile.avatarText || initials(profile.name || "PW MAX")}
              </span>
            </button>

            {profileOpen && (
              <div className="pws-profile-popover">
                <b>{profile.name || "PW MAX User"}</b>
                <span>{profile.mobile || "Profile connected"}</span>
              </div>
            )}
          </div>
        </header>

        <main className="pws-content">
          <section className="pws-welcome">
            <div className="pws-welcome-copy">
              <span className="pws-eyebrow">WELCOME TO PW MAX</span>
              <h1>Your complete learning space.</h1>
              <p>
                Open batches, saved courses, tests and important updates from
                one simple dashboard.
              </p>

              <div className="pws-actions">
                <a href="/study/batches" className="pws-primary">
                  Explore Batches →
                </a>
                <a href="/study/mybatches" className="pws-secondary">
                  My Batches
                </a>
              </div>
            </div>

            <div className="pws-visual" aria-hidden="true">
              <span className="pws-ring ring-one" />
              <span className="pws-ring ring-two" />
              <div className="pws-visual-card">
                <span>PW</span>
                <b>Study smarter</b>
                <small>Learn every day</small>
              </div>
            </div>
          </section>

          <section className="pws-banner-section">
            {bannerImage ? (
              bannerLink ? (
                <a
                  href={bannerLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pws-banner"
                >
                  <img src={bannerImage} alt="PW MAX banner" />
                </a>
              ) : (
                <div className="pws-banner">
                  <img src={bannerImage} alt="PW MAX banner" />
                </div>
              )
            ) : (
              <div className="pws-banner pws-banner-empty">
                <span>PW MAX</span>
                <b>Keep learning. Keep growing.</b>
              </div>
            )}

            {banners.length > 1 && (
              <div className="pws-dots">
                {banners.map((item, index) => (
                  <button
                    key={item.key || item.url || index}
                    type="button"
                    aria-label={`Open banner ${index + 1}`}
                    className={index === activeBanner ? "active" : ""}
                    onClick={() => setActiveBanner(index)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="pws-section">
            <div className="pws-section-title">
              <div>
                <small>QUICK ACCESS</small>
                <h2>Start learning</h2>
              </div>
            </div>

            <div className="pws-grid">
              {QUICK_LINKS.map((item) => (
                <a
                  key={item.title}
                  href={item.href}
                  className="pws-card"
                  target={item.href.startsWith("http") ? "_blank" : undefined}
                  rel={item.href.startsWith("http") ? "noopener noreferrer" : undefined}
                >
                  <span className="pws-card-icon">{item.icon}</span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                  <b>Open →</b>
                </a>
              ))}
            </div>
          </section>

          <section className="pws-help">
            <div>
              <small>NEED HELP?</small>
              <h2>Contact PW MAX support.</h2>
              <p>
                Open the contact page for questions about access, batches or
                your profile.
              </p>
            </div>

            <a href="/contact">Contact Us →</a>
          </section>
        </main>
      </div>
    </div>
  );
}

const PAGE_CSS = String.raw`
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { background: #f6f8fc; color: #111827; }
  a { color: inherit; text-decoration: none; }
  button { font: inherit; cursor: pointer; }
  img { display: block; max-width: 100%; }

  .pws-root {
    min-height: 100vh;
    background:
      radial-gradient(circle at 85% 8%, rgba(37,99,235,.08), transparent 24%),
      #f6f8fc;
    color: #111827;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  .pws-overlay {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 70;
    border: 0;
    background: rgba(15,23,42,.44);
  }

  .pws-sidebar {
    width: 256px;
    min-width: 256px;
    height: 100vh;
    padding: 0 10px 18px;
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 80;
    display: flex;
    flex-direction: column;
    background: #ffffff;
    border-right: 1px solid #e2e8f0;
  }

  .pws-brand {
    min-height: 74px;
    padding: 0 14px;
    border-bottom: 1px solid #e2e8f0;
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .pws-logo {
    width: 42px;
    height: 42px;
    border-radius: 13px;
    display: grid;
    place-items: center;
    color: #ffffff;
    background: linear-gradient(145deg,#2563eb,#60a5fa);
    font-size: 15px;
    font-weight: 950;
    box-shadow: 0 10px 24px rgba(37,99,235,.22);
  }

  .pws-brand > span:last-child { display: grid; gap: 2px; }
  .pws-brand b { font-size: 16px; }
  .pws-brand small { color: #64748b; font-size: 10px; font-weight: 700; }

  .pws-nav { padding: 16px 0; display: grid; gap: 5px; overflow-y: auto; }

  .pws-nav-item {
    min-height: 48px;
    padding: 0 14px;
    border-radius: 9px;
    display: flex;
    align-items: center;
    gap: 12px;
    color: #334155;
    font-size: 14px;
    font-weight: 600;
    transition: background .16s ease, color .16s ease;
  }

  .pws-nav-item:hover { background: #f1f5f9; }
  .pws-nav-item.active { background: #20252b; color: #ffffff; }
  .pws-nav-icon { width: 24px; display: grid; place-items: center; color: #2563eb; font-size: 17px; }
  .pws-nav-item.active .pws-nav-icon { color: #93c5fd; }

  .pws-sidebar-foot {
    margin-top: auto;
    padding: 15px 14px 0;
    border-top: 1px solid #e2e8f0;
    display: grid;
    gap: 3px;
    color: #94a3b8;
  }

  .pws-sidebar-foot small { color: #64748b; font-weight: 900; }
  .pws-sidebar-foot span { font-size: 10px; }

  .pws-main { min-width: 0; margin-left: 256px; }

  .pws-header {
    min-height: 64px;
    padding: 0 22px;
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: rgba(255,255,255,.94);
    border-bottom: 1px solid #e2e8f0;
    backdrop-filter: blur(12px);
  }

  .pws-menu { display: none !important; }

  .pws-icon-button {
    width: 38px;
    height: 38px;
    border: 0;
    border-radius: 9px;
    background: transparent;
  }

  .pws-header-title { display: grid; gap: 2px; }
  .pws-header-title small { color: #2563eb; font-size: 9px; font-weight: 950; letter-spacing: 1px; }
  .pws-header-title b { font-size: 16px; }

  .pws-profile-wrap { position: relative; }

  .pws-profile-button {
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .pws-greeting {
    max-width: 250px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #334155;
    font-size: 12px;
    font-weight: 700;
  }

  .pws-avatar {
    width: 38px;
    height: 38px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    background: #eaf2ff;
    color: #1d4ed8;
    font-size: 11px;
    font-weight: 900;
  }

  .pws-profile-popover {
    width: 230px;
    padding: 14px;
    position: absolute;
    right: 0;
    top: 47px;
    border: 1px solid #dbe3ee;
    border-radius: 13px;
    display: grid;
    gap: 5px;
    background: #ffffff;
    box-shadow: 0 18px 42px rgba(15,23,42,.17);
  }

  .pws-profile-popover b { font-size: 14px; }
  .pws-profile-popover span { color: #64748b; font-size: 11px; }

  .pws-content {
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 24px 18px 34px;
  }

  .pws-welcome {
    min-height: 335px;
    padding: 40px;
    border: 1px solid #d7e3f5;
    border-radius: 24px;
    display: grid;
    grid-template-columns: 1.1fr .9fr;
    align-items: center;
    gap: 30px;
    overflow: hidden;
    background:
      radial-gradient(circle at 100% 0%, rgba(96,165,250,.24), transparent 38%),
      linear-gradient(135deg,#edf4ff,#ffffff);
    box-shadow: 0 18px 48px rgba(31,83,164,.09);
  }

  .pws-eyebrow,
  .pws-section-title small,
  .pws-help small {
    color: #1d4ed8;
    font-size: 10px;
    font-weight: 950;
    letter-spacing: 1.1px;
  }

  .pws-welcome h1 {
    max-width: 650px;
    margin: 12px 0 0;
    font-size: clamp(40px,5vw,64px);
    line-height: 1.01;
    letter-spacing: -2.6px;
  }

  .pws-welcome p {
    max-width: 590px;
    margin: 18px 0 0;
    color: #64748b;
    font-size: 16px;
    line-height: 1.65;
    font-weight: 600;
  }

  .pws-actions {
    margin-top: 27px;
    display: flex;
    flex-wrap: wrap;
    gap: 11px;
  }

  .pws-primary,
  .pws-secondary {
    min-height: 50px;
    padding: 0 19px;
    border-radius: 13px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 900;
  }

  .pws-primary {
    color: white;
    background: linear-gradient(100deg,#2563eb,#1d4ed8);
    box-shadow: 0 14px 30px rgba(37,99,235,.23);
  }

  .pws-secondary {
    border: 1px solid #d7e3f5;
    background: rgba(255,255,255,.82);
  }

  .pws-visual {
    min-height: 240px;
    position: relative;
    display: grid;
    place-items: center;
  }

  .pws-ring {
    position: absolute;
    border-radius: 999px;
    border: 1px solid rgba(37,99,235,.16);
  }

  .ring-one { width: 245px; height: 245px; }
  .ring-two { width: 185px; height: 185px; }

  .pws-visual-card {
    width: 190px;
    min-height: 210px;
    padding: 22px;
    border: 1px solid rgba(37,99,235,.15);
    border-radius: 27px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    position: relative;
    background: rgba(255,255,255,.92);
    box-shadow: 0 24px 54px rgba(31,83,164,.18);
    transform: rotate(3deg);
  }

  .pws-visual-card > span {
    width: 58px;
    height: 58px;
    margin-bottom: auto;
    border-radius: 18px;
    display: grid;
    place-items: center;
    color: white;
    background: linear-gradient(145deg,#2563eb,#60a5fa);
    font-size: 19px;
    font-weight: 950;
  }

  .pws-visual-card b { font-size: 19px; }
  .pws-visual-card small { margin-top: 5px; color: #64748b; }

  .pws-banner-section { margin-top: 20px; position: relative; }

  .pws-banner {
    width: 100%;
    height: 205px;
    overflow: hidden;
    border-radius: 15px;
    display: block;
    background: #e2e8f0;
    box-shadow: 0 12px 32px rgba(15,23,42,.08);
  }

  .pws-banner img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .pws-banner-empty {
    padding: 26px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    color: white;
    background:
      radial-gradient(circle at 90% 20%, rgba(147,197,253,.35), transparent 26%),
      linear-gradient(110deg,#1d4ed8,#2563eb);
  }

  .pws-banner-empty span { font-size: 12px; font-weight: 900; }
  .pws-banner-empty b { margin-top: 7px; font-size: clamp(27px,4vw,44px); }

  .pws-dots {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    display: flex;
    gap: 5px;
    padding: 5px 7px;
    border-radius: 999px;
    background: rgba(15,23,42,.5);
  }

  .pws-dots button {
    width: 7px;
    height: 7px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: rgba(255,255,255,.55);
  }

  .pws-dots button.active { width: 18px; background: #ffffff; }

  .pws-section { padding-top: 48px; }

  .pws-section-title h2 {
    margin: 7px 0 0;
    font-size: 31px;
    letter-spacing: -1px;
  }

  .pws-grid {
    margin-top: 20px;
    display: grid;
    grid-template-columns: repeat(4,minmax(0,1fr));
    gap: 15px;
  }

  .pws-card {
    min-height: 225px;
    padding: 23px;
    border: 1px solid #dbe3ee;
    border-radius: 18px;
    display: flex;
    flex-direction: column;
    background: #ffffff;
    box-shadow: 0 13px 34px rgba(31,83,164,.06);
    transition: transform .17s ease, box-shadow .17s ease;
  }

  .pws-card:hover {
    transform: translateY(-3px);
    box-shadow: 0 20px 44px rgba(31,83,164,.11);
  }

  .pws-card-icon {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    color: #2563eb;
    background: #eaf2ff;
    font-size: 20px;
    font-weight: 900;
  }

  .pws-card h3 { margin: 21px 0 0; font-size: 19px; }
  .pws-card p { margin: 10px 0 0; color: #64748b; font-size: 13px; line-height: 1.58; font-weight: 600; }
  .pws-card b { margin-top: auto; padding-top: 20px; color: #1d4ed8; font-size: 12px; }

  .pws-help {
    margin-top: 48px;
    padding: 30px;
    border-radius: 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 25px;
    color: white;
    background: #20252b;
    box-shadow: 0 20px 50px rgba(15,23,42,.18);
  }

  .pws-help h2 { margin: 7px 0 0; font-size: 28px; }
  .pws-help p { max-width: 620px; margin: 8px 0 0; color: #aeb8c7; font-size: 13px; line-height: 1.55; }
  .pws-help a {
    min-height: 46px;
    padding: 0 17px;
    border-radius: 12px;
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
    color: white;
    background: #2563eb;
    font-size: 12px;
    font-weight: 900;
  }

  @media (max-width: 1020px) {
    .pws-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  }

  @media (max-width: 900px) {
    .pws-overlay.open { display: block; }

    .pws-sidebar {
      transform: translateX(-105%);
      transition: transform .2s ease;
    }

    .pws-sidebar.open { transform: translateX(0); }
    .pws-main { margin-left: 0; }
    .pws-menu { display: grid !important; }
    .pws-header { padding: 0 12px; }
    .pws-header-title { display: none; }
    .pws-greeting { display: none; }
  }

  @media (max-width: 700px) {
    .pws-content { padding: 14px 12px 26px; }

    .pws-welcome {
      min-height: auto;
      padding: 28px 20px;
      grid-template-columns: 1fr;
      text-align: center;
    }

    .pws-welcome p { margin-left: auto; margin-right: auto; }
    .pws-actions { display: grid; grid-template-columns: 1fr; }
    .pws-primary, .pws-secondary { width: 100%; }

    .pws-visual { min-height: 220px; }
    .pws-banner { height: 150px; }
    .pws-grid { grid-template-columns: 1fr; }

    .pws-help {
      align-items: stretch;
      flex-direction: column;
      text-align: center;
    }

    .pws-help a { justify-content: center; }
  }

  @media (max-width: 430px) {
    .pws-welcome h1 { font-size: 39px; letter-spacing: -1.8px; }
  }
`;
