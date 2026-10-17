"use client";

import React, { useEffect, useMemo, useState } from "react";
import "./infinityLearning.css";
import { fetchPublicKhazanaCatalog } from "../lib/public-khazana-catalog";

type Level = "overview" | "subjects" | "chapters" | "topics" | "subtopics" | "contents";
type Item = { id: string; title: string; subtitle?: string; type?: string; section?: string; duration?: string; url?: string };
type Selection = { id: string; title: string };
type ApiResult = {
  success: boolean;
  code?: string;
  message?: string;
  level?: Level;
  page?: number;
  hasMore?: boolean;
  items?: Item[];
  program?: { id: string; title: string };
  source?: string;
  authMode?: string;
};
type ContentTab = "Lectures" | "Lecture Notes" | "DPP PDF" | "DPP Solution" | "Resources";

const LEVELS: Level[] = ["overview", "subjects", "chapters", "topics", "subtopics", "contents"];
const CONTENT_TABS: ContentTab[] = ["Lectures", "Lecture Notes", "DPP PDF", "DPP Solution", "Resources"];
const ID_PATTERN = /^[a-f0-9]{24}$/i;

function categoryFor(title: string): ContentTab {
  const label = String(title || "").toLowerCase();
  if (/dpp.*(sol|answer)|(?:solution|answer).*dpp/i.test(label)) return "DPP Solution";
  if (/dpp|practice[\s-]*sheet/i.test(label)) return "DPP PDF";
  if (/note|pdf.*lecture/i.test(label)) return "Lecture Notes";
  if (/lecture|video/i.test(label)) return "Lectures";
  return "Resources";
}

