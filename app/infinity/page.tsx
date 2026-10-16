"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import "./infinity.css";

type Chapter = {
  id: string;
  name: string;
  lectureCount: number | null;
};

type ChapterPage = {
  chapters: Chapter[];
  page: number;
  limit: number;
  total: number | null;
  hasMore: boolean;
};

const DEFAULT_PROGRAM_ID = "62cd3a81c521a200190acaca";
const DEFAULT_SUBJECT_ID = "62cd3aa091598500118968bf";

function cleanToken(value: string): string {
  return value.trim().replace(/^Bearer\s+/i, "").trim();
}

export default function InfinityPage() {
  const [programId, setProgramId] = useState(DEFAULT_PROGRAM_ID);
  const [subjectId, setSubjectId] = useState(DEFAULT_SUBJECT_ID);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [limit, setLimit] = useState(10);
  const [result, setResult] = useState<ChapterPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadChapters(targetPage: number) {
    if (loading) return;

    if (!/^[a-f0-9]{24}$/i.test(programId.trim()) ||
        !/^[a-f0-9]{24}$/i.test(subjectId.trim())) {
      setError("Program ID aur Subject ID 24-character hexadecimal hone chahiye.");
      setResult(null);
      return;
    }
    if (!cleanToken(token)) {
      setError("Apne PW account ka valid Bearer token daalo.");
      setResult(null);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/infinity", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId: programId.trim(),
          subjectId: subjectId.trim(),
          token: cleanToken(token),
          page: targetPage,
          limit
        })
      });
      const payload: unknown = await response.json();
      const responseObject = payload && typeof payload === "object"
        ? payload as Record<string, unknown> : {};
      if (!response.ok || responseObject.success !== true) {
        const message = typeof responseObject.error === "string"
          ? responseObject.error : "Chapters load nahi ho paaye.";
        throw new Error(message);
      }
      const data = responseObject.data as ChapterPage | undefined;
      if (!data || !Array.isArray(data.chapters)) {
        throw new Error("Server se galat chapter list mili.");
      }
      setResult(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Network error. Dobara try karo.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void loadChapters(1);
  }

  const totalLabel = result?.total === null || result?.total === undefined
    ? "Not available" : String(result.total);
  const isEmpty = result !== null && result.chapters.length === 0;

  return (
    <main className="infinity-shell">
      <div className="infinity-glow infinity-glow-one" aria-hidden="true" />
      <div className="infinity-glow infinity-glow-two" aria-hidden="true" />

      <div className="infinity-container">
        <header className="infinity-topbar">
          <Link href="/study" className="infinity-brand" aria-label="Go to PW MAX Study">
            <span className="infinity-brand-mark">∞</span>
            <span>PW MAX <strong>INFINITY</strong></span>
          </Link>
          <Link href="/study" className="infinity-back">← Back to Study</Link>
        </header>

        <section className="infinity-hero">
          <span className="infinity-kicker"><span className="infinity-dot" /> CHAPTER EXPLORER</span>
          <h1>Every chapter.<br /><span>One clean view.</span></h1>
          <p>Explore authorized PW program chapters with a fast, focused, mobile-friendly browser.</p>
          <div className="infinity-features" aria-label="Features">
            <span>◈ Secure session token</span>
            <span>◈ Quick pagination</span>
            <span>◈ Clean chapter list</span>
          </div>
        </section>

        <section className="infinity-panel" aria-labelledby="infinity-search-title">
          <div className="infinity-panel-heading">
            <div>
              <span className="infinity-eyebrow">CONNECT YOUR LIBRARY</span>
              <h2 id="infinity-search-title">Find chapters</h2>
            </div>
            <span className="infinity-pill">PW API v2</span>
          </div>

          <form onSubmit={handleSubmit} className="infinity-form" autoComplete="off">
            <div className="infinity-field-grid">
              <label className="infinity-field">
                <span>Program ID</span>
                <input
                  type="text"
                  value={programId}
                  onChange={(event) => { setProgramId(event.target.value); setResult(null); }}
                  spellCheck={false}
                  placeholder="24-character program ID"
                  maxLength={24}
                  required
                  aria-label="PW program ID"
                />
              </label>
              <label className="infinity-field">
                <span>Subject ID</span>
                <input
                  type="text"
                  value={subjectId}
                  onChange={(event) => { setSubjectId(event.target.value); setResult(null); }}
                  spellCheck={false}
                  placeholder="24-character subject ID"
                  maxLength={24}
                  required
                  aria-label="PW subject ID"
                />
              </label>
            </div>

            <label className="infinity-field">
              <span>Your PW Bearer token</span>
              <span className="infinity-token-row">
                <input
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="Paste your own authorized PW token"
                  required
                  aria-label="PW bearer token"
                />
                <button type="button" className="infinity-reveal" onClick={() => setShowToken(!showToken)}>
                  {showToken ? "Hide" : "Show"}
                </button>
              </span>
            </label>

            <p className="infinity-security">
              🔒 Token sirf is request mein use hoga. Browser storage ya URL mein save nahi hota.
              Sirf apne account ka authorized token use karein.
            </p>

            <div className="infinity-form-footer">
              <label className="infinity-page-size">
                <span>Per page</span>
                <select value={limit} onChange={(event) => { setLimit(Number(event.target.value)); setResult(null); }}>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                </select>
              </label>
              <button type="submit" className="infinity-primary" disabled={loading}>
                {loading ? "Loading chapters…" : "Explore Chapters"} <span aria-hidden="true">→</span>
              </button>
            </div>
          </form>
        </section>

        {error && (
          <div className="infinity-alert" role="alert">
            <span aria-hidden="true">!</span>
            <p>{error}</p>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
          </div>
        )}

        <section className="infinity-results" aria-live="polite">
          <div className="infinity-results-top">
            <div>
              <span className="infinity-eyebrow">YOUR LIBRARY</span>
              <h2>Chapters {result && <span className="infinity-count">{result.chapters.length}</span>}</h2>
            </div>
            {result && <div className="infinity-page-meta">Page {result.page} · Total: {totalLabel}</div>}
          </div>

          {!result && !loading && (
            <div className="infinity-empty">
              <div className="infinity-empty-icon">∞</div>
              <h3>Ready when you are</h3>
              <p>Enter your account token above and explore chapters from the selected subject.</p>
            </div>
          )}

          {loading && (
            <div className="infinity-loading" role="status">
              <span className="infinity-spinner" />
              Fetching chapters securely…
            </div>
          )}

          {!loading && isEmpty && (
            <div className="infinity-empty">
              <div className="infinity-empty-icon">⌕</div>
              <h3>No chapters found</h3>
              <p>Try another subject or go back to an earlier page.</p>
            </div>
          )}

          {!loading && result && result.chapters.length > 0 && (
            <>
              <div className="infinity-chapters">
                {result.chapters.map((chapter, index) => (
                  <article className="infinity-chapter" key={chapter.id + ":" + index}>
                    <span className="infinity-chapter-index">
                      {String((result.page - 1) * result.limit + index + 1).padStart(2, "0")}
                    </span>
                    <div className="infinity-chapter-details">
                      <h3>{chapter.name}</h3>
                      <p>Chapter · {chapter.id}</p>
                    </div>
                    {chapter.lectureCount !== null && (
                      <span className="infinity-lecture-count">{chapter.lectureCount} lectures</span>
                    )}
                    <span className="infinity-chapter-mark" aria-hidden="true">↗</span>
                  </article>
                ))}
              </div>
              <nav className="infinity-pagination" aria-label="Chapter pages">
                <button
                  type="button"
                  disabled={result.page <= 1 || loading}
                  onClick={() => void loadChapters(result.page - 1)}
                >← Previous</button>
                <span>Page <strong>{result.page}</strong></span>
                <button
                  type="button"
                  disabled={!result.hasMore || loading}
                  onClick={() => void loadChapters(result.page + 1)}
                >Next →</button>
              </nav>
            </>
          )}
        </section>

        <footer className="infinity-footer">
          <span>∞ PW MAX INFINITY</span>
          <span>For your own authorized PW account · Not affiliated with PW</span>
        </footer>
      </div>
    </main>
  );
}
