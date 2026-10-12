"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StudySidebar from "../../../components/StudySidebar";
import { tryPublicBatchSubjectsPilot } from "../../../lib/public-subjects-pilot";

const PUBLIC_API_BASE = "https://api.pwmax.live";

type BatchContext = {
  routeBatchId: string;
  apiBatchId: string;
  name: string;
};

type BookItem = {
  id: string;
  bookId: string;
  title: string;
  edition: string;
  imageUrl: string;
  locked: boolean;
  subjectId: string;
  subjectSlug: string;
  subjectName: string;
};

function firstText(...values: any[]) {
  for (const value of values) {
    if (value === 0) return "0";
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function safeParse(raw: string | null) {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function selectedCookie() {
  if (typeof document === "undefined") return "";
  const row = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("selected_batch="));
  if (!row) return "";
  try {
    return decodeURIComponent(row.slice("selected_batch=".length));
  } catch {
    return row.slice("selected_batch=".length);
  }
}

function readSelectedBatch(): BatchContext | null {
  if (typeof window === "undefined") return null;

  const summary =
    safeParse(localStorage.getItem("pwmax:selected-batch-summary")) ||
    safeParse(localStorage.getItem("pwmax_selected_batch_object")) ||
    {};

  const selectedId = firstText(
    localStorage.getItem("selected_batch"),
    localStorage.getItem("pwmax:selected-batch-id"),
    localStorage.getItem("pwmax_selected_batch"),
    localStorage.getItem("pwmax_selected_schedule_batch"),
    selectedCookie()
  );

  let fallback: any = null;
  if (!selectedId && !firstText(summary?.id, summary?.batchId)) {
    for (const key of ["pwmax:enrolled-batches", "enrolled_batches", "pwmax_enrolled_batches"]) {
      const rows = safeParse(localStorage.getItem(key));
      if (Array.isArray(rows) && rows.length) {
        fallback = rows[0];
        break;
      }
    }
  }

  const source = firstText(summary?.id, summary?.batchId) ? summary : fallback || summary;
  const routeBatchId = firstText(
    source?.id,
    source?._id,
    source?.routeBatchId,
    source?.batchId,
    selectedId
  );
  const apiBatchId = firstText(
    source?.scheduleBatchId,
    source?.externalId,
    source?.batchId,
    source?.batch_id,
    selectedId,
    routeBatchId
  );

  if (!routeBatchId || !apiBatchId) return null;

  return {
    routeBatchId,
    apiBatchId,
    name: firstText(source?.name, source?.title, "Selected Batch"),
  };
}

function extractArray(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  for (const value of [
    payload?.data,
    payload?.items,
    payload?.subjects,
    payload?.books,
    payload?.data?.books,
    payload?.data?.items,
  ]) {
    if (Array.isArray(value)) return value;
  }
  return [];
}

function subjectIdOf(row: any) {
  return firstText(
    row?._id,
    row?.id,
    row?.subjectId,
    row?.batchSubjectId,
    row?.subject?._id,
    row?.subject?.id
  );
}

function subjectSlugOf(row: any) {
  return firstText(
    row?.slug,
    row?.subjectSlug,
    row?.subject?.slug,
    row?.subject?.subjectSlug,
    subjectIdOf(row)
  );
}

function subjectNameOf(row: any) {
  return firstText(
    row?.name,
    row?.title,
    row?.subjectName,
    typeof row?.subject === "string" ? row.subject : "",
    row?.subject?.name,
    row?.subject?.title,
    "Subject"
  );
}

function normalizeBook(raw: any, subject: any, index: number): BookItem {
  const bookId = firstText(raw?.bookId, raw?.book_id, raw?.id, raw?._id, `book-${index + 1}`);
  const access = firstText(raw?.access, raw?.accessStatus, raw?.status).toUpperCase();

  return {
    id: bookId,
    bookId,
    title: firstText(raw?.name, raw?.title, raw?.bookName, raw?.displayName, `Digital Book ${index + 1}`),
    edition: firstText(raw?.edition, raw?.subtitle, raw?.subTitle, raw?.author, raw?.publisher),
    imageUrl: firstText(
      raw?.imageUrl,
      raw?.coverImageUrl,
      raw?.coverImage?.fullUrl,
      raw?.coverImage?.url,
      raw?.thumbnailUrl,
      raw?.image?.fullUrl,
      raw?.image?.url
    ),
    locked: Boolean(
      raw?.isLocked === true ||
      raw?.locked === true ||
      access === "LOCKED" ||
      (
        raw?.isPaid === true &&
        raw?.isPurchased !== true &&
        raw?.isAccessible !== true &&
        raw?.hasAccess !== true
      )
    ),
    subjectId: subjectIdOf(subject),
    subjectSlug: subjectSlugOf(subject),
    subjectName: subjectNameOf(subject),
  };
}

export default function NativeDigitalBooksPage() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [batch, setBatch] = useState<BatchContext | null>(null);
  const [books, setBooks] = useState<BookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scanned, setScanned] = useState({ done: 0, total: 0 });

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError("");
    setBooks([]);
    setScanned({ done: 0, total: 0 });

    const current = readSelectedBatch();
    setBatch(current);

    if (!current) {
      setLoading(false);
      return;
    }

    try {
      let subjectPayload: any = await tryPublicBatchSubjectsPilot(current.apiBatchId);
      if (!subjectPayload) {
        const subjectResponse = await fetch(
          `${PUBLIC_API_BASE}/api/batch-subjects?batchId=${encodeURIComponent(current.apiBatchId)}`,
          { credentials: "omit", cache: "default" }
        );
        subjectPayload = await subjectResponse.json().catch(() => null);
        if (!subjectResponse.ok) {
          throw new Error(firstText(subjectPayload?.message, subjectPayload?.error, "Could not load subjects."));
        }
      }

      const subjects = extractArray(subjectPayload).filter((row) => subjectIdOf(row));
      setScanned({ done: 0, total: subjects.length });

      const found: BookItem[] = [];
      const seen = new Set<string>();

      // Keep requests bounded so large batches do not hammer the worker.
      for (let start = 0; start < subjects.length; start += 5) {
        const group = subjects.slice(start, start + 5);

        const results = await Promise.all(
          group.map(async (subject) => {
            const subjectId = subjectIdOf(subject);
            const subjectSlug = subjectSlugOf(subject);
            const query = new URLSearchParams({
              batchId: current.apiBatchId,
              subjectId,
              batchSubjectId: subjectId,
              subjectSlug,
              page: "1",
              limit: "50",
            });

            try {
              const response = await fetch(
                `${PUBLIC_API_BASE}/api/digital-books?${query.toString()}`,
                { credentials: "omit", cache: "no-cache" }
              );
              const payload = await response.json().catch(() => null);
              if (!response.ok) return [] as BookItem[];
              return extractArray(payload).map((row, index) =>
                normalizeBook(row, subject, index)
              );
            } catch {
              return [] as BookItem[];
            }
          })
        );

        for (const rows of results) {
          for (const book of rows) {
            const key = firstText(book.bookId, book.id);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            found.push(book);
          }
        }

        setScanned({
          done: Math.min(start + group.length, subjects.length),
          total: subjects.length,
        });
        setBooks([...found]);
      }
    } catch (reason: any) {
      setError(firstText(reason?.message, "Could not load digital books."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  const grouped = useMemo(() => {
    const map = new Map<string, BookItem[]>();
    for (const book of books) {
      const key = book.subjectName || "Books";
      const rows = map.get(key) || [];
      rows.push(book);
      map.set(key, rows);
    }
    return Array.from(map.entries());
  }, [books]);

  function openBook(book: BookItem) {
    if (!batch || book.locked) return;

    try {
      sessionStorage.setItem(
        `pwmax:digital-book:${book.bookId}`,
        JSON.stringify({
          bookId: book.bookId,
          title: book.title,
          imageUrl: book.imageUrl,
          subjectId: book.subjectId,
          subjectSlug: book.subjectSlug,
          batchId: batch.apiBatchId,
        })
      );
    } catch {}

    const q = new URLSearchParams({
      batchId: batch.apiBatchId,
      routeBatchId: batch.routeBatchId,
      subjectId: book.subjectId,
      batchSubjectId: book.subjectId,
      bookId: book.bookId,
      bookName: book.title,
      subjectName: book.subjectName,
    });
    if (book.imageUrl) q.set("bookImage", book.imageUrl);

    router.push(
      `/study/batches/${encodeURIComponent(batch.routeBatchId)}/subjects/${encodeURIComponent(book.subjectSlug)}/digital-books/${encodeURIComponent(book.bookId)}?${q.toString()}`
    );
  }

  return (
    <div className="books-root" data-pw-version="native-sidebar-books-v1">
      <style>{CSS}</style>
      <StudySidebar open={menuOpen} onClose={() => setMenuOpen(false)} />

      <main className="books-main">
        <header className="books-top">
          <div className="top-left">
            <button className="hamb" type="button" onClick={() => setMenuOpen(true)} aria-label="Open navigation">☰</button>
            <Link href="/study">‹ Back</Link>
            <span>Digital Books</span>
          </div>
          {batch ? <span className="batch-pill">{batch.name}</span> : null}
        </header>

        <div className="books-wrap">
          <section className="hero">
            <div>
              <small>PW MAX LIBRARY</small>
              <h1>Digital Books</h1>
              <p>Books from your selected batch, loaded from the same PW book source used inside subjects.</p>
            </div>
            {!loading && batch ? <button className="refresh" type="button" onClick={() => void loadBooks()}>Refresh</button> : null}
          </section>

          {!batch && !loading ? (
            <section className="state">
              <div className="state-icon">📚</div>
              <h2>Select a batch first</h2>
              <p>Open one of your batches, then Digital Books will show that batch's native PW books here.</p>
              <Link className="primary" href="/study/mybatches">Open My Batches</Link>
            </section>
          ) : loading ? (
            <section className="state">
              <div className="spinner" />
              <h2>Loading digital books…</h2>
              <p>
                {scanned.total
                  ? `Checking subjects ${scanned.done}/${scanned.total}`
                  : "Finding subjects in your selected batch"}
              </p>
            </section>
          ) : error ? (
            <section className="state error-state">
              <div className="state-icon">!</div>
              <h2>Could not load Digital Books</h2>
              <p>{error}</p>
              <button className="primary button-reset" type="button" onClick={() => void loadBooks()}>Retry</button>
            </section>
          ) : books.length === 0 ? (
            <section className="state">
              <div className="state-icon">📖</div>
              <h2>No Digital Books in this batch</h2>
              <p>The selected batch currently has no subject-linked digital books from PW.</p>
              <Link className="primary" href={batch ? `/study/batches/${encodeURIComponent(batch.routeBatchId)}` : "/study/mybatches"}>Back to Batch</Link>
            </section>
          ) : (
            <div className="groups">
              {grouped.map(([subjectName, rows]) => (
                <section className="group" key={subjectName}>
                  <div className="group-title">
                    <h2>{subjectName}</h2>
                    <span>{rows.length} {rows.length === 1 ? "book" : "books"}</span>
                  </div>

                  <div className="book-grid">
                    {rows.map((book) => (
                      <button
                        key={`${book.subjectId}-${book.bookId}`}
                        type="button"
                        className={book.locked ? "book-card locked" : "book-card"}
                        onClick={() => openBook(book)}
                        disabled={book.locked}
                      >
                        <div className="cover">
                          {book.imageUrl ? <img src={book.imageUrl} alt="" loading="lazy" decoding="async" /> : <div className="cover-fallback">📘</div>}
                          {book.locked ? <span className="lock">🔒 Locked</span> : null}
                        </div>
                        <div className="book-copy">
                          <h3>{book.title}</h3>
                          {book.edition ? <p>{book.edition}</p> : null}
                          <span>{book.locked ? "Locked" : "Open book →"}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#f7f9fc}
.books-root{min-height:100dvh;display:flex;background:#f7f9fc;color:#0f172a;font-family:Inter,Arial,system-ui,sans-serif}
.books-main{min-width:0;flex:1}
.books-top{height:64px;position:sticky;top:0;z-index:80;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 20px;background:rgba(255,255,255,.94);border-bottom:1px solid #dfe7f1;backdrop-filter:blur(12px)}
.top-left{display:flex;align-items:center;gap:13px}.top-left a{color:#334155;text-decoration:none;font-weight:750;font-size:14px}.top-left>span{padding-left:12px;border-left:1px solid #dbe4ef;font-size:14px;font-weight:800}
.hamb{display:none;border:0;background:transparent;font-size:22px;cursor:pointer}.batch-pill{max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:7px 11px;border-radius:999px;background:#eef4ff;color:#2559c7;font-size:12px;font-weight:750}
.books-wrap{width:min(1180px,calc(100% - 32px));margin:auto;padding:22px 0 44px}
.hero{display:flex;justify-content:space-between;align-items:end;gap:20px;padding:10px 2px 22px}.hero small{font-size:11px;letter-spacing:.14em;color:#2563eb;font-weight:900}.hero h1{margin:6px 0 5px;font-size:30px;letter-spacing:-.8px}.hero p{margin:0;color:#64748b;font-size:14px;line-height:1.55}
.refresh{border:1px solid #cfdbeb;background:#fff;color:#1e293b;padding:9px 14px;border-radius:10px;font-weight:750;cursor:pointer}
.state{min-height:430px;border:1px solid #dfe7f1;border-radius:18px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:34px;box-shadow:0 10px 34px rgba(15,23,42,.04)}
.state-icon{font-size:40px}.state h2{margin:13px 0 6px;font-size:20px}.state p{margin:0 0 18px;max-width:520px;color:#64748b;line-height:1.55;font-size:14px}.spinner{width:38px;height:38px;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:spin .75s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.primary{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 15px;border-radius:10px;background:#2563eb;color:#fff!important;text-decoration:none;font-size:13px;font-weight:800;border:0;cursor:pointer}.button-reset{font-family:inherit}
.groups{display:grid;gap:28px}.group{display:grid;gap:12px}.group-title{display:flex;align-items:center;justify-content:space-between;padding:0 2px}.group-title h2{margin:0;font-size:18px}.group-title span{font-size:12px;color:#64748b}
.book-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px}
.book-card{appearance:none;border:1px solid #dfe7f1;border-radius:16px;background:#fff;overflow:hidden;text-align:left;padding:0;cursor:pointer;color:inherit;box-shadow:0 8px 28px rgba(15,23,42,.045);transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease}
.book-card:hover:not(:disabled){transform:translateY(-2px);border-color:#b9cbea;box-shadow:0 14px 34px rgba(37,99,235,.10)}.book-card:disabled{cursor:not-allowed;opacity:.7}
.cover{position:relative;aspect-ratio:4/5;background:#eef2f7;display:flex;align-items:center;justify-content:center;overflow:hidden}.cover img{width:100%;height:100%;object-fit:cover}.cover-fallback{font-size:54px}.lock{position:absolute;right:8px;top:8px;padding:5px 7px;border-radius:8px;background:rgba(15,23,42,.84);color:#fff;font-size:10px;font-weight:800}
.book-copy{padding:12px}.book-copy h3{margin:0;font-size:14px;line-height:1.4;min-height:39px}.book-copy p{margin:5px 0 0;color:#64748b;font-size:11px;line-height:1.4}.book-copy>span{display:block;margin-top:9px;color:#2563eb;font-size:11px;font-weight:800}
.error-state .state-icon{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:#fef2f2;color:#dc2626;font-weight:900;font-size:22px}
html[data-pw-theme="dark"] body,html[data-pw-theme="dark"] .books-root{background:#0b1220;color:#f8fafc}html[data-pw-theme="dark"] .books-top,html[data-pw-theme="dark"] .state,html[data-pw-theme="dark"] .book-card{background:#111827;border-color:#2b3a52}html[data-pw-theme="dark"] .top-left a,html[data-pw-theme="dark"] .hero p,html[data-pw-theme="dark"] .state p,html[data-pw-theme="dark"] .group-title span,html[data-pw-theme="dark"] .book-copy p{color:#b7c3d4}html[data-pw-theme="dark"] .refresh{background:#111827;border-color:#334155;color:#f8fafc}
@media(max-width:900px){.hamb{display:block}.books-top{padding:0 12px}.batch-pill{max-width:42%}.books-wrap{width:calc(100% - 18px);padding-top:14px}.hero{display:block}.refresh{margin-top:14px}.book-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.cover{aspect-ratio:4/5}}
@media(max-width:480px){.batch-pill{display:none}.hero h1{font-size:26px}.book-copy{padding:10px}.book-copy h3{font-size:13px}.state{min-height:360px;padding:24px 18px}}
`;
