"use client";

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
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
};

type IconProps = {
  size?: number;
  className?: string;
};

const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const SELECTED_BATCH_SUMMARY_KEY = "pwmax:selected-batch-summary";
const LOGO_URL =
  "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";

const PAGE_CSS = String.raw`
  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    min-height: 100%;
  }

  body {
    background: #f6f8fc;
    color: #111827;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  button,
  input {
    font: inherit;
  }

  button {
    cursor: pointer;
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  img {
    display: block;
    max-width: 100%;
  }

  .pwm-root {
    min-height: 100vh;
    background:
      radial-gradient(circle at 88% 4%, rgba(37, 99, 235, .09), transparent 25%),
      linear-gradient(180deg, #f8fbff 0%, #f4f7fc 100%);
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
    background: #ffffff;
    border-right: 1px solid #e2e8f0;
  }

  .pwm-brand {
    height: 74px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 24px;
    border-bottom: 1px solid #e2e8f0;
  }

  .pwm-logo {
    width: 40px;
    height: 40px;
    border-radius: 999px;
    object-fit: cover;
  }

  .pwm-brand-name {
    font-size: 16px;
    font-weight: 900;
    color: #0f172a;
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
    color: #1f2937;
    text-align: left;
    font-size: 14px;
    font-weight: 600;
  }

  .pwm-nav-item:hover {
    background: #f1f5f9;
  }

  .pwm-nav-item.active {
    background: linear-gradient(100deg, #2563eb, #1d4ed8);
    color: #ffffff;
  }

  .pwm-main {
    min-width: 0;
    flex: 1;
  }

  .pwm-header {
    height: 58px;
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    padding: 0 20px;
    background: rgba(255, 255, 255, .94);
    border-bottom: 1px solid #e2e8f0;
    backdrop-filter: blur(10px);
  }

  .pwm-back {
    border: 0;
    border-radius: 9px;
    background: transparent;
    padding: 9px 12px;
    color: #1d4ed8;
    font-size: 13px;
    font-weight: 800;
  }

  .pwm-back:hover {
    background: #eaf2ff;
  }

  .pwm-content {
    width: 100%;
    max-width: 1160px;
    margin: 0 auto;
    padding: 22px 16px 36px;
  }

  .pwm-panel {
    padding: 22px;
    border: 1px solid #d9e5f5;
    border-radius: 20px;
    background:
      radial-gradient(circle at 100% 0%, rgba(96, 165, 250, .10), transparent 28%),
      #ffffff;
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
    color: #0f172a;
  }

  .pwm-count {
    padding: 7px 10px;
    border-radius: 999px;
    background: #eaf2ff;
    color: #1d4ed8;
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
    border: 1px solid #d9e5f4;
    border-radius: 20px;
    background: #ffffff;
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
    color: #0f172a;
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
    border: 1px solid #e5edf8;
    border-radius: 14px;
    background: #eff5ff;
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
    color: #1d4ed8;
    font-size: 22px;
    font-weight: 950;
  }

  .pwm-subtitle {
    min-height: 34px;
    margin: 12px 0 0;
    color: #64748b;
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
    background: #f8fbff;
    color: #1d4ed8;
  }

  .pwm-study:hover {
    background: #eaf2ff;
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
    min-height: 320px;
    margin-top: 20px;
    display: grid;
    place-items: center;
    text-align: center;
    border: 1px dashed #b9cae3;
    border-radius: 16px;
    background: #f8fbff;
    padding: 24px;
  }

  .pwm-empty h2 {
    margin: 0;
    font-size: 20px;
    color: #0f172a;
  }

  .pwm-empty p {
    margin: 8px 0 0;
    color: #64748b;
    font-size: 13px;
  }

  .pwm-empty button {
    margin-top: 18px;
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

  @media (max-width: 1000px) {
    .pwm-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 820px) {
    .pwm-sidebar {
      display: none;
    }

    .pwm-content {
      padding: 14px 12px 26px;
    }
  }

  @media (max-width: 620px) {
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

  return (
    parts.map((item) => item.charAt(0).toUpperCase()).join("") || "PW"
  );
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

  const selectedId =
    window.localStorage.getItem("selected_batch") || "";

  let summaryId = "";

  try {
    const raw = window.localStorage.getItem(
      SELECTED_BATCH_SUMMARY_KEY
    );

    const summary = raw ? (JSON.parse(raw) as Batch) : null;
    summaryId = summary ? batchIdOf(summary) : "";
  } catch {}

  if (selectedId === batchId || summaryId === batchId) {
    window.localStorage.removeItem("selected_batch");
    window.localStorage.removeItem(
      SELECTED_BATCH_SUMMARY_KEY
    );

    document.cookie =
      "selected_batch=; Path=/; Max-Age=0; SameSite=Lax; Secure";
  }
}

export default function MyBatchesPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [ready, setReady] = useState(false);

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

  const countLabel = useMemo(
    () => `${batches.length} enrolled`,
    [batches.length]
  );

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

      router.push(
        `/study/batches/${encodeURIComponent(id)}`
      );
    },
    [router]
  );

  const unenroll = useCallback((batch: Batch) => {
    const id = batchIdOf(batch);

    if (!id) return;

    const current = readEnrolledBatches();
    const next = current.filter(
      (item) => batchIdOf(item) !== id
    );

    setBatches(writeEnrolledBatches(next));
    clearSelectedBatchIfNeeded(id);
  }, []);

  return (
    <div className="pwm-root">
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />

      <div className="pwm-shell">
        <aside className="pwm-sidebar">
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
              onClick={() => router.push("/study")}
            >
              {Icons.book({ size: 18 })}
              <span>Study</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item"
              onClick={() => router.push("/study/batches")}
            >
              {Icons.batches({ size: 18 })}
              <span>Batches</span>
            </button>

            <button
              type="button"
              className="pwm-nav-item active"
            >
              {Icons.cap({ size: 18 })}
              <span>My Batches</span>
            </button>
          </nav>
        </aside>

        <main className="pwm-main">
          <header className="pwm-header">
            <button
              type="button"
              className="pwm-back"
              onClick={() => router.push("/study/batches")}
            >
              ← Back to Batches
            </button>
          </header>

          <section className="pwm-content">
            <div className="pwm-panel">
              <div className="pwm-title-row">
                <h1 className="pwm-title">My Batches</h1>
                <span className="pwm-count">
                  {countLabel}
                </span>
              </div>

              {!ready ? null : batches.length ? (
                <div className="pwm-grid">
                  {batches.map((batch) => {
                    const id = batchIdOf(batch);
                    const title = batchNameOf(batch);
                    const image = batchImageOf(batch);
                    const subtitle =
                      batchSubtitleOf(batch) ||
                      "Your enrolled batch";

                    return (
                      <article key={id} className="pwm-card">
                        <h2 className="pwm-card-title">
                          {title}
                        </h2>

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

                        <p className="pwm-subtitle">
                          {subtitle}
                        </p>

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
                  <div>
                    <h2>No enrolled batches</h2>
                    <p>
                      Batches page par Enroll Now click karoge,
                      wahi batch yahan dikh jayega.
                    </p>

                    <button
                      type="button"
                      onClick={() =>
                        router.push("/study/batches")
                      }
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
