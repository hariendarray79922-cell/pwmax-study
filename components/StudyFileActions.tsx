"use client";

/**
 * Shared Study PDF actions. Browser downloads use a Blob when CORS allows it;
 * Android WebView uses a direct file link so its DownloadListener can respond.
 * The native APK still decides whether/how to save to its private offline library.
 */
export function StudyEyeIcon({ size = 19 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function StudyDownloadIcon({ size = 19 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5M5 20h14" />
    </svg>
  );
}

function resolvedFileUrl(raw: string): string {
  try {
    const url = new URL(raw, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function cleanFilename(value: string): string {
  const text = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim().slice(0, 120);
  return text || "PW-MAX-Document.pdf";
}

function clickLink(url: string, filename: string, openNewTab: boolean) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  if (openNewTab) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function viewStudyFile(raw: string): boolean {
  const url = resolvedFileUrl(raw);
  if (!url) return false;
  // Android WebView cannot display a remote PDF directly. The updated APK
  // handles this scheme by downloading to a temporary *preview* file and
  // opening its native, in-app PdfRenderer (without the download prompt).
  const nativeApp = Boolean((window as Window & { __PWMAX_NATIVE_APP__?: boolean }).__PWMAX_NATIVE_APP__);
  if (nativeApp && /Android/i.test(navigator.userAgent)) {
    window.location.assign("pwmaxoffline://preview?url=" + encodeURIComponent(url));
    return true;
  }
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

export async function downloadStudyFile(raw: string, suggestedName: string, strictDownload = false): Promise<boolean> {
  const url = resolvedFileUrl(raw);
  if (!url) return false;
  const name = cleanFilename(suggestedName);
  const isAndroidWebView = /Android/i.test(navigator.userAgent) && /(?:; wv\)|\bwv\b)/i.test(navigator.userAgent);

  // Blob URLs are not handled by the existing APK's WebView DownloadListener.
  // A real HTTPS file URL gives that listener a chance to save the file.
  if (isAndroidWebView && !strictDownload) {
    clickLink(url, name, false);
    return true;
  }

  try {
    const response = await fetch(url, { credentials: strictDownload && new URL(url).origin !== window.location.origin ? "omit" : "include" });
    if (!response.ok) throw new Error("File download failed");
    const type = response.headers.get("content-type") || "";
    if (/text\/html/i.test(type)) throw new Error("File endpoint returned a page");
    const blob = await response.blob();
    if (strictDownload && name.toLowerCase().endsWith(".pdf")) {
      const signature = await blob.slice(0, 1024).text();
      if (!signature.includes("%PDF-")) throw new Error("File endpoint did not return a PDF");
    }
    const blobUrl = URL.createObjectURL(blob);
    clickLink(blobUrl, name, false);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
    return true;
  } catch {
    // Strict schedule downloads must never navigate to or preview a file.
    if (strictDownload) return false;
    // Cross-origin servers may not allow fetch; keep the direct browser option.
    clickLink(url, name, true);
    return true;
  }
}
