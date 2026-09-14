"use client";

import { useEffect, useState } from "react";

type SafeHtmlProps = {
  html: string;
  className?: string;
};

type RenderedHtml = {
  source: string;
  html: string;
};

const BLOCKED_ELEMENTS =
  "script,style,link,meta,base,iframe,object,embed,form,input,button,textarea,select,option,template,noscript,svg,foreignObject";

const URL_ATTRIBUTES = new Set(["href", "src", "xlink:href"]);
const BLOCKED_ATTRIBUTES = new Set([
  "srcdoc",
  "srcset",
  "formaction",
  "style",
]);

function withoutBlockedElementContent(value: string) {
  let output = value;
  let previous = "";

  // Repeat so nested blocked elements cannot leave executable fragments behind.
  while (output !== previous) {
    previous = output;
    output = output.replace(
      /<\s*(script|style|iframe|object|embed|form|template|noscript|svg|foreignObject)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      "",
    );
  }

  return output.replace(
    /<\s*\/?\s*(script|style|link|meta|base|iframe|object|embed|form|input|button|textarea|select|option|template|noscript|svg|foreignObject)\b[^>]*>/gi,
    "",
  );
}

function plainTextFallback(value: string) {
  return withoutBlockedElementContent(value)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function safeUrl(value: string, attribute: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;

  if (
    attribute === "src" &&
    /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  try {
    const parsed = new URL(trimmed, window.location.origin);

    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return true;
    }

    return (
      attribute === "href" &&
      (parsed.protocol === "mailto:" || parsed.protocol === "tel:")
    );
  } catch {
    return false;
  }
}

function sanitizeInBrowser(value: string) {
  if (!value) return "";

  const parser = new DOMParser();
  const parsed = parser.parseFromString(
    withoutBlockedElementContent(value),
    "text/html",
  );

  parsed.querySelectorAll(BLOCKED_ELEMENTS).forEach((node) => node.remove());

  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();

      if (
        name.startsWith("on") ||
        BLOCKED_ATTRIBUTES.has(name) ||
        (URL_ATTRIBUTES.has(name) && !safeUrl(attribute.value, name))
      ) {
        element.removeAttribute(attribute.name);
      }
    }

    if (
      element.tagName.toLowerCase() === "a" &&
      element.getAttribute("target")?.toLowerCase() === "_blank"
    ) {
      element.setAttribute("rel", "noopener noreferrer");
    }
  });

  return parsed.body.innerHTML;
}

export default function SafeHtml({
  html,
  className = "",
}: SafeHtmlProps) {
  const source = String(html || "");
  const [rendered, setRendered] = useState<RenderedHtml>({
    source: "",
    html: "",
  });

  useEffect(() => {
    setRendered({
      source,
      html: sanitizeInBrowser(source),
    });
  }, [source]);

  const safeHtml = rendered.source === source ? rendered.html : "";

  if (!safeHtml) {
    return <div className={className}>{plainTextFallback(source)}</div>;
  }

  return (
    <div
      className={className}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
