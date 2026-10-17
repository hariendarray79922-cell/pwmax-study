"use client";

import { useState } from "react";

export type KhazanaMaterialTab = "Lectures" | "Notes" | "Dpp's" | "Dpp's Sol";
export type KhazanaMaterialItem = {
  id: string;
  title: string;
  type?: string;
  duration?: string;
  subtitle?: string;
  url?: string;
};
export type KhazanaMaterialCategory = {
  id: string;
  title: string;
  tab: KhazanaMaterialTab;
};

type Props = {
  categories: KhazanaMaterialCategory[];
  selectedId: string | null;
  items: KhazanaMaterialItem[];
  loading: boolean;
  onSelect: (id: string) => void;
};

const TABS: KhazanaMaterialTab[] = ["Lectures", "Notes", "Dpp's", "Dpp's Sol"];
function isAuthorizedDocumentLink(url: string | undefined): url is string {
  if (!url) return false;
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" &&
      (parsed.hostname === "pw.live" || parsed.hostname.endsWith(".pw.live") ||
       parsed.hostname === "penpencil.co" || parsed.hostname.endsWith(".penpencil.co") ||
       parsed.hostname === "pwmax.live" || parsed.hostname.endsWith(".pwmax.live"));
  } catch {
    return false;
  }
}

function ResourceIcon({isLecture}: {isLecture: boolean}) {
  return isLecture ? (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m10 8 6 4-6 4z" />
    </svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h6" />
    </svg>
  );
}

function MaterialCard({item, category}: {
  item: KhazanaMaterialItem; category: KhazanaMaterialTab
}) {
  const isLecture = category === "Lectures";
  const [notice, setNotice] = useState(false);
  const accessibleUrl = isAuthorizedDocumentLink(item.url) ? item.url : "";
  const meta = isLecture
    ? [item.duration, "Lecture"].filter(Boolean).join(" · ")
    : category === "Notes" ? "Notes PDF"
    : category === "Dpp's" ? "DPP PDF" : "DPP Solution";

  return (
    <article className={"ilm-material-card attachment-item " + (isLecture ? "ilm-material-lecture" : "ilm-material-document")}>
      <span className="ilm-material-icon attachment-item-icon"><ResourceIcon isLecture={isLecture} /></span>
      <div className="ilm-material-copy attachment-item-copy">
        <strong title={item.title}>{item.title}</strong>
        <small>{meta}</small>
        {notice && <small className="ilm-material-notice" role="status">Available after authorized access</small>}
      </div>
      {accessibleUrl ? (
        <a className="ilm-material-action" href={accessibleUrl} target="_blank"
          rel="noopener noreferrer" aria-label={(isLecture ? "Watch " : "Open ") + item.title}>
          {isLecture ? "Watch" : "Open"} <span aria-hidden="true">↗</span>
        </a>
      ) : (
        <button type="button" className="ilm-material-locked"
          onClick={() => setNotice((prev) => !prev)}
          aria-label={"Access status for " + item.title}
          title="A valid authorized content URL is required">
          <span aria-hidden="true">⌁</span> Access
        </button>
      )}
    </article>
  );
}

export default function KhazanaMaterials({
  categories, selectedId, items, loading, onSelect
}: Props) {
  const selected = categories.find((entry) => entry.id === selectedId);
  return (
    <section className="ilm-materials" aria-label="Khazana study materials">
      <div className="ilm-material-tabs" role="tablist" aria-label="Study material categories">
        {TABS.map((tab) => {
          const category = categories.find((item) => item.tab === tab);
          const active = category?.id === selectedId;
          return (
            <button key={tab} type="button" role="tab" aria-selected={Boolean(active)}
              className={"ilm-material-tab" + (active ? " active" : "")}
              disabled={!category} onClick={() => category && onSelect(category.id)}>
              <span>{tab}</span>
            </button>
          );
        })}
      </div>
      {!selected && (
        <div className="ilm-material-empty">Choose a category to view its materials.</div>
      )}
      {selected && (
        <>
          <div className="ilm-material-section-title">
            <h4>{selected.tab}</h4>
            {!loading && <span>{items.length} items</span>}
          </div>
          {loading ? (
            <div className="ilm-material-loading" role="status">Loading {selected.tab}…</div>
          ) : items.length > 0 ? (
            <div className="ilm-material-list" role="list">
              {items.map((item) => (
                <div key={item.id} role="listitem">
                  <MaterialCard item={item} category={selected.tab} />
                </div>
              ))}
            </div>
          ) : (
            <div className="ilm-material-empty">No {selected.tab} available in this section.</div>
          )}
        </>
      )}
    </section>
  );
}