export default function InfinityLearningPanel({
  batchId,
  batchName
}: {
  batchId: string;
  batchName: string;
}) {
  const [path, setPath] = useState<Selection[]>([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ApiResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [subtopicItems, setSubtopicItems] = useState<Item[]>([]);

  const level = LEVELS[Math.min(path.length, LEVELS.length - 1)];
  const currentTitle = path[path.length - 1]?.title || batchName || "Infinity Learning";

  useEffect(() => {
    setPath([]);
    setPage(1);
    setData(null);
    setError("");
    setSubtopicItems([]);
  }, [batchId]);

  useEffect(() => {
    if (!ID_PATTERN.test(batchId || "")) return;
    const controller = new AbortController();
    const search = new URLSearchParams({
      batchId,
      level,
      page: String(page),
      limit: "20"
    });
    if (path[1]) search.set("subjectId", path[1].id);
    if (path[2]) search.set("chapterId", path[2].id);
    if (path[3]) search.set("topicId", path[3].id);
    if (path[4]) search.set("subTopicId", path[4].id);
    setLoading(true);
    setError("");
    setData(null);
    fetch("/api/infinity-tree?" + search.toString(), {
      signal: controller.signal, cache: "no-store", credentials: "same-origin"
    })
      .then(async (response) => {
        const payload: ApiResult = await response.json();
        if (response.ok && payload.success === true) return payload;
        const originalError = payload.message || "Infinity API HTTP " + response.status;

        // The browser and Cloudflare Worker can have different provider access
        // outcomes. Try ONLY read-only catalogue metadata directly from the
        // current visitor's browser under the provider's normal CORS policy.
        // No D1 token, PW JWT, cookie, signed file or DRM URL is forwarded.
        if (level !== "overview" && [401, 403, 502, 503].includes(response.status)) {
          try {
            return await fetchPublicKhazanaCatalog(level, path, page, controller.signal);
          } catch (browserError: unknown) {
            if (controller.signal.aborted) throw browserError;
            const reason = browserError instanceof Error ? browserError.message
              : "Browser catalogue request failed.";
            throw new Error(originalError + " Browser fallback: " + reason);
          }
        }
        throw new Error(originalError);
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData(payload);
        if (level === "subtopics" && page === 1) setSubtopicItems(payload.items || []);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Unable to load Infinity Learning.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [batchId, path, level, page, refresh]);

  function openItem(item: Item | Selection) {
    if (!ID_PATTERN.test(item.id)) return;
    setPath((previous) => [...previous, { id: item.id, title: item.title }]);
    setPage(1);
  }

  function goBack(targetDepth = Math.max(0, path.length - 1)) {
    setPath((previous) => previous.slice(0, targetDepth));
    setPage(1);
  }

  const items = data?.items || [];
  const activeCategory = categoryFor(path[4]?.title || "");
  const categories = level === "subtopics" ? items : subtopicItems;
  const tabItems = useMemo(() =>
    CONTENT_TABS.map((name) => ({ name, item: categories.find((v) => categoryFor(v.title) === name) }))
      .filter((row): row is { name: ContentTab; item: Item } => Boolean(row.item)),
    [categories]);
  function selectCategory(item: Item) {
    if (!ID_PATTERN.test(item.id)) return;
    setPath((previous) => [...previous.slice(0, 4), { id: item.id, title: item.title }]);
    setPage(1);
  }
  const shownItems = level === "subtopics" ? [] : items;

  return (
    <section className="ilm-page" aria-label="Infinity Learning">
      <div className="ilm-card">
        <div className="ilm-heading">
          <div className="ilm-title-wrap">
            <span className="ilm-mark" aria-hidden="true">∞</span>
            <h2>Infinity Learning</h2>
          </div>
          {path.length > 0 && (
            <button type="button" className="ilm-back" onClick={() => goBack()}>← Back</button>
          )}
        </div>

        {path.length > 0 && (
          <nav className="ilm-breadcrumbs" aria-label="Khazana navigation">
            <button type="button" onClick={() => goBack(0)}>Khazana</button>
            {path.map((item, index) => (
              <React.Fragment key={item.id + index}>
                <span aria-hidden="true">/</span>
                {index === path.length - 1 ? (
                  <strong title={item.title}>{item.title}</strong>
                ) : (
                  <button type="button" onClick={() => goBack(index + 1)} title={item.title}>{item.title}</button>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}

        {level === "overview" && !loading && !error && data?.program && (
          <div className="ilm-program">
            <div className="ilm-program-label">Khazana Program</div>
            <div className="ilm-program-main">
              <div>
                <h3>{data.program.title || batchName || "Khazana Program"}</h3>
                <span>Explore subjects, chapters and resources</span>
              </div>
              <button type="button" className="ilm-open" onClick={() => openItem({
                id: data.program?.id || "",
                title: data.program?.title || "Khazana"
              })}>Open</button>
            </div>
          </div>
        )}

        {level !== "overview" && (
          <div className="ilm-section-head">
            <div>
              <h3>{currentTitle}</h3>
              <p>{level === "subjects" ? "Choose a subject" :
                level === "chapters" ? "Choose a chapter" :
                level === "topics" ? "Choose a topic" :
                level === "subtopics" ? "Choose a section" : "Study material"}</p>
            </div>
          </div>
        )}

        {loading && (
          <div className="ilm-loading" role="status">
            <span className="ilm-spinner" /> Loading {level === "overview" ? "program" : level}…
          </div>
        )}

        {error && (
          <div className="ilm-error" role="alert">
            <strong>{/403|401|access|auth/i.test(error) ? "Access requires attention" : "Unable to load Infinity"}</strong>
            <p>{error}</p>
            <p className="ilm-error-help">If both the server and direct browser request are denied, PW may require account entitlement or may not allow cross-origin access. No other account is used to bypass access controls.</p>
            <button type="button" className="ilm-retry" onClick={() => setRefresh((v) => v + 1)}>Retry</button>
          </div>
        )}

        {!loading && !error && level !== "overview" && data && (
          <>
            {data.source === "browser-public-metadata" && (
              <p className="ilm-catalog-source">Public Khazana catalogue loaded from your browser. Videos and PDF files require authorized access.</p>
            )}
            {data.source === "user-har-metadata-snapshot" && (
              <p className="ilm-catalog-source" role="status">
                Partial Khazana catalogue from the 16 Oct 2026 capture. These are saved names and IDs, not the complete live list.
                Videos, PDFs and any uncaptured chapters still require authorized access.
              </p>
            )}
            {(level === "subtopics" || level === "contents") && tabItems.length > 0 && (
              <div className="ilm-tabs" role="tablist" aria-label="Content types">
                {tabItems.map(({ name, item }) => (
                  <button key={item.id} type="button" role="tab"
                    aria-selected={level === "contents" && path[4]?.id === item.id}
                    className={level === "contents" && path[4]?.id === item.id ? "ilm-tab active" : "ilm-tab"}
                    onClick={() => selectCategory(item)}
                  >{name}</button>
                ))}
              </div>
            )}

            {level === "subtopics" && items.length > 0 && (
              <div className="ilm-empty">Choose Lectures, Lecture Notes, DPP PDF or DPP Solution above.</div>
            )}
            {shownItems.length === 0 && level !== "subtopics" && (
              <div className="ilm-empty">
                No {level === "contents" ? activeCategory.toLowerCase() : level} found on this page.
                {level === "contents" && " Try another resource tab."}
              </div>
            )}
            {level === "subtopics" && items.length === 0 && (
              <div className="ilm-empty">No content categories found on this page.</div>
            )}

            {shownItems.length > 0 && (
              <div className={
                level === "subjects" ? "ilm-subject-grid" :
                level === "chapters" || level === "topics" || level === "subtopics" ? "ilm-tile-grid" :
                "ilm-content-grid"
              }>
                {shownItems.map((item, index) => (
                  level === "subjects" ? (
                    <button className="ilm-subject" key={item.id + index} type="button" onClick={() => openItem(item)}>
                      <span className="ilm-subject-art" aria-hidden="true">
                        <span>∞</span><small>PW MAX</small>
                      </span>
                      <strong>{item.title}</strong>
                      <span>Explore →</span>
                    </button>
                  ) : level === "contents" ? (
                    <article className="ilm-file" key={item.id + index}>
                      <span className="ilm-file-icon" aria-hidden="true">▤</span>
                      <div><strong>{item.title}</strong><small>{item.duration || item.type || activeCategory}</small></div>
                      {item.url ? (
                        <a className="ilm-open" href={item.url} target="_blank" rel="noopener noreferrer">Open ↗</a>
                      ) : <span className="ilm-muted">Preview unavailable</span>}
                    </article>
                  ) : (
                    <button className="ilm-tile" key={item.id + index} type="button" onClick={() => openItem(item)}>
                      <span className="ilm-tile-accent" aria-hidden="true" />
                      <span className="ilm-tile-copy"><strong>{item.title}</strong>{item.subtitle && <small>{item.subtitle}</small>}</span>
                      <span aria-hidden="true">›</span>
                    </button>
                  )
                ))}
              </div>
            )}

            {(page > 1 || data.hasMore) && (
              <div className="ilm-pager">
                <button type="button" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
                <span>Page {page}</span>
                <button type="button" disabled={!data.hasMore} onClick={() => setPage((p) => p + 1)}>Next →</button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
