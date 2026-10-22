"use client";

// PWMAX TEST/DPP PAGE V9 - one gettestjson request; backend owns status/actions/result storage.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { reviewReturnKey, saveReviewReturn, takeReviewReturn, type ReviewReturnSnapshot } from "../../../../lib/test-review-return";
import { consumeAssessmentClick } from "../../../../lib/assessment-launch-intent";
import { awardAssessmentXp } from "../../../../lib/pwmax-xp";
import { tryApprovedAssessmentCdn, mergePublishedQuestionsWithWorkerContext } from "../../../../lib/public-assessment-cdn";
import { isConfirmedAssessmentSubmit, isProtectedPreviewReady } from "../../../../lib/testdpp-result-policy";
import SafeHtml from "../../../../components/SafeHtml";

type LocalizedText = Record<string, string>;

type TestOption = {
  id: string;
  textByLanguage: LocalizedText;
  imageByLanguage: LocalizedText;
  imageUrl?: string;
  raw?: any;
};

type SolutionVideo = {
  id?: string;
  url: string;
  title?: string;
  parentId?: string;
  childId?: string;
};

type TestQuestion = {
  id: string;
  textByLanguage: LocalizedText;
  imageByLanguage: LocalizedText;
  imageUrl?: string;
  options: TestOption[];
  positiveMarks?: number;
  negativeMarks?: number;
  subject?: string;
  correctOptionIds: string[];
  solutionByLanguage: LocalizedText;
    solutionVideos: SolutionVideo[];
  isMultiSelect?: boolean;
  raw?: any;
};

type LanguageOption = {
  code: string;
  label: string;
};

type ApiResult = {
  res: Response;
  data: any;
};

type LoadState = {
  title: string;
  instructionsHtml: string;
  syllabusHtml: string;
  questions: TestQuestion[];
  languages: LanguageOption[];
  mappingId: string;
  statusText: string;
  durationSeconds: number;
  endAt: number;
  markingSource: "question" | "instructions" | "";
};

type ResultSummary = {
  attempted: number;
  unattempted: number;
  verifiedAttempted: number;
  unknownAttempted: number;
  correct: number | null;
  wrong: number | null;
  accuracy: number | null;
  marks: number | null;
  maxMarks: number | null;
  scorable: boolean;
  marksAvailable: boolean;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "";

const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  hinglish: "Hinglish",
  mr: "Marathi",
  gu: "Gujarati",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Punjabi",
  ur: "Urdu",
};

function apiUrl(path: string) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!API_BASE) return clean;
  return `${API_BASE.replace(/\/+$/, "")}${clean}`;
}

async function getTestJson(
  params: URLSearchParams,
  body?: any,
  reviewProof?: string
): Promise<ApiResult> {
  // A clicked OPEN first reads only sanitized Questions from the CDN.
  // A CDN miss falls back to the existing authenticated Worker action.
  // SUBMIT and protected Review are NEVER satisfied by public CDN content.
  const isQuestionsOpen =
  params.get("mode") === "attempt" &&
  !reviewProof &&
  (
    body === undefined ||
    body?.action === "OPEN"
  );

if (isQuestionsOpen) {
  const publicAsset = await tryApprovedAssessmentCdn(params);

  if (publicAsset) {
    return publicAsset;
  }
}

// CDN MISS -> existing Worker fallback
  const path = `/api/gettestjson?${params.toString()}`;
  const hasBody = body !== undefined;

  const res = await fetch(apiUrl(path), {
    method: hasBody ? "POST" : "GET",
    credentials: "include",
    cache: "no-cache",
    headers: {
      accept: "application/json, text/plain, */*",
      ...(hasBody ? { "content-type": "application/json" } : {}),
      "x-pwmax-client": "pwmax-testdpp-preview-storage-v3",
      ...(reviewProof ? { "x-pwmax-review-proof": reviewProof } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(body ?? {}) } : {}),
  });

  const data = await res.json().catch(() => null);

  if (isQuestionsOpen && res.ok && data?.success === true &&
      data?.answerKeyReady !== true && data?.data?.r === 0) {
    // First-time CDN MISS: Worker has now started/resumed the student's
    // attempt and written a safe Q-only sibling to the SAME R2 bucket.
    // Re-read the canonical public URL so the first student also gets
    // Questions from CDN. Future students skip Worker entirely on HIT.
    // No loops: a failed publish/missing CDN object keeps the original
    // authenticated Worker response fully functional.
    const published = await tryApprovedAssessmentCdn(params);
    if (published) {
      const withAttempt = mergePublishedQuestionsWithWorkerContext(
        data, published.data
      );
      if (withAttempt) return { res: published.res, data: withAttempt };
    }
  }

  return { res, data };
}

// No localStorage payload cache. Test/DPP content is revalidated online via
// Cloudflare edge cache + ETag, so stale browser JSON never becomes canonical.
function readLongCache(_key: string): any | null {
  return null;
}

function writeLongCache(_key: string, _data: any) {
  // Intentionally disabled: no Test/DPP JSON is persisted in browser storage.
}

function cachedApiResult(data: any): ApiResult {
  return {
    res: new Response(null, { status: 200, statusText: "MEMORY_CACHE" }),
    data,
  };
}

function s(value: any) {
  return String(value ?? "").trim();
}

function finiteNumber(value: any): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "boolean") return undefined;
  const raw = typeof value === "number" ? value : Number(String(value).replace(/[^0-9+\-.]/g, ""));
  return Number.isFinite(raw) ? raw : undefined;
}

function firstExplicitNumber(root: any, keys: string[], maxDepth = 7): number | undefined {
  if (!root || typeof root !== "object") return undefined;
  const wanted = new Set(keys.map((x) => x.toLowerCase()));
  const queue: Array<{ value: any; depth: number }> = [{ value: root, depth: 0 }];
  const seen = new Set<any>();

  while (queue.length) {
    const { value, depth } = queue.shift()!;
    if (!value || typeof value !== "object" || depth > maxDepth || seen.has(value)) continue;
    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase())) {
        const n = finiteNumber(child);
        if (n !== undefined) return n;
      }
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push({ value: child, depth: depth + 1 });
    }
  }

  return undefined;
}

function deepFindPrimitive(root: any, wantedKeys: string[], maxDepth = 8): any {
  if (!root) return null;
  const wanted = new Set(wantedKeys.map((x) => x.toLowerCase()));
  const queue: Array<{ value: any; depth: number }> = [{ value: root, depth: 0 }];
  const seen = new Set<any>();

  while (queue.length) {
    const { value, depth } = queue.shift()!;
    if (value == null || depth > maxDepth || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase()) && child != null && typeof child !== "object") return child;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push({ value: child, depth: depth + 1 });
    }
  }

  return null;
}

function deepFindString(root: any, wantedKeys: string[], maxDepth = 8): string {
  const value = deepFindPrimitive(root, wantedKeys, maxDepth);
  return s(value);
}

function imageValue(value: any): string {
  if (!value) return "";

  if (typeof value === "string") {
    const x = value.trim();
    if (/^https?:\/\//i.test(x)) return x;
    if (x.startsWith("//")) return `https:${x}`;
    return "";
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      const found = imageValue(child);
      if (found) return found;
    }
    return "";
  }

  if (typeof value !== "object") return "";

  const direct =
    value.url || value.imageUrl || value.image_url || value.src || value.fileUrl || value.file_url || "";
  const directFound = imageValue(direct);
  if (directFound) return directFound;

  const base = s(value.baseUrl || value.base_url || value.host);
  const key = s(value.key || value.fileKey || value.file_key || value.path || value.filePath || value.file_path);
  if (base && key && /^https?:\/\//i.test(base)) {
    return `${base.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
  }

  // PW test payload commonly stores question images as imageIds.en / imageIds.hi.
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") {
      const found = imageValue(child);
      if (found) return found;
    }
  }

  return "";
}

function languageCode(raw: any): string {
  const x = s(raw).toLowerCase().replace(/[_\s-]+/g, "");
  if (!x) return "";
  if (["en", "eng", "english"].includes(x)) return "en";
  if (["hi", "hin", "hindi"].includes(x)) return "hi";
  if (["hinglish", "hien", "englishhindi", "hindienglish"].includes(x)) return "hinglish";
  if (["mr", "mar", "marathi"].includes(x)) return "mr";
  if (["gu", "guj", "gujarati"].includes(x)) return "gu";
  if (["bn", "ben", "bengali", "bangla"].includes(x)) return "bn";
  if (["ta", "tam", "tamil"].includes(x)) return "ta";
  if (["te", "tel", "telugu"].includes(x)) return "te";
  if (["kn", "kan", "kannada"].includes(x)) return "kn";
  if (["ml", "mal", "malayalam"].includes(x)) return "ml";
  if (["pa", "pan", "punjabi"].includes(x)) return "pa";
  if (["ur", "urd", "urdu"].includes(x)) return "ur";
  return "";
}

function languageLabel(code: string) {
  return LANGUAGE_LABELS[code] || code.toUpperCase();
}

function htmlScalar(value: any): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "";
}

function localizedMap(value: any, fallback = ""): LocalizedText {
  const out: LocalizedText = {};

  const add = (codeRaw: any, textRaw: any) => {
    const code = languageCode(codeRaw);
    const text = htmlScalar(textRaw).trim();
    if (code && text && !out[code]) out[code] = text;
  };

  if (typeof value === "string" || typeof value === "number") {
    const text = String(value).trim();
    if (text) out.default = text;
  } else if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      add(key, child);
    }

    for (const key of ["text", "html", "value", "title", "name", "description", "content"]) {
      const child = (value as any)?.[key];
      if (typeof child === "string" || typeof child === "number") {
        const text = String(child).trim();
        if (text && !out.default) out.default = text;
      } else if (child && typeof child === "object") {
        const nested = localizedMap(child);
        for (const [code, text] of Object.entries(nested)) {
          if (text && !out[code]) out[code] = text;
        }
      }
    }
  }

  if (!Object.keys(out).length && fallback) out.default = fallback;
  return out;
}

function localizedValue(map: LocalizedText, code: string): string {
  if (!map) return "";
  return map[code] || map.default || map.en || map.hi || Object.values(map).find(Boolean) || "";
}

function mergeLocalizedMaps(base: LocalizedText = {}, extra: LocalizedText = {}): LocalizedText {
  const out: LocalizedText = { ...base };
  for (const [code, value] of Object.entries(extra || {})) {
    const clean = s(value).trim();
    if (clean) out[code] = clean;
  }
  return out;
}

function localizedImageMap(value: any, fallback = ""): LocalizedText {
  const out: LocalizedText = {};

  const add = (codeRaw: any, raw: any) => {
    const code = languageCode(codeRaw);
    const url = imageValue(raw);
    if (code && url && !out[code]) out[code] = url;
  };

  const walk = (raw: any, depth = 0) => {
    if (raw == null || depth > 5) return;

    if (typeof raw === "string") {
      const url = imageValue(raw);
      if (url && !out.default) out.default = url;
      return;
    }

    if (Array.isArray(raw)) {
      raw.slice(0, 20).forEach((item) => walk(item, depth + 1));
      return;
    }

    if (typeof raw !== "object") return;

    for (const [key, child] of Object.entries(raw)) {
      const code = languageCode(key);
      if (code) add(code, child);
    }

    // A direct image object (baseUrl + key / url / src).
    const direct = imageValue(raw);
    const hasLanguageKey = Object.keys(raw).some((key) => Boolean(languageCode(key)));
    if (direct && !hasLanguageKey && !out.default) out.default = direct;

    for (const key of [
      "imageIds",
      "image_ids",
      "images",
      "imageUrl",
      "image_url",
      "image",
      "file",
      "media",
      "attachment",
    ]) {
      if ((raw as any)?.[key] != null) walk((raw as any)[key], depth + 1);
    }
  };

  walk(value);

  if (!Object.keys(out).length && fallback) {
    const url = imageValue(fallback);
    if (url) out.default = url;
  }

  return out;
}

function htmlValue(value: any): string {
  const map = localizedMap(value);
  return localizedValue(map, "en");
}

function collectDeclaredLanguages(value: any, into: Map<string, LanguageOption>, depth = 0) {
  if (value == null || depth > 10) return;

  const add = (codeRaw: any, labelRaw?: any) => {
    const code = languageCode(codeRaw || labelRaw);
    if (!code || into.has(code)) return;
    const label = s(labelRaw) || languageLabel(code);
    into.set(code, { code, label: label || languageLabel(code) });
  };

  if (typeof value === "string") {
    const parts = value.split(/[,|/]+/).map((x) => x.trim()).filter(Boolean);
    for (const part of parts) add(part, part);
    return;
  }

  if (Array.isArray(value)) {
    value.slice(0, 100).forEach((item) => {
      if (item && typeof item === "object") {
        add(
          (item as any)?.code ||
          (item as any)?.languageCode ||
          (item as any)?.lang ||
          (item as any)?.value,
          (item as any)?.language ||
          (item as any)?.name ||
          (item as any)?.label ||
          (item as any)?.title
        );
      } else {
        add(item, item);
      }
      collectDeclaredLanguages(item, into, depth + 1);
    });
    return;
  }

  if (typeof value !== "object") return;

  // Direct language-code object, e.g. {language:"Hindi", code:"hi"}.
  add(
    (value as any)?.code ||
    (value as any)?.languageCode ||
    (value as any)?.lang,
    (value as any)?.language ||
    (value as any)?.name ||
    (value as any)?.label
  );

  for (const [key, child] of Object.entries(value)) {
    const lower = key.toLowerCase().replace(/[_\s-]+/g, "");
    const keyCode = languageCode(key);

    // Localized payload keys like imageIds.en / texts.hi.
    if (keyCode && child != null) add(keyCode, languageLabel(keyCode));

    if (
      lower === "languagecodes" ||
      lower === "languagecode" ||
      lower === "languages" ||
      lower === "language" ||
      lower === "availablelanguages" ||
      lower === "availablelanguage" ||
      lower === "testlanguages" ||
      lower === "testlanguage" ||
      lower === "mediums" ||
      lower === "medium"
    ) {
      collectDeclaredLanguages(child, into, depth + 1);
      continue;
    }

    // Recurse so nested data.languageCodes / test.languageCodes are found.
    if (child && typeof child === "object") {
      collectDeclaredLanguages(child, into, depth + 1);
    }
  }
}

function detectLanguages(questions: TestQuestion[], ...roots: any[]): LanguageOption[] {
  const declared = new Map<string, LanguageOption>();

  for (const root of roots) collectDeclaredLanguages(root, declared);

  const content = new Map<string, LanguageOption>();
  const addContent = (codeRaw: any) => {
    const code = languageCode(codeRaw);
    if (code && !content.has(code)) {
      content.set(code, { code, label: languageLabel(code) });
    }
  };

  for (const q of questions) {
    for (const code of Object.keys(q.textByLanguage || {})) {
      if (code !== "default") addContent(code);
    }
    for (const code of Object.keys(q.imageByLanguage || {})) {
      if (code !== "default") addContent(code);
    }
    for (const code of Object.keys(q.solutionByLanguage || {})) {
      if (code !== "default") addContent(code);
    }

    for (const option of q.options) {
      for (const code of Object.keys(option.textByLanguage || {})) {
        if (code !== "default") addContent(code);
      }
      for (const code of Object.keys(option.imageByLanguage || {})) {
        if (code !== "default") addContent(code);
      }
    }
  }

  // If PW explicitly declares available languages, respect that list.
  // Otherwise derive the selector from actual localized question content.
  const result = declared.size ? Array.from(declared.values()) : Array.from(content.values());

  if (!result.length) return [{ code: "en", label: "English" }];

  // Prefer the language PW marks/returns first; otherwise English first for stability.
  return result.sort((a, b) => {
    if (a.code === "en" && b.code !== "en") return -1;
    if (b.code === "en" && a.code !== "en") return 1;
    return 0;
  });
}

function looksLikeQuestion(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const hasContent = Boolean(
    value.question ||
      value.questionText ||
      value.text ||
      value.title ||
      value.description ||
      value.imageIds ||
      value.image_ids ||
      value.images ||
      value.imageUrl ||
      value.image ||
      value.q ||
      value.m
  );
  const options = value.options || value.option || value.answers || value.answerOptions || value.choices || value.mcqOptions || value.o;
  return hasContent && Array.isArray(options);
}

function rawQuestionArray(payload: any): any[] {
  const seen = new Set<any>();

  function score(arr: any[]) {
    let n = 0;
    for (const q of arr.slice(0, 5)) {
      if (looksLikeQuestion(q)) n += 4;
      else if (q && typeof q === "object") n += 1;
    }
    return n;
  }

  function sectionQuestions(value: any): any[] {
    const sections = Array.isArray(value?.sections)
      ? value.sections
      : Array.isArray(value?.data?.sections)
      ? value.data.sections
      : [];

    if (!sections.length) return [];

    const combined: any[] = [];
    for (const section of sections) {
      const rows = Array.isArray(section?.questions)
        ? section.questions
        : Array.isArray(section?.questionList)
        ? section.questionList
        : [];
      for (const row of rows) combined.push(row);
    }
    return combined;
  }

  function walk(value: any): any[] {
    if (!value || seen.has(value)) return [];
    if (typeof value === "object") seen.add(value);

    // Start / Reattempt / Resume payloads commonly return
    // data.sections[].questions[]. Flatten ALL sections, not only section #1.
    const combinedSections = sectionQuestions(value);
    if (combinedSections.length) return combinedSections;

    if (Array.isArray(value)) {
      if (value.length && score(value) >= 4) return value;
      for (const child of value) {
        const found = walk(child);
        if (found.length) return found;
      }
      return [];
    }

    if (typeof value !== "object") return [];

    for (const key of ["questions", "questionList", "testQuestions", "data", "items", "result", "results", "sections", "subjects", "children"]) {
      const found = walk(value?.[key]);
      if (found.length) return found;
    }

    for (const child of Object.values(value)) {
      const found = walk(child);
      if (found.length) return found;
    }

    return [];
  }

  return walk(payload);
}

function rawOptionId(option: any, index: number) {
  return s(
    option?._id ||
      option?.id ||
      option?.i ||
      option?.optionId ||
      option?.option_id ||
      option?.uuid ||
      option?.optionUuid ||
      option?.option_uuid ||
      option?.key ||
      option?._key ||
      option?.valueId ||
      option?.value_id ||
      index
  );
}

function booleanish(value: any): boolean {
  if (value === true || value === 1) return true;
  const x = s(value).toLowerCase();
  return ["true", "1", "yes", "correct", "right"].includes(x);
}

function flattenIds(value: any): string[] {
  const out: string[] = [];
  const add = (x: any) => {
    const text = s(x?._id || x?.id || x?.optionId || x?.value || x);
    if (text && !out.includes(text)) out.push(text);
  };

  if (Array.isArray(value)) value.forEach(add);
  else if (value && typeof value === "object") {
    if (Array.isArray(value.ids)) value.ids.forEach(add);
    else add(value);
  } else add(value);

  return out;
}

function answerTokenStrings(value: any): string[] {
  const out: string[] = [];

  const add = (input: any) => {
    const text = s(input).trim();
    if (!text) return;

    // Some PW payloads serialize an answer array/object as a JSON string.
    if ((text.startsWith("[") && text.endsWith("]")) || (text.startsWith("{") && text.endsWith("}"))) {
      try {
        const parsed = JSON.parse(text);
        walk(parsed, 1);
        return;
      } catch {}
    }

    // Accept "C", "Option C", "(C)", "C,D", "2|3" etc. Keep the original too.
    const pieces = text
      .replace(/^\s*option\s+/i, "")
      .replace(/^\(([^)]+)\)$/i, "$1")
      .split(/\s*(?:,|\||;|\/|\band\b)\s*/i)
      .filter(Boolean);
    for (const piece of pieces.length ? pieces : [text]) {
      const clean = piece.trim();
      if (clean && !out.includes(clean)) out.push(clean);
    }
  };

  const walk = (input: any, depth = 0) => {
    if (input == null || depth > 8) return;
    if (typeof input === "string" || typeof input === "number") {
      add(input);
      return;
    }
    if (typeof input === "boolean") return;
    if (Array.isArray(input)) {
      input.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (typeof input !== "object") return;

    // First prefer common scalar identity/value fields.
    for (const key of [
      "_id", "id", "optionId", "option_id", "answerId", "answer_id",
      "value", "key", "index", "optionIndex", "option_index",
      "letter", "label", "option", "text", "name", "code"
    ]) {
      const child = input?.[key];
      if (child != null && typeof child !== "object") add(child);
    }

    // IMPORTANT: once we are already inside a known answer-key field, localized maps
    // such as {en:"C", hi:"C"} and arbitrary nested wrappers are safe to recurse.
    for (const child of Object.values(input)) {
      if (child != null && typeof child !== "boolean") walk(child, depth + 1);
    }
  };

  walk(value);
  return out;
}

function compactAnswerText(value: any): string {
  return stripHtml(s(value)).replace(/\s+/g, " ").trim().toLowerCase();
}

function optionTextTokens(option: TestOption): string[] {
  const values = Object.values(option.textByLanguage || {})
    .map(compactAnswerText)
    .filter(Boolean);
  return Array.from(new Set(values));
}

function mapAnswerTokensToOptions(tokens: string[], options: TestOption[], previewOptions: any[] = []): string[] {
  const out: string[] = [];
  const pushId = (id: string) => {
    if (id && options.some((o) => o.id === id) && !out.includes(id)) out.push(id);
  };

  const previewIds = Array.isArray(previewOptions)
    ? previewOptions.map((option, index) => rawOptionId(option, index))
    : [];

  const previewTextAt = (index: number) => {
    const option = previewOptions?.[index];
    if (!option) return "";
    return compactAnswerText(option?.texts ?? option?.text ?? option?.option ?? option?.value ?? option?.title ?? option?.name ?? "");
  };

  for (const original of tokens) {
    let text = s(original).trim();
    if (!text) continue;
    text = text.replace(/^\s*option\s*/i, "").replace(/^\(([^)]+)\)$/i, "$1").trim();

    const direct = options.find((o) => o.id === text);
    if (direct) {
      pushId(direct.id);
      continue;
    }

    const previewIndex = previewIds.indexOf(text);
    if (previewIndex >= 0 && options[previewIndex]) {
      pushId(options[previewIndex].id);
      continue;
    }

    const letterMatch = text.match(/^([A-Z])(?:\.|\))?$/i);
    if (letterMatch) {
      const index = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (options[index]) pushId(options[index].id);
      continue;
    }

    const numberMatch = text.match(/^(?:#)?(\d+)(?:st|nd|rd|th)?$/i);
    if (numberMatch) {
      const n = Number(numberMatch[1]);
      if (n >= 1 && n <= options.length && options[n - 1]) pushId(options[n - 1].id);
      else if (n >= 0 && n < options.length && options[n]) pushId(options[n].id);
      continue;
    }

    const normalized = compactAnswerText(text);
    if (normalized) {
      const textMatch = options.find((option) => optionTextTokens(option).includes(normalized));
      if (textMatch) {
        pushId(textMatch.id);
        continue;
      }

      // Preview option IDs can differ from the cached Start/Resume option IDs. If the
      // preview's option text matches the answer token, translate by option position.
      const pIndex = previewOptions.findIndex((_: any, index: number) => previewTextAt(index) === normalized);
      if (pIndex >= 0 && options[pIndex]) pushId(options[pIndex].id);
    }
  }

  return out;
}

function correctTokensFromQuestionObject(rawQuestion: any): { tokens: string[]; previewOptions: any[] } {
  const tokens: string[] = [];
  const addValues = (value: any) => {
    for (const token of answerTokenStrings(value)) {
      if (token && !tokens.includes(token)) tokens.push(token);
    }
  };

  // Compact R2 preview shape from testdpp.js: {i,q,o,a,s,v}.
  // `a` exists only on Preview/Review responses; /questions sanitizes it away.
  if (rawQuestion?.a != null && Array.isArray(rawQuestion?.o)) {
    addValues(rawQuestion.a);
  }

  const nestedQuestion = rawQuestion?.question && typeof rawQuestion.question === "object"
    ? rawQuestion.question
    : rawQuestion?.questionData && typeof rawQuestion.questionData === "object"
    ? rawQuestion.questionData
    : rawQuestion?.testQuestion && typeof rawQuestion.testQuestion === "object"
    ? rawQuestion.testQuestion
    : null;

  const rawOptions =
    rawQuestion?.options || rawQuestion?.option || rawQuestion?.answerOptions || rawQuestion?.choices || rawQuestion?.mcqOptions || rawQuestion?.o ||
    nestedQuestion?.options || nestedQuestion?.option || nestedQuestion?.answerOptions || nestedQuestion?.choices || nestedQuestion?.mcqOptions || nestedQuestion?.o ||
    [];

  if (Array.isArray(rawOptions)) {
    rawOptions.forEach((option: any, index: number) => {
      if (
        booleanish(option?.isCorrect) ||
        booleanish(option?.correct) ||
        booleanish(option?.isAnswer) ||
        booleanish(option?.isRight) ||
        booleanish(option?.rightAnswer) ||
        booleanish(option?.isCorrectAnswer) ||
        booleanish(option?.is_correct) ||
        booleanish(option?.correct_answer) ||
        booleanish(option?.isTrue) ||
        s(option?.status).toUpperCase() === "CORRECT"
      ) addValues(rawOptionId(option, index));
    });
  }

  const explicitKeys = [
    "correctOptionId", "correctOptionIds", "correct_option_id", "correct_option_ids",
    "correctOption", "correctOptions", "correct_option", "correct_options",
    "correctAnswer", "correctAnswers", "correct_answer", "correct_answers",
    "correctAnswerId", "correctAnswerIds", "correct_answer_id", "correct_answer_ids",
    "correctAnswerStr", "correctAnswerString", "correct_answer_str", "correct_answer_string",
    "answerKey", "answerKeys", "answer_key", "answer_keys",
    "rightAnswer", "rightAnswers", "right_answer", "right_answers",
    "rightOption", "rightOptions", "right_option", "right_options",
    "rightOptionId", "rightOptionIds", "right_option_id", "right_option_ids",
    "solutionAnswer", "solutionAnswers", "solution_answer", "solution_answers",
    // PW /preview-test uses question.solutions = [correctOptionId, ...].
    "solutions", "solutionIds", "solution_ids", "solutionId", "solution_id",
    "solutionOption", "solutionOptions", "solution_option", "solution_options",
    "solutionOptionId", "solutionOptionIds", "solution_option_id", "solution_option_ids",
    "correctResponse", "correctResponses", "correct_response", "correct_responses",
    "validAnswer", "validAnswers", "valid_answer", "valid_answers",
    "correctOptionIndex", "correctOptionIndexes", "correct_option_index", "correct_option_indexes",
    "correctIndex", "correctIndexes", "correct_index", "correct_indexes",
    "answerIndex", "answerIndexes", "answer_index", "answer_indexes"
  ];

  const roots = [
    rawQuestion,
    rawQuestion?.solution,
    rawQuestion?.answerKey,
    rawQuestion?.result,
    rawQuestion?.evaluation,
    rawQuestion?.correctAnswerData,
    rawQuestion?.answerData,
    rawQuestion?.answer && typeof rawQuestion.answer === "object" ? rawQuestion.answer : null,
    rawQuestion?.responseData,
    nestedQuestion,
    nestedQuestion?.solution,
    nestedQuestion?.answerKey,
    nestedQuestion?.result,
  ].filter(Boolean);

  for (const root of roots) {
    for (const key of explicitKeys) {
      if (root?.[key] != null) addValues(root[key]);
    }
  }

  // IMPORTANT: never trust a generic `answer`/`response` field as the correct key.
  // PW preview payloads can use those fields for the STUDENT'S selected answer. Correct
  // answers are accepted only from explicit correct/right/solution fields above or from
  // option-level correctness flags. This prevents a wrong user choice from turning green.
  return { tokens, previewOptions: Array.isArray(rawOptions) ? rawOptions : [] };
}

function resolveCorrectOptionIds(rawQuestion: any, options: TestOption[]): string[] {
  const found = correctTokensFromQuestionObject(rawQuestion);
  return mapAnswerTokensToOptions(found.tokens, options, found.previewOptions);
}
function questionMarking(rawQuestion: any): { positive?: number; negative?: number } {
  const base = rawQuestion?.raw && typeof rawQuestion.raw === "object" ? rawQuestion.raw : rawQuestion;
  const q = base?.question && typeof base.question === "object" ? base.question : base;
  const positive = firstExplicitNumber(q, [
    "p",
    "positiveMarks",
    "positiveMark",
    "correctMarks",
    "correctMark",
    "marksForCorrectAnswer",
    "marksPerCorrectAnswer",
    "markForCorrect",
  ], 3);
  const negative = firstExplicitNumber(q, [
    "n",
    "negativeMarks",
    "negativeMark",
    "incorrectMarks",
    "incorrectMark",
    "marksForWrongAnswer",
    "marksPerIncorrectAnswer",
    "markForIncorrect",
  ], 3);
  return { positive, negative };
}

function stripHtml(html: string) {
  return s(html).replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function globalMarkingFromInstructions(...roots: any[]) {
  let positive: number | undefined;
  let negative: number | undefined;

  for (const root of roots) {
    if (!root) continue;
    if (positive === undefined) {
      positive = firstExplicitNumber(root, [
        "positiveMarks",
        "positiveMark",
        "correctMarks",
        "correctMark",
        "marksPerQuestion",
        "marksForCorrectAnswer",
        "marksPerCorrectAnswer",
        "markForCorrect",
      ]);
    }
    if (negative === undefined) {
      negative = firstExplicitNumber(root, [
        "negativeMarks",
        "negativeMark",
        "incorrectMarks",
        "incorrectMark",
        "marksForWrongAnswer",
        "marksPerIncorrectAnswer",
        "markForIncorrect",
      ]);
    }
  }

  const text = roots.map((root) => {
    if (typeof root === "string") return stripHtml(root);
    return "";
  }).filter(Boolean).join(" ");

  if (negative === undefined && /no\s+negative\s+mark(?:ing)?/i.test(text)) negative = 0;

  if (positive === undefined) {
    const match = text.match(/(?:correct|right)[^0-9+\-]{0,40}\+?\s*(\d+(?:\.\d+)?)/i);
    if (match) positive = finiteNumber(match[1]);
  }

  if (negative === undefined) {
    const match = text.match(/(?:incorrect|wrong)[^0-9+\-]{0,40}-\s*(\d+(?:\.\d+)?)/i);
    if (match) negative = finiteNumber(match[1]);
  }

  if ((positive === undefined || negative === undefined) && text) {
    const pair = text.match(/\+\s*(\d+(?:\.\d+)?)\s*(?:\/|,|and|&)[^0-9]{0,12}-\s*(\d+(?:\.\d+)?)/i);
    if (pair) {
      if (positive === undefined) positive = finiteNumber(pair[1]);
      if (negative === undefined) negative = finiteNumber(pair[2]);
    }
  }

  return { positive, negative };
}

function solutionMap(rawQuestion: any): LocalizedText {
  const base = rawQuestion?.raw && typeof rawQuestion.raw === "object" ? rawQuestion.raw : rawQuestion;
  const nestedQuestion =
    base?.question && typeof base.question === "object"
      ? base.question
      : base?.questionData && typeof base.questionData === "object"
      ? base.questionData
      : base?.testQuestion && typeof base.testQuestion === "object"
      ? base.testQuestion
      : null;

  const out: LocalizedText = {};

  const append = (codeRaw: any, htmlRaw: any) => {
    const html = s(htmlRaw).trim();
    if (!html) return;
    const code = languageCode(codeRaw) || "default";
    out[code] = out[code] ? `${out[code]}<div style="height:10px"></div>${html}` : html;
  };

  const mergeLocalized = (value: any) => {
    const map = localizedMap(value);
    for (const [code, html] of Object.entries(map)) append(code, html);
  };

  const attr = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const consumeDescription = (description: any) => {
    if (!description) return;

    if (typeof description === "string" || typeof description === "number") {
      mergeLocalized(description);
      return;
    }

    if (Array.isArray(description)) {
      description.forEach(consumeDescription);
      return;
    }

    if (typeof description !== "object") return;

    // Text/HTML solution variants.
    for (const key of ["texts", "text", "html", "description", "content", "solutionText", "explanation"]) {
      if (description?.[key] != null) mergeLocalized(description[key]);
    }

    // PW preview-test commonly puts the worked solution only in
    // question.solutionDescription[].imageIds.{en|hi}.{baseUrl,key}.
    const images =
      description?.imageIds ||
      description?.image_ids ||
      description?.images ||
      description?.solutionImageIds ||
      description?.solution_image_ids ||
      description?.imageUrl ||
      description?.image_url ||
      description?.image;

    if (images && typeof images === "object" && !Array.isArray(images)) {
      let addedLocalized = false;
      for (const [lang, child] of Object.entries(images)) {
        const code = languageCode(lang);
        const url = imageValue(child);
        if (code && url) {
          append(code, `<img src="${attr(url)}" alt="Solution" loading="lazy" style="max-width:100%;height:auto;display:block" />`);
          addedLocalized = true;
        }
      }
      if (!addedLocalized) {
        const url = imageValue(images);
        if (url) append("default", `<img src="${attr(url)}" alt="Solution" loading="lazy" style="max-width:100%;height:auto;display:block" />`);
      }
    } else {
      const url = imageValue(images);
      if (url) append("default", `<img src="${attr(url)}" alt="Solution" loading="lazy" style="max-width:100%;height:auto;display:block" />`);
    }
  };

  for (const root of [base, nestedQuestion].filter(Boolean)) {
    for (const candidate of [
      root?.s,
      root?.solution,
      root?.solutionText,
      root?.solutionHtml,
      root?.explanation,
      root?.answerExplanation,
      root?.answer?.explanation,
    ]) {
      if (candidate != null) mergeLocalized(candidate);
    }

    consumeDescription(root?.solutionDescription);
    consumeDescription(root?.solutionDescriptions);
  }

  return out;
}

function solutionVideosFromQuestion(rawQuestion: any): SolutionVideo[] {
  const base = rawQuestion?.raw && typeof rawQuestion.raw === "object" ? rawQuestion.raw : rawQuestion;
  const values = [
    base?.v,
    base?.videoSolution,
    base?.videoSolutions,
    base?.solutionVideo,
    base?.solutionVideos,
    base?.videoUrl,
  ];
  const out: SolutionVideo[] = [];
  const seen = new Set<string>();

  const add = (value: any) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(add);
      return;
    }
    if (typeof value === "string") {
      const url = value.trim();
      if (/^https?:\/\//i.test(url) && !seen.has(url)) {
        seen.add(url);
        out.push({ url });
      }
      return;
    }
    if (typeof value !== "object") return;

    const direct = s(value.u || value.url || value.videoUrl || value.videoURL || value.solutionVideoUrl || value.fullUrl || value.streamUrl);
    const baseUrl = s(value.b || value.baseUrl || value.base_url);
    const key = s(value.k || value.key || value.path || value.fileKey);
    const url = direct || (baseUrl && key ? `${baseUrl.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}` : "");
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    const parentId = s(value.pi || value.parentId || value.batchId || value.courseId || value.parent_id);
    const childId = s(value.ci || value.childId || value.lectureId || value.videoId || value.i || value._id || value.id);
    out.push({
      id: childId || undefined,
      url,
      title: s(value.t || value.title || value.name) || undefined,
      parentId: /^[a-f0-9]{24}$/i.test(parentId) ? parentId : undefined,
      childId: /^[a-f0-9]{24}$/i.test(childId) ? childId : undefined,
    });
  };

  values.forEach(add);
  return out;
}

function normalizeQuestions(root: any, globalMarks?: { positive?: number; negative?: number }): TestQuestion[] {
  // The Worker may expose a normalized `questions` array even when its upstream
  // extractor accidentally picked data.sections[] (Physics/Chemistry/Botany/Zoology)
  // instead of data.sections[].questions[]. Prefer the untouched raw upstream payload
  // whenever it contains a stronger real-question set.
  const topLevelRows = Array.isArray(root?.questions)
    ? root.questions
    : Array.isArray(root?.data?.q)
    ? root.data.q
    : Array.isArray(root?.item?.q)
    ? root.item.q
    : Array.isArray(root?.data) && root.data.every((x: any) => x && typeof x === "object")
    ? root.data
    : [];

  const rawRoots = [
    root?.raw,
    root?.data?.raw,
    root?.data?.data?.raw,
    root,
  ].filter(Boolean);

  let rawRows: any[] = [];
  for (const candidate of rawRoots) {
    const found = rawQuestionArray(candidate);
    if (found.length > rawRows.length) rawRows = found;
  }

  const rowQuality = (rows: any[]) => {
    let score = 0;
    for (const row of rows.slice(0, 12)) {
      if (!row || typeof row !== "object") continue;
      const raw = row?.raw && typeof row.raw === "object" ? row.raw : row;
      const opts = raw?.options || raw?.option || raw?.answers || raw?.answerOptions || raw?.choices || raw?.mcqOptions || row?.options;
      if (Array.isArray(opts) && opts.length) score += 5;
      if (raw?.imageIds || raw?.image_ids || raw?.images || raw?.imageUrl || raw?.image) score += 3;
      if (raw?.question || raw?.questionText || raw?.text || raw?.texts) score += 3;
      // Section containers often have nested `questions` but no own options. Penalize them.
      if (Array.isArray(raw?.questions) && !(Array.isArray(opts) && opts.length)) score -= 4;
    }
    return score;
  };

  const direct =
    rawRows.length && (
      !topLevelRows.length ||
      rawRows.length > topLevelRows.length ||
      rowQuality(rawRows) > rowQuality(topLevelRows)
    )
      ? rawRows
      : topLevelRows.length
      ? topLevelRows
      : rawRows;

  const rows = Array.isArray(direct) ? direct : [];
  const expandedRows: any[] = [];
  for (const row of rows) {
    const raw = row?.raw && typeof row.raw === "object" ? row.raw : row;
    const nested = Array.isArray(raw?.questions)
      ? raw.questions
      : Array.isArray(raw?.questionList)
      ? raw.questionList
      : [];
    const ownOptions = raw?.options || raw?.option || raw?.answers || raw?.answerOptions || raw?.choices || raw?.mcqOptions;
    if (nested.length && !(Array.isArray(ownOptions) && ownOptions.length)) {
      expandedRows.push(...nested);
    } else {
      expandedRows.push(row);
    }
  }

  const out: TestQuestion[] = [];
  const seen = new Set<string>();

  expandedRows.forEach((row: any, index: number) => {
    if (!row || typeof row !== "object") return;
    const rowBase =
      row?.raw && typeof row.raw === "object"
        ? row.raw
        : row;

    // PW /preview-test returns data.questions[] as:
    // { question: { ...actual question with options... }, yourResult, ... }.
    // When Preview is our ONLY question source, unwrap the nested question here.
    const previewNestedQuestion =
      rowBase?.question &&
      typeof rowBase.question === "object" &&
      !Array.isArray(rowBase.question) &&
      Array.isArray(
        rowBase.question?.options ||
        rowBase.question?.option ||
        rowBase.question?.answerOptions ||
        rowBase.question?.choices ||
        rowBase.question?.mcqOptions
      )
        ? rowBase.question
        : null;

    const raw = previewNestedQuestion || rowBase;

    const rawOptions =
      raw?.options ||
      raw?.option ||
      raw?.answers ||
      raw?.answerOptions ||
      raw?.choices ||
      raw?.mcqOptions ||
      raw?.o ||
      row?.options ||
      row?.o ||
      [];

    const options: TestOption[] = Array.isArray(rawOptions)
      ? rawOptions.map((option: any, optionIndex: number) => {
          const fallbackRow = Array.isArray(row?.options) ? row.options[optionIndex] : null;
          const textCandidate = option?.texts ?? option?.text ?? option?.t ?? option?.option ?? option?.value ?? option?.title ?? option?.name ?? fallbackRow?.text ?? fallbackRow?.t ?? option;
          const optionImageSource =
            option?.imageIds ||
            option?.image_ids ||
            option?.images ||
            option?.imageUrl ||
            option?.image ||
            option?.m ||
            option?.file ||
            option?.media ||
            fallbackRow?.imageUrl;

          const imageByLanguage = localizedImageMap(
            optionImageSource,
            fallbackRow?.imageUrl
          );

          return {
            id: rawOptionId(option, optionIndex),
            textByLanguage: localizedMap(textCandidate, htmlValue(fallbackRow?.text)),
            imageByLanguage,
            imageUrl: localizedValue(imageByLanguage, "en") || imageValue(optionImageSource),
            raw: option,
          };
        })
      : [];

    const textCandidate = raw?.texts ?? raw?.question ?? raw?.questionText ?? raw?.text ?? raw?.q ?? raw?.title ?? raw?.description ?? raw?.name ?? row?.text ?? row?.q;
    const id = s(row?._id || row?.id || row?.i || row?.questionId || raw?._id || raw?.id || raw?.i || raw?.questionId || `q-${index + 1}`);
    if (!id || seen.has(id)) return;

    const textByLanguage = localizedMap(textCandidate, htmlValue(row?.text));
    if (!Object.values(textByLanguage).some(Boolean) && !options.length) return;
    seen.add(id);

    const perQuestion = questionMarking(raw);
    const questionImageSource =
      raw?.imageIds ||
      raw?.image_ids ||
      raw?.images ||
      raw?.imageUrl ||
      raw?.image ||
      raw?.m ||
      raw?.file ||
      raw?.media ||
      raw?.attachment ||
      row?.imageUrl;

    const imageByLanguage = localizedImageMap(
      questionImageSource,
      row?.imageUrl
    );

       const correctIds = resolveCorrectOptionIds(raw, options);
    const isMultiSelect = Boolean(
      raw?.isMultiCorrect === true ||
      raw?.multipleCorrect === true ||
      raw?.isMultiSelect === true ||
      (Array.isArray(correctIds) && correctIds.length > 1)
    );

        out.push({
      id,
      textByLanguage,
      imageByLanguage,
      imageUrl: localizedValue(imageByLanguage, "en") || imageValue(questionImageSource),
      options,
      positiveMarks: perQuestion.positive ?? globalMarks?.positive,
      // If instructions explicitly say NO negative marking, that rule wins even when an
      // upstream question template still carries an old negativeMarks value.
      negativeMarks: globalMarks?.negative === 0 ? 0 : (perQuestion.negative ?? globalMarks?.negative),
      subject: s(raw?.subject || raw?.subjectName || raw?.section || raw?.sectionName || row?.subject),
      correctOptionIds: correctIds,  // <--- YEH BADLA
      solutionByLanguage: solutionMap(raw),
      solutionVideos: solutionVideosFromQuestion(raw),
      isMultiSelect,                 // <--- YEH ADD KARO
      raw: previewNestedQuestion
        ? {
            ...raw,
            __previewWrapper: rowBase,
          }
        : raw,
    });
  });

  return out;
}

type PreviewAnswerEntry = {
  keys: string[];
  number?: number;
  tokens: string[];
  previewOptions: any[];
  solutionByLanguage: LocalizedText;
  positiveMarks?: number;
  negativeMarks?: number;
  raw: any;
};

function questionIdentityKeys(value: any, fallbackId = ""): string[] {
  const raw = value?.raw && typeof value.raw === "object" ? value.raw : value;
  const nestedQuestion = raw?.question && typeof raw.question === "object" ? raw.question : null;
  const out: string[] = [];

  const add = (candidate: any, depth = 0) => {
    if (candidate == null || depth > 3) return;
    if (typeof candidate === "string" || typeof candidate === "number") {
      const text = s(candidate).trim();
      if (text && text !== "[object Object]" && !out.includes(text)) out.push(text);
      return;
    }
    if (Array.isArray(candidate)) {
      candidate.forEach((item) => add(item, depth + 1));
      return;
    }
    if (typeof candidate !== "object") return;
    for (const key of ["_id", "id", "questionId", "question_id", "qbgId", "qbg_id", "uuid", "questionUuid", "question_uuid", "value"]) {
      if (candidate?.[key] != null) add(candidate[key], depth + 1);
    }
  };

  add(fallbackId);
  for (const candidate of [
    raw?._id, raw?.id, raw?.questionId, raw?.question_id,
    raw?.qbgId, raw?.qbg_id, raw?.questionQbgId, raw?.question_qbg_id,
    raw?.questionUuid, raw?.question_uuid, raw?.questionRef, raw?.question_ref,
    nestedQuestion,
  ]) add(candidate);

  return out;
}

function questionNumberValue(value: any): number | undefined {
  const raw = value?.raw && typeof value.raw === "object" ? value.raw : value;
  for (const candidate of [
    raw?.questionNumber, raw?.question_number, raw?.questionNo, raw?.question_no,
    raw?.serialNumber, raw?.serial_number, raw?.serialNo, raw?.serial_no, raw?.srNo, raw?.sno,
    raw?.displayOrder, raw?.display_order, raw?.sequence, raw?.sequenceNo, raw?.sequence_no,
    raw?.index, raw?.position,
    raw?.question?.questionNumber, raw?.question?.question_number, raw?.question?.questionNo, raw?.question?.question_no,
  ]) {
    const n = finiteNumber(candidate);
    if (n !== undefined && Number.isInteger(n) && n >= 0) return n;
  }
  return undefined;
}

function extractPreviewAnswerEntries(root: any): PreviewAnswerEntry[] {
  const entries: PreviewAnswerEntry[] = [];
  const queue: Array<{ value: any; depth: number; parentKey?: string }> = [{ value: root, depth: 0 }];
  const seen = new Set<any>();

  const pushEntry = (value: any, parentKey = "") => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const answer = correctTokensFromQuestionObject(value);
    const keys = questionIdentityKeys(value);
    if (parentKey && /^[A-Za-z0-9_-]{10,}$/.test(parentKey) && !keys.includes(parentKey)) keys.push(parentKey);
    const number = questionNumberValue(value);
    const solutionByLanguage = solutionMap(value);
    const marks = questionMarking(value);
    const hasIdentity = keys.length > 0 || number !== undefined;
    const hasUsefulData = answer.tokens.length > 0 || Object.keys(solutionByLanguage).length > 0;
    if (!hasIdentity || !hasUsefulData) return;
    entries.push({
      keys,
      number,
      tokens: answer.tokens,
      previewOptions: answer.previewOptions,
      solutionByLanguage,
      positiveMarks: marks.positive,
      negativeMarks: marks.negative,
      raw: value,
    });
  };

  while (queue.length) {
    const current = queue.shift()!;
    const value = current.value;
    if (!value || typeof value !== "object" || current.depth > 14 || seen.has(value)) continue;
    seen.add(value);

    if (!Array.isArray(value)) pushEntry(value, current.parentKey || "");

    if (!Array.isArray(value)) {
      // High-mode support for answer maps keyed directly by question id, e.g.
      // { "6a0fed...": "C" } or { "qbg-id": {answer:"C"} }.
      for (const [key, child] of Object.entries(value)) {
        const keyLooksLikeQuestionId = /^[A-Za-z0-9_-]{12,}$/.test(key);
        if (keyLooksLikeQuestionId && (typeof child === "string" || typeof child === "number" || Array.isArray(child))) {
          const tokens = answerTokenStrings(child);
          if (tokens.length) {
            entries.push({
              keys: [key],
              tokens,
              previewOptions: [],
              solutionByLanguage: {},
              raw: { questionId: key, correctAnswer: child },
            });
          }
        }
      }
    }

    if (Array.isArray(value)) {
      value.forEach((child) => {
        if (child && typeof child === "object") queue.push({ value: child, depth: current.depth + 1, parentKey: current.parentKey });
      });
    } else {
      for (const [key, child] of Object.entries(value)) {
        if (child && typeof child === "object") queue.push({ value: child, depth: current.depth + 1, parentKey: key });
      }
    }
  }

  const deduped: PreviewAnswerEntry[] = [];
  for (const entry of entries) {
    const identity = entry.keys[0] || (entry.number !== undefined ? `#${entry.number}` : "");
    if (!identity) continue;
    const existingIndex = deduped.findIndex((item) =>
      item.keys.some((key) => entry.keys.includes(key)) ||
      (item.number !== undefined && entry.number !== undefined && item.number === entry.number)
    );
    if (existingIndex < 0) {
      deduped.push(entry);
      continue;
    }
    const existing = deduped[existingIndex];
    const existingScore = existing.tokens.length * 20 + Object.keys(existing.solutionByLanguage).length * 2 + existing.previewOptions.length;
    const nextScore = entry.tokens.length * 20 + Object.keys(entry.solutionByLanguage).length * 2 + entry.previewOptions.length;
    if (nextScore > existingScore) deduped[existingIndex] = entry;
  }
  return deduped;
}

function questionMatchFingerprint(question: TestQuestion): string[] {
  const out: string[] = [];
  const add = (value: any) => {
    const text = compactAnswerText(value);
    if (text && text.length >= 4 && !out.includes(text)) out.push(text);
  };
  add(question.imageUrl?.split("?")[0]?.split("/").pop());
  Object.values(question.textByLanguage || {}).forEach(add);
  const optionSignature = question.options.map((option) => Object.values(option.textByLanguage || {})[0] || "").join("|");
  add(optionSignature);
  return out;
}

function pwPreviewRowsExact(root: any): any[] {
  const queue: any[] = [root];
  const seen = new Set<any>();

  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    // Exact /preview-test body:
    // { success, statusCode, data: { questions: [{ question, yourResult, ... }] } }
    for (const candidate of [
      value?.data?.questions,
      value?.questions,
      value?.data?.data?.questions,
    ]) {
      if (
        Array.isArray(candidate) &&
        candidate.length &&
        candidate.some((row: any) => row?.question && typeof row.question === "object")
      ) {
        return candidate;
      }
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }
  return [];
}

function pwSolutionDescriptionMap(questionRaw: any): LocalizedText {
  const descriptions = Array.isArray(questionRaw?.solutionDescription)
    ? questionRaw.solutionDescription
    : questionRaw?.solutionDescription
    ? [questionRaw.solutionDescription]
    : [];

  const byLanguage: LocalizedText = {};

  const add = (lang: string, html: string) => {
    const clean = s(html).trim();
    if (!clean) return;
    byLanguage[lang || "en"] = byLanguage[lang || "en"]
      ? `${byLanguage[lang || "en"]}<br/>${clean}`
      : clean;
  };

  for (const item of descriptions) {
    if (!item || typeof item !== "object") continue;

    const imageMap = item?.imageIds || item?.image_ids || item?.images;
    if (imageMap && typeof imageMap === "object") {
      for (const [lang, image] of Object.entries(imageMap)) {
        const url = imageValue(image);
        if (url) add(lang, `<img src="${url}" alt="Solution" style="max-width:100%;height:auto;display:block" />`);
      }
    }

    const textMap =
      item?.texts ||
      item?.text ||
      item?.solutionText ||
      item?.solution ||
      item?.description ||
      item?.content;
    const localized = localizedMap(textMap);
    for (const [lang, html] of Object.entries(localized)) add(lang, html);
  }

  // Some PW rows may expose solution text outside solutionDescription.
  if (!Object.keys(byLanguage).length) {
    const fallback = localizedMap(
      questionRaw?.solutionText ||
      questionRaw?.solutionTextMax ||
      questionRaw?.explanation ||
      ""
    );
    Object.assign(byLanguage, fallback);
  }

  return byLanguage;
}

function mergePwPreviewExact(
  base: TestQuestion[],
  previewRoot: any,
  globalMarks?: { positive?: number; negative?: number }
): { questions: TestQuestion[]; matched: number; totalPreview: number } {
  const rows = pwPreviewRowsExact(previewRoot);
  if (!rows.length) {
    return {
      questions: mergeReviewQuestions(base, previewRoot, globalMarks),
      matched: 0,
      totalPreview: 0,
    };
  }

  let matchedCount = 0;

  const questions = base.map((baseQuestion, index) => {
    const baseKeys = questionIdentityKeys(baseQuestion.raw, baseQuestion.id);
    const baseNumber = questionNumberValue(baseQuestion.raw) ?? index + 1;

    let row = rows.find((item: any) => {
      const q = item?.question;
      if (!q || typeof q !== "object") return false;
      const keys = questionIdentityKeys(q, idLike(q?._id || q?.id));
      if (keys.some((key) => baseKeys.includes(key))) return true;
      const qn = questionNumberValue(q);
      return qn !== undefined && qn === baseNumber;
    });

    if (!row && rows.length === base.length) row = rows[index];
    if (!row?.question) return baseQuestion;

    const q = row.question;
    const previewOptions = Array.isArray(q?.options) ? q.options : [];

    // Enrich the base Start/Resume questions with every localized variant that
    // Preview exposes, while preserving the original option IDs used by local answers.
    const previewText = localizedMap(
      q?.texts ??
      q?.question ??
      q?.questionText ??
      q?.text ??
      q?.title ??
      q?.description
    );

    const previewQuestionImages = localizedImageMap(
      q?.imageIds ||
      q?.image_ids ||
      q?.images ||
      q?.imageUrl ||
      q?.image
    );

    const enrichedOptions = baseQuestion.options.map((baseOption, optionIndex) => {
      const matchedPreviewOption =
        previewOptions.find((option: any, previewIndex: number) =>
          rawOptionId(option, previewIndex) === baseOption.id
        ) ||
        previewOptions[optionIndex] ||
        null;

      if (!matchedPreviewOption) return baseOption;

      const previewOptionText = localizedMap(
        matchedPreviewOption?.texts ??
        matchedPreviewOption?.text ??
        matchedPreviewOption?.option ??
        matchedPreviewOption?.value ??
        matchedPreviewOption?.title ??
        matchedPreviewOption?.name
      );

      const previewOptionImages = localizedImageMap(
        matchedPreviewOption?.imageIds ||
        matchedPreviewOption?.image_ids ||
        matchedPreviewOption?.images ||
        matchedPreviewOption?.imageUrl ||
        matchedPreviewOption?.image
      );

      const imageByLanguage = mergeLocalizedMaps(
        baseOption.imageByLanguage,
        previewOptionImages
      );

      return {
        ...baseOption,
        textByLanguage: mergeLocalizedMaps(
          baseOption.textByLanguage,
          previewOptionText
        ),
        imageByLanguage,
        imageUrl:
          localizedValue(imageByLanguage, "en") ||
          baseOption.imageUrl,
      };
    });

    // SOURCE OF TRUTH from the user's captured PW curl:
    // question.solutions = [correct option id, ...]
    const solutionTokens = answerTokenStrings(q?.solutions);
    const correctOptionIds = mapAnswerTokensToOptions(
      solutionTokens,
      baseQuestion.options,
      previewOptions
    );

    if (correctOptionIds.length) matchedCount += 1;

    const marks = questionMarking(q);
    const solutionByLanguage = pwSolutionDescriptionMap(q);
    const imageByLanguage = mergeLocalizedMaps(
      baseQuestion.imageByLanguage,
      previewQuestionImages
    );

    return {
      ...baseQuestion,
      textByLanguage: mergeLocalizedMaps(
        baseQuestion.textByLanguage,
        previewText
      ),
      imageByLanguage,
      imageUrl:
        localizedValue(imageByLanguage, "en") ||
        baseQuestion.imageUrl,
      options: enrichedOptions,
      positiveMarks:
        baseQuestion.positiveMarks ??
        marks.positive ??
        globalMarks?.positive,
      negativeMarks:
        globalMarks?.negative === 0
          ? 0
          : (
              baseQuestion.negativeMarks ??
              marks.negative ??
              globalMarks?.negative
            ),
      correctOptionIds: correctOptionIds.length
        ? correctOptionIds
        : baseQuestion.correctOptionIds,
      solutionByLanguage: Object.keys(solutionByLanguage).length
        ? mergeLocalizedMaps(baseQuestion.solutionByLanguage, solutionByLanguage)
        : baseQuestion.solutionByLanguage,
      solutionVideos: solutionVideosFromQuestion(q).length
        ? solutionVideosFromQuestion(q)
        : baseQuestion.solutionVideos,
    };
  });

  return { questions, matched: matchedCount, totalPreview: rows.length };
}

function mergeReviewQuestions(base: TestQuestion[], reviewRoot: any, globalMarks?: { positive?: number; negative?: number }): TestQuestion[] {
  // First use the normal question parser when preview returns complete question objects.
  const normalizedReview = normalizeQuestions(reviewRoot, globalMarks);
  let merged = base.map((question, index) => {
    const qKeys = questionIdentityKeys(question.raw, question.id);
    const qNumber = questionNumberValue(question.raw) ?? index + 1;
    const qFingerprints = questionMatchFingerprint(question);
    const matched = normalizedReview.find((candidate) => {
      const cKeys = questionIdentityKeys(candidate.raw, candidate.id);
      if (cKeys.some((key) => qKeys.includes(key))) return true;
      const cNumber = questionNumberValue(candidate.raw);
      if (cNumber !== undefined && qNumber !== undefined && cNumber === qNumber) return true;
      const cFingerprints = questionMatchFingerprint(candidate);
      return qFingerprints.some((fp) => cFingerprints.includes(fp));
    }) || (normalizedReview.length === base.length ? normalizedReview[index] : undefined);

    if (!matched) return question;

    // Never replace the original options merely to score the test. The user's selected
    // option ids belong to the original Q source. Translate preview answers onto those ids.
    const matchedAnswer = correctTokensFromQuestionObject(matched.raw);
    const translatedCorrect = mapAnswerTokensToOptions(
      matchedAnswer.tokens.length ? matchedAnswer.tokens : matched.correctOptionIds,
      question.options,
      matchedAnswer.previewOptions.length ? matchedAnswer.previewOptions : matched.raw?.options || []
    );

    return {
      ...question,
      positiveMarks: question.positiveMarks ?? matched.positiveMarks ?? globalMarks?.positive,
      negativeMarks: globalMarks?.negative === 0
        ? 0
        : (question.negativeMarks ?? matched.negativeMarks ?? globalMarks?.negative),
      textByLanguage: mergeLocalizedMaps(question.textByLanguage, matched.textByLanguage),
      imageByLanguage: mergeLocalizedMaps(question.imageByLanguage, matched.imageByLanguage),
      imageUrl:
        localizedValue(
          mergeLocalizedMaps(question.imageByLanguage, matched.imageByLanguage),
          "en"
        ) || question.imageUrl,
      options: question.options.map((option, optionIndex) => {
        const matchedOption = matched.options[optionIndex];
        if (!matchedOption) return option;
        const imageByLanguage = mergeLocalizedMaps(
          option.imageByLanguage,
          matchedOption.imageByLanguage
        );
        return {
          ...option,
          textByLanguage: mergeLocalizedMaps(
            option.textByLanguage,
            matchedOption.textByLanguage
          ),
          imageByLanguage,
          imageUrl: localizedValue(imageByLanguage, "en") || option.imageUrl,
        };
      }),
      correctOptionIds: translatedCorrect.length ? translatedCorrect : question.correctOptionIds,
      solutionByLanguage: Object.keys(matched.solutionByLanguage).length
        ? mergeLocalizedMaps(question.solutionByLanguage, matched.solutionByLanguage)
        : question.solutionByLanguage,
      solutionVideos: matched.solutionVideos?.length ? matched.solutionVideos : question.solutionVideos,
    };
  });

  // Then run a dedicated recursive answer-key extractor. This is the important path for
  // preview payloads that contain only questionId/qbgId + correctAnswer instead of full Q rows.
  const entries = extractPreviewAnswerEntries(reviewRoot);
  if (!entries.length) return merged;

  merged = merged.map((question, index) => {
    const qKeys = questionIdentityKeys(question.raw, question.id);
    const qNumber = questionNumberValue(question.raw) ?? index + 1;

    let entry = entries.find((item) => item.keys.some((key) => qKeys.includes(key)));
    if (!entry) entry = entries.find((item) => item.number !== undefined && item.number === qNumber);
    if (!entry && entries.length === merged.length) entry = entries[index];
    if (!entry) return question;

    const translatedCorrect = mapAnswerTokensToOptions(entry.tokens, question.options, entry.previewOptions);
    return {
      ...question,
      positiveMarks: question.positiveMarks ?? entry.positiveMarks ?? globalMarks?.positive,
      negativeMarks: globalMarks?.negative === 0
        ? 0
        : (question.negativeMarks ?? entry.negativeMarks ?? globalMarks?.negative),
      correctOptionIds: translatedCorrect.length ? translatedCorrect : question.correctOptionIds,
      solutionByLanguage: Object.keys(entry.solutionByLanguage).length ? entry.solutionByLanguage : question.solutionByLanguage,
    };
  });

  return merged;
}

function hasUsableAnswerKey(questions: TestQuestion[], answers?: Record<string, string[]>): boolean {
  const relevant = answers
    ? questions.filter((question) => (answers[question.id] || []).length > 0)
    : questions;
  if (!relevant.length) return questions.some((question) => question.correctOptionIds.length > 0);
  return relevant.every((question) => question.correctOptionIds.length > 0);
}
function titleFromPayload(...roots: any[]) {
  for (const root of roots) {
    const found = deepFindString(root, [
      "testName",
      "test_name",
      "testTitle",
      "test_title",
      "title",
      "name",
      "quizName",
      "quiz_name",
    ]);
    if (found) return found;
  }
  return "PW MAX Test";
}

function idLike(value: any): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return s(value);
  if (typeof value === "object") {
    return s(
      value?._id ||
      value?.id ||
      value?.testId ||
      value?.test_id ||
      value?.exerciseId ||
      value?.exercise_id ||
      ""
    );
  }
  return "";
}

function rowTestId(row: any) {
  return (
    idLike(row?.testId) ||
    idLike(row?.test_id) ||
    idLike(row?.exerciseId) ||
    idLike(row?.exercise_id) ||
    idLike(row?.test) ||
    ""
  );
}

function mappingIdFromRow(row: any): string {
  if (!row || typeof row !== "object") return "";

  for (const key of [
    "mappingId",
    "mapping_id",
    "testMappingId",
    "test_mapping_id",
    "studentTestMappingId",
    "student_test_mapping_id",
    "testStudentMappingId",
    "test_student_mapping_id",
    "userTestStudentMappingId",
    "user_test_student_mapping_id",
  ]) {
    const value = idLike(row?.[key]);
    if (value) return value;
  }

  // Exact PW Start/Resume response:
  // data.testStudentMapping._id
  for (const key of [
    "testStudentMapping",
    "test_student_mapping",
    "mapping",
    "testMapping",
    "studentMapping",
    "userTestStudentMapping",
  ]) {
    const obj = row?.[key];
    const value = idLike(obj);
    if (value) return value;
  }

  // When the recursive scanner is already sitting on the mapping object itself,
  // its own _id is the mapping id. Guard this so ordinary question/test objects
  // are never mistaken for a mapping.
  const looksLikeMapping = Boolean(
    row?.testActivityStatus != null ||
    row?.startedAt != null ||
    row?.endsAt != null ||
    row?.testSource != null ||
    row?.isAttempted != null ||
    row?.attempted != null
  );
  if (looksLikeMapping) {
    const own = idLike(row?._id || row?.id);
    if (own) return own;
  }

  return "";
}

function findMappingId(root: any, testId: string): string {
  const direct = mappingIdFromRow(root);
  if (direct) return direct;

  const queue: any[] = [root];
  const seen = new Set<any>();
  let fallback = "";

  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (!Array.isArray(value)) {
      const tid = rowTestId(value);
      const map = mappingIdFromRow(value);
      if (map && tid && tid === testId) return map;
      if (tid && tid === testId) {
        const own = s(value?._id || value?.id);
        if (own && own !== testId) return own;
      }
      if (!fallback && map) fallback = map;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }

  return fallback;
}


function statusEntryForTest(root: any, testId: string) {
  const direct = root?.data?.[testId];
  if (direct && typeof direct === "object") return direct;

  const queue: any[] = [root];
  const seen = new Set<any>();
  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (!Array.isArray(value)) {
      const tid = rowTestId(value);
      if (tid && tid === testId) return value;
    }
    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }
  return null;
}

function testObjectForId(root: any, testId: string) {
  const queue: any[] = [root];
  const seen = new Set<any>();
  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (!Array.isArray(value) && rowTestId(value) === testId) return value;
    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }
  return null;
}

function cohortIdFromRoots(...roots: any[]) {
  for (const root of roots) {
    if (!root) continue;
    const direct = s(
      deepFindPrimitive(root, [
        "cohortId",
        "cohort_id",
        "batchCohortId",
        "batch_cohort_id",
      ])
    );
    if (direct) return direct;

    const queue: any[] = [root];
    const seen = new Set<any>();
    while (queue.length) {
      const value = queue.shift();
      if (!value || typeof value !== "object" || seen.has(value)) continue;
      seen.add(value);

      if (!Array.isArray(value)) {
        for (const key of ["cohort", "batchCohort", "batch_cohort"]) {
          const obj = value?.[key];
          const id = s(obj?._id || obj?.id || obj?.cohortId || obj?.cohort_id);
          if (id) return id;
        }
      }
      for (const child of Object.values(value)) {
        if (child && typeof child === "object") queue.push(child);
      }
    }
  }
  return "";
}

function actionErrorMessage(result: ApiResult | null, fallback: string) {
  if (!result) return fallback;
  return s(result.data?.message || result.data?.detail || result.data?.error) || fallback;
}

function parseEpochMs(value: any): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 1e12) return value;
    if (value > 1e9) return value * 1000;
  }
  const raw = s(value);
  if (!raw) return 0;
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 1e9) return numeric > 1e12 ? numeric : numeric * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numericSeconds(value: any, unit: "seconds" | "minutes" | "auto" = "auto"): number {
  if (value == null || value === "") return 0;
  const raw = s(value).toLowerCase().trim();
  const n = Number(String(value).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (unit === "seconds") return Math.round(n);
  if (unit === "minutes") return Math.round(n * 60);
  if (/hour|hours|\bhr\b|\bhrs\b/.test(raw)) return Math.round(n * 3600);
  if (/minute|minutes|\bmin\b|\bmins\b/.test(raw)) return Math.round(n * 60);
  if (/second|seconds|\bsec\b|\bsecs\b/.test(raw)) return Math.round(n);

  // PW test duration fields are normally minutes when values are small.
  // Large plain numbers are treated as seconds.
  return n <= 600 ? Math.round(n * 60) : Math.round(n);
}

function instructionText(value: any): string {
  if (value == null) return "";
  if (typeof value === "string") {
    return value
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/p>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\s+/g, " ")
      .trim();
  }
  return "";
}

function durationFromInstructionText(...values: any[]): number {
  for (const value of values) {
    const text = instructionText(value);
    if (!text) continue;

    // 01:30:00 or 90:00 style values near a duration/time label.
    const clock = text.match(
      /(?:duration|test\s*duration|time\s*limit|total\s*time|समय|अवधि)[^0-9]{0,24}(\d{1,2}):(\d{2})(?::(\d{2}))?/i
    );
    if (clock) {
      if (clock[3] != null) {
        const h = Number(clock[1]);
        const m = Number(clock[2]);
        const sec = Number(clock[3]);
        const total = h * 3600 + m * 60 + sec;
        if (total > 0) return total;
      } else {
        const m = Number(clock[1]);
        const sec = Number(clock[2]);
        const total = m * 60 + sec;
        if (total > 0) return total;
      }
    }

    // "Duration: 1 hour 30 minutes"
    const combined = text.match(
      /(?:duration|test\s*duration|time\s*limit|total\s*time|समय|अवधि)[^0-9]{0,30}(?:(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr)\b)?[^0-9]{0,12}(?:(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min)\b)?/i
    );
    if (combined && (combined[1] || combined[2])) {
      const h = Number(combined[1] || 0);
      const m = Number(combined[2] || 0);
      const total = Math.round(h * 3600 + m * 60);
      if (total > 0) return total;
    }

    // "Duration: 90 minutes", "Time Limit - 2 hours"
    const single = text.match(
      /(?:duration|test\s*duration|time\s*limit|total\s*time|समय|अवधि)[^0-9]{0,30}(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|minutes?|mins?|min|seconds?|secs?|sec)\b/i
    );
    if (single) {
      const amount = Number(single[1]);
      const unit = single[2].toLowerCase();
      if (/hour|hr/.test(unit)) return Math.round(amount * 3600);
      if (/minute|min/.test(unit)) return Math.round(amount * 60);
      return Math.round(amount);
    }
  }

  return 0;
}

function timingInfo(...roots: any[]) {
  let durationSeconds = 0;
  let instructionsHtml = "";

  for (const root of roots) {
    if (!root) continue;

    if (!durationSeconds) {
      durationSeconds =
        numericSeconds(
          deepFindPrimitive(root, [
            "durationInSeconds",
            "duration_in_seconds",
            "testDurationInSeconds",
            "test_duration_in_seconds",
            "maxDurationInSeconds",
            "max_duration_in_seconds",
          ]),
          "seconds"
        ) ||
        numericSeconds(
          deepFindPrimitive(root, [
            "durationInMinutes",
            "duration_in_minutes",
            "testDurationInMinutes",
            "test_duration_in_minutes",
            "maxDurationInMinutes",
            "max_duration_in_minutes",
            "timeInMinutes",
            "time_in_minutes",
            "testTime",
            "timeLimit",
          ]),
          "minutes"
        ) ||
        numericSeconds(
          deepFindPrimitive(root, [
            "testDuration",
            "test_duration",
            "maxDuration",
            "max_duration",
            "duration",
          ]),
          "auto"
        );
    }

    if (!instructionsHtml) {
      instructionsHtml =
        s(deepFindPrimitive(root, [
          "instructionsHtml",
          "instructionsHTML",
          "instructions",
          "generalInstructions",
          "multiGeneralInstructions",
          "multiTestInstructions",
        ])) || "";
    }
  }

  if (!durationSeconds) {
    durationSeconds = durationFromInstructionText(
      instructionsHtml,
      ...roots.filter((root) => typeof root === "string")
    );
  }

  // Local attempt semantics: ONLY the configured test duration is used.
  // Upstream attempt remaining/start/end timestamps are intentionally ignored.
  return { durationSeconds, endAt: 0 };
}

function formatClock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0
    ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function resultSummary(questions: TestQuestion[], answers: Record<string, string[]>): ResultSummary {
    const attemptedQuestions = questions.filter((q) => (answers[q.id] || []).length > 0);
  const attempted = attemptedQuestions.length;
  const unattempted = Math.max(0, questions.length - attempted);

  let verifiedAttempted = 0;
  let unknownAttempted = 0;
  let correct = 0;
  let wrong = 0;
  let marks = 0;
  let attemptedMarksKnown = true;

  for (const q of attemptedQuestions) {
        const selected = answers[q.id] || [];

    // Never guess a result when Preview did not expose this question's key.
    if (!q.correctOptionIds.length) {
      unknownAttempted += 1;
      attemptedMarksKnown = false;
      continue;
    }

    verifiedAttempted += 1;

    const isCorrect = selected.length === q.correctOptionIds.length && selected.every((id: string) => q.correctOptionIds.includes(id));
    if (isCorrect) {
      correct += 1;

      if (q.positiveMarks === undefined) {
        attemptedMarksKnown = false;
      } else {
        marks += q.positiveMarks;
      }
    } else {
      wrong += 1;

      // undefined != zero. Only deduct when the actual question/instructions
      // explicitly supplied a negative mark. `0` means no negative marking.
      if (q.negativeMarks === undefined) {
        attemptedMarksKnown = false;
      } else {
        marks -= Math.abs(q.negativeMarks);
      }
    }
  }

  const scorable = unknownAttempted === 0;

  const accuracy =
    scorable
      ? attempted > 0
        ? (correct / attempted) * 100
        : 0
      : null;

  const hasAnyMarking = questions.some(
    (q) => q.positiveMarks !== undefined || q.negativeMarks !== undefined
  );

  const marksAvailable =
    scorable &&
    hasAnyMarking &&
    (attempted === 0 || attemptedMarksKnown);

  // Max marks is only shown when every question has an explicit positive mark.
  // A partial max would be misleading.
  const maxMarksKnown =
    questions.length > 0 &&
    questions.every((q) => q.positiveMarks !== undefined);

  const maxMarks = maxMarksKnown
    ? questions.reduce((sum, q) => sum + Number(q.positiveMarks || 0), 0)
    : null;

  return {
    attempted,
    unattempted,
    verifiedAttempted,
    unknownAttempted,
    correct: scorable ? correct : null,
    wrong: scorable ? wrong : null,
    accuracy,
    marks: marksAvailable ? marks : null,
    maxMarks,
    scorable,
    marksAvailable,
  };
}
function HtmlBlock({ html, className = "" }: { html: string; className?: string }) {
  if (!html) return null;
  return <SafeHtml html={html} className={className} />;
}

export default function UniversalTestPage() {
  const router = useRouter();
  const params = useParams<{ testId: string }>();
  const search = useSearchParams();

  const routeTestId = s(params?.testId || search.get("testId"));
  const testId =
    s(search.get("actualTestId")) ||
    s(search.get("dppTestId")) ||
    routeTestId;
  const batchId = s(search.get("batchId"));
  const batchScheduleId = s(search.get("batchScheduleId") || search.get("scheduleId"));
  const subjectId = s(search.get("subjectId") || search.get("batchSubjectId"));
  const chapterId = s(
    search.get("chapterId") ||
    search.get("topicId") ||
    search.get("tagId")
  );
  const queryMappingId = s(search.get("mappingId"));
  const source = s(search.get("testSource") || search.get("source"));
  const queryTitle = s(search.get("testName") || search.get("title"));

  const isDpp = useMemo(() => {
    return (
      source.toUpperCase() === "BATCH_QUIZ" ||
      Boolean(batchScheduleId) ||
      Boolean(subjectId) ||
      Boolean(search.get("exerciseId")) ||
      s(search.get("mode")).toLowerCase() === "dpp"
    );
  }, [source, batchScheduleId, subjectId, search]);

  const questionsCacheKey = useMemo(
    () => `questions:${isDpp ? "dpp" : "test"}:${testId || "unknown"}:${batchId || "none"}`,
    [isDpp, testId, batchId]
  );
  const previewCacheKey = useCallback(
    (mappingId: string) => `preview-v26-dpp-countup:${isDpp ? "dpp" : "test"}:${testId || "unknown"}:${mappingId || "none"}`,
    [isDpp, testId]
  );
  const previewTestCacheKey = useMemo(
    () => `preview-by-test-v26-dpp-countup:${isDpp ? "dpp" : "test"}:${testId || "unknown"}`,
    [isDpp, testId]
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [suggestedAction, setSuggestedAction] = useState<"START" | "RESUME" | "">("");
  const [preparing, setPreparing] = useState(false);
  const [ready, setReady] = useState(false);
  const [current, setCurrent] = useState(0);
 const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [dppElapsedSeconds, setDppElapsedSeconds] = useState(0);
  const dppTimerStartedAtRef = useRef(0);
  const [selectedLanguage, setSelectedLanguage] = useState("en");
  const [themeMode, setThemeMode] = useState<"system" | "light" | "dark">("system");
  const [systemDark, setSystemDark] = useState(false);
  const [online, setOnline] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [submitReason, setSubmitReason] = useState<"manual" | "timeout" | "">("");
  const [resultOpen, setResultOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultVerified, setResultVerified] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [resultMessage, setResultMessage] = useState("");
  const [resultSnapshot, setResultSnapshot] = useState<ResultSummary | null>(null);
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewMessage, setReviewMessage] = useState("");
  const [resolvedCohortId, setResolvedCohortId] = useState(s(search.get("cohortId")));
  const [resolvedDppScheduleId, setResolvedDppScheduleId] = useState(batchScheduleId);
  const [resolvedDppSubjectId, setResolvedDppSubjectId] = useState(subjectId);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const submittedRef = useRef(false);
  // Short-lived user-bound review grant, never a cached answer-key JSON.
  const reviewProofRef = useRef("");
  // Only a verified SUBMIT POST may put answer-ready questions here. They
  // never persist in browser storage or in the initial attempt JSON.
  // Review can then open synchronously without another network request.
  const submittedPreviewRef = useRef<{ questions: TestQuestion[]; mappingId: string } | null>(null);
  // The legacy zero-call Submit is LOCAL PRACTICE ONLY. This never claims to
  // submit selected answers to the student's upstream PW mapping.
  const publicPracticePreviewRef = useRef(false);
  const reviewReturnRef = useRef<ReviewReturnSnapshot | null>(null);
  const reviewReturnScopeRef = useRef("");
  const reviewReturnRestoredRef = useRef(false);
  const autoStartFromClickRef = useRef(false);

  const [state, setState] = useState<LoadState>({
    title: queryTitle || (isDpp ? "DPP Quiz" : "Test"),
    instructionsHtml: "",
    syllabusHtml: "",
    questions: [],
    languages: [{ code: "en", label: "English" }],
    mappingId: queryMappingId,
    statusText: "",
    durationSeconds: 0,
    endAt: 0,
    markingSource: "",
  });

  const effectiveTheme = themeMode === "system" ? (systemDark ? "dark" : "light") : themeMode;

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(Boolean(mq?.matches));
    sync();
    mq?.addEventListener?.("change", sync);
    return () => mq?.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    const sync = () => setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      if (window.innerWidth > 900) setMobilePaletteOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobilePaletteOpen(false);
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Every visit is a fresh UI attempt. Canonical Test/DPP content lives in backend R2;
  // local browser state never carries answers/current question across a reload.
  useEffect(() => {
    // An ordinary test visit starts fresh. Only the one-shot bookmark created
    // immediately before a review solution video can restore Review + question.
    const scope = batchId + ":" + testId;
    if (reviewReturnScopeRef.current !== scope) {
      reviewReturnScopeRef.current = scope;
      reviewReturnRestoredRef.current = false;
                  try {
              // takeReviewReturn ki jagah direct getItem use karo taaki data delete na ho
              const raw = sessionStorage.getItem(reviewReturnKey(batchId, testId));
              reviewReturnRef.current = raw ? JSON.parse(raw) : null;
            } catch {
              reviewReturnRef.current = null;
            }
    }
    try {
      sessionStorage.removeItem(`pwmax:test-local:v5:${testId || "unknown"}`);
      sessionStorage.removeItem(`pwmax:test-timer:v5:${testId || "unknown"}`);
    } catch {}
    setAnswers({});
    setCurrent(0);
    setSubmitted(false);
    setSubmitReason("");
    setResultOpen(false);
    setResultVerified(false);
    setPreviewReady(false);
    setResultMessage("");
    setResultSnapshot(null);
    setReviewMode(false);
    setReviewMessage("");
    submittedRef.current = false;
    reviewProofRef.current = "";
    submittedPreviewRef.current = null;
    publicPracticePreviewRef.current = false;
    // A different Test/DPP in the same client-side page instance needs its
    // own fresh one-click card intent; never reuse the prior test's flag.
    autoStartFromClickRef.current = false;
  }, [testId, batchId]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      if (!testId) {
        setError("Test ID missing.");
        setLoading(false);
        return;
      }

      if (!batchId) {
        setError("Batch ID missing.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setReady(false);
      setError("");
      setSuggestedAction("");

      try {
        // SINGLE UI REQUEST:
        // Browser asks only gettestjson. R2 lookup, Preview recovery and any
        // upstream recovery belong to the backend. The page never calls
        // status/instructions/start/resume/reattempt/preview directly.
        const qs = new URLSearchParams({
          batchid: batchId,
          testid: testId,
          source: isDpp ? "dpp" : "batch",
          mode: "attempt",
        });

        const exerciseId = s(search.get("exerciseId")) || testId;
        const cohortId = s(search.get("cohortId"));
        const mappingIdFromUrl = queryMappingId || s(search.get("mappingId"));
        const scheduleId = batchScheduleId || s(search.get("scheduleId"));
        const currentSubjectId = subjectId || s(search.get("subjectId"));

        if (queryTitle) qs.set("testname", queryTitle);
        if (mappingIdFromUrl) qs.set("mappingId", mappingIdFromUrl);
        if (cohortId) qs.set("cohortId", cohortId);

        // A solution-video return is NOT a fresh attempt. If the short-lived
        // review grant from Submit still exists, use the protected Review GET
        // on the very first request so we never fall onto a START/RESUME screen.
        let returnReviewGrant = "";
        if (reviewReturnRef.current) {
          try {
            returnReviewGrant =
              sessionStorage.getItem("pwmax:review-grant:v1:" + batchId + ":" + testId) || "";
          } catch {}
          if (returnReviewGrant) {
            qs.set("mode", "review");
            reviewProofRef.current = returnReviewGrant;
          }
        }

        // GET is read-only. No URL-supplied Start/Resume action is permitted.
        if (isDpp) {
          qs.set("exerciseId", exerciseId);
          if (scheduleId) qs.set("batchScheduleId", scheduleId);
          if (currentSubjectId) {
            qs.set("subjectId", currentSubjectId);
            qs.set("batchSubjectId", currentSubjectId);
          }
          if (chapterId) {
            qs.set("chapterId", chapterId);
            qs.set("topicId", chapterId);
          }
        }

        // Always revalidate online. Cloudflare edge cache + ETag handles repeat opens
        // without keeping canonical Test/DPP JSON in localStorage.
        const cachedPayload =
          readLongCache(questionsCacheKey) ||
          readLongCache(previewTestCacheKey);

        // A Test/DPP card's START click is a fresh, explicit user action.
        // Consume the one-shot intent BEFORE the initial network call and
        // send a single authenticated POST action=OPEN. The Worker chooses
        // START/RESUME according to the actual upstream status and returns
        // answer-free questions in this very response. Deep links, reloads
        // and Review returns stay read-only GET.
        let clickedOpen = false;
        if (!returnReviewGrant && !reviewReturnRef.current &&
            !autoStartFromClickRef.current) {
          try {
            clickedOpen = consumeAssessmentClick(sessionStorage, batchId, testId);
          } catch {}
          if (clickedOpen) autoStartFromClickRef.current = true;
        }
        const openBody = clickedOpen ? {
          action: "OPEN",
          exerciseId,
          cohortId,
          batchScheduleId: scheduleId,
          subjectId: currentSubjectId,
        } : undefined;
        const result = cachedPayload
          ? cachedApiResult(cachedPayload)
          : await getTestJson(qs, openBody, returnReviewGrant || undefined);

        if (cancelled) return;

        if (!result.res.ok || !result.data?.success) {
          if (result.res.status === 202) {
            const neededAction = result.data?.suggestedAction === "RESUME" ? "RESUME" : "START";
            setSuggestedAction(neededAction);
            // If the initial explicit OPEN POST already ran, do not send
            // any other Start/Resume request behind the student's back.
            // Offer the manual retry button with status-specific action.
          }
          const message =
            s(result.data?.message) ||
            (result.res.status === 202
              ? "Test is being prepared in R2. Please reopen the test."
              : `HTTP ${result.res.status}`);
          throw new Error(message);
        }

        const payload = result.data || {};
        const item = payload?.item || payload?.data || {};
        const globalMarks = globalMarkingFromInstructions(item, payload);
        const questions = normalizeQuestions(payload, globalMarks);

        if (!questions.length) {
          throw new Error("stored JSON loaded but no renderable questions were found.");
        }

        // The successful backend payload may already be canonical Preview/Result
        // (Q + answer key + solutions). Browser persistence stays disabled.
        writeLongCache(questionsCacheKey, payload);

        const resolvedMappingId =
          s(item?.mp) ||
          s(item?.mappingId) ||
          s(payload?.mappingId) ||
          mappingIdFromUrl;

        const resolvedCohort =
          s(item?.c) ||
          s(item?.cohortId) ||
          cohortId;

        const resolvedSchedule =
          s(item?.sc) ||
          s(item?.batchScheduleId) ||
          scheduleId;

        const resolvedSubject =
          s(item?.sj) ||
          s(item?.subjectId) ||
          currentSubjectId;

        if (resolvedCohort) setResolvedCohortId(resolvedCohort);
        if (resolvedSchedule) setResolvedDppScheduleId(resolvedSchedule);
        if (resolvedSubject) setResolvedDppSubjectId(resolvedSubject);

        const languages = detectLanguages(questions, item, payload);
        const compactDurationMinutes = Number(item?.du || 0);
        const durationSeconds =
          Number.isFinite(compactDurationMinutes) && compactDurationMinutes > 0
            ? Math.round(compactDurationMinutes * 60)
            : 0;

        const attemptStartedAt = Date.now();
        const endAt =
          durationSeconds > 0
            ? attemptStartedAt + durationSeconds * 1000
            : 0;

        if (isDpp) {
          dppTimerStartedAtRef.current = attemptStartedAt;
          setDppElapsedSeconds(0);
        }

        const markingSource = questions.some((q) => {
          const mark = questionMarking(q.raw);
          return mark.positive !== undefined || mark.negative !== undefined;
        })
          ? "question"
          : "";

        // Review-mode refresh is proof-gated by the API. Ordinary attempt GET
        // must never enable solution mode, even if a stale source says ready.
        setPreviewReady(Boolean(returnReviewGrant && isProtectedPreviewReady(payload) &&
          questions.some((q) => q.correctOptionIds.length > 0)));

        setState({
          title:
            queryTitle ||
            s(item?.n) ||
            s(payload?.title) ||
            (isDpp ? "DPP Quiz" : "Test"),
          instructionsHtml: "",
          syllabusHtml: "",
          questions,
          languages,
          mappingId: resolvedMappingId,
          statusText: payload?.answerKeyReady ? "STORAGE_PREVIEW" : "STORAGE",
          durationSeconds,
          endAt,
          markingSource,
        });

        // Restore the old in-memory Preview -> instant local practice Result.
        // Only an explicitly approved public practice snapshot can take this
        // path; an ordinary shared R2 sb flag does NOT identify this student.
        const hasAnswers = questions.some((q) => q.correctOptionIds.length > 0);
        const isPreviewReadyPayload = isProtectedPreviewReady(payload);
        const publicPractice = payload?.source === "r2-cdn-preview" &&
          process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW === "1" &&
          isPreviewReadyPayload && hasAnswers;
        publicPracticePreviewRef.current = Boolean(publicPractice);
        if (publicPractice || (returnReviewGrant && isPreviewReadyPayload && hasAnswers)) {
          submittedPreviewRef.current = { questions, mappingId: resolvedMappingId };
          setPreviewReady(true);
          if (publicPractice) {
            setResultMessage("Practice Preview ready. Submit shows a local result without a PW submission.");
          }
        } else {
          setPreviewReady(false);
          submittedPreviewRef.current = null;
        }

        setSelectedLanguage((old) =>
          languages.some((x) => x.code === old)
            ? old
            : languages[0]?.code || "en"
        );

        setRemainingSeconds(
          endAt > Date.now()
            ? Math.ceil((endAt - Date.now()) / 1000)
            : 0
        );

        setReady(true);
      } catch (e: any) {
        if (!cancelled) {
          setError(s(e?.message) || "Test panel could not be loaded.");
          setReady(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [
    testId,
    batchId,
    batchScheduleId,
    subjectId,
    chapterId,
    isDpp,
    queryMappingId,
    queryTitle,
    search,
  ]);


  // Preview is not warmed in the browser. testdpp.js handles R2 background sync,
  // while this page waits until Submit before requesting answer-key/review data.

    function closeLocalAttempt() {
    // Close discards only the local UI attempt. Backend R2 cache is unaffected.
    try {
      sessionStorage.removeItem(`pwmax:test-local:v5:${testId || "unknown"}`);
      sessionStorage.removeItem(`pwmax:test-timer:v5:${testId || "unknown"}`);
      sessionStorage.removeItem(reviewReturnKey(batchId, testId)); // <--- YEH ADD KARO
    } catch {}
    setAnswers({});
    setCurrent(0);
    setSubmitted(false);
    setSubmitReason("");
    setResultOpen(false);
    setResultVerified(false);
    setResultMessage("");
    setResultSnapshot(null);
    setReviewMode(false);
    setReviewMessage("");
    submittedRef.current = false;
    router.back();
  }

  // Real PW submit: user answers -> original Submit API -> Preview -> canonical R2 -> result.
  const submitWithPreview = useCallback(async (reason: "manual" | "timeout") => {
    if (submittedRef.current || submitting) return;

    if (reason === "manual" && typeof window !== "undefined") {
      const ok = window.confirm("Are you sure you want to submit the test?");
      if (!ok) return;
    }

    setSubmitting(true);
    setResultVerified(false);

    // Student action must always submit to the backend; a cached Preview
    // is never proof that this student's responses were submitted.
    setResultMessage("Submitting...");

    let mergedQuestions = state.questions;
    let verified = false;
    let message = "";

    try {
      if (!batchId) throw new Error("batchId missing.");
      // The backend may repair a missing mapping as part of this explicit POST.
      // A missing cohort is resolved by the backend on the same POST.

            const questionsResponses = state.questions.map((question) => {
        const selected = answers[question.id] || [];
        return {
          questionId: question.id,
          timeTaken: 0,
          attemptTime: 0,
          status: selected.length > 0 ? "Attempted" : "UnAttempted",
          markedSolutions: selected,
        };
      });

      const lastVisitedQuestionId =
        state.questions[current]?.id ||
        state.questions[0]?.id ||
        "";

      const submitBody: any = {
        mappingId: state.mappingId,
        cohortId: resolvedCohortId,
        batchId,
        questionsResponses,
        lastVisitedQuestionId,
        language: languageLabel(selectedLanguage),
      };

      if (isDpp && resolvedDppScheduleId) {
        submitBody.batchScheduleId = resolvedDppScheduleId;
      }

      const submitParams = new URLSearchParams({
        batchid: batchId,
        testid: testId,
        source: isDpp ? "dpp" : "batch",
        mode: "review",
        action: "submit",
      });

      if (queryTitle) submitParams.set("testname", queryTitle);
      if (state.mappingId) submitParams.set("mappingId", state.mappingId);
      if (resolvedCohortId) submitParams.set("cohortId", resolvedCohortId);

      if (isDpp) {
        submitParams.set("exerciseId", s(search.get("exerciseId")) || testId);
        if (resolvedDppScheduleId) submitParams.set("batchScheduleId", resolvedDppScheduleId);
        if (resolvedDppSubjectId) {
          submitParams.set("subjectId", resolvedDppSubjectId);
          submitParams.set("batchSubjectId", resolvedDppSubjectId);
        }
        if (chapterId) {
          submitParams.set("chapterId", chapterId);
          submitParams.set("topicId", chapterId);
        }
      }

      submitBody.action = "submit";
      submitBody.exerciseId = isDpp ? (s(search.get("exerciseId")) || testId) : "";
      submitBody.subjectId = isDpp ? resolvedDppSubjectId : "";

      // PRACTICE: The preloaded public Preview enables an instant local result.
      // VERIFIED REOPEN: A previously granted Review proof can reuse its Preview.
      // Otherwise always submit the student's actual responses to PW.
      const canReusePreview = previewReady && Boolean(submittedPreviewRef.current) &&
        (publicPracticePreviewRef.current || Boolean(reviewProofRef.current));
      if (canReusePreview) {
        mergedQuestions = submittedPreviewRef.current!.questions;
        submittedRef.current = true;
        setSubmitted(true);
        setSubmitReason(reason);
        const hasKey = mergedQuestions.some(q => q.correctOptionIds.length > 0);
        verified = hasKey && hasUsableAnswerKey(mergedQuestions, answers);
        message = publicPracticePreviewRef.current
          ? "Instant local PRACTICE result; no PW submission or upstream marks were recorded."
          : "Previously submitted Review restored from memory; no duplicate PW submission.";
      } else {
      // No authorized cached Preview: genuine PW Submit remains required.
      const preview = await getTestJson(submitParams, submitBody);
      if (!preview.res.ok || !isConfirmedAssessmentSubmit(preview.data)) {
        throw new Error(
          s(preview.data?.message) ||
          `PW submit / stored Preview failed (${preview.res.status || 0}).`
        );
      }
      previewData = preview.data;
      submittedRef.current = true;
      setSubmitted(true);
      setSubmitReason(reason);
      setResultMessage("Submitted to PW. Checking private R2 Preview...");

      const grantedProof = s(previewData?.reviewProof);
      if (grantedProof) {
        reviewProofRef.current = grantedProof;
        try {
          sessionStorage.setItem("pwmax:review-grant:v1:" + batchId + ":" + testId, grantedProof);
        } catch {}
      }
      const isPreviewReady = isProtectedPreviewReady(previewData);
      if (isPreviewReady) {
        const globalMarks = globalMarkingFromInstructions(state.instructionsHtml);
        const exactPreview = mergePwPreviewExact(
          state.questions, previewData, globalMarks
        );
        mergedQuestions = exactPreview.questions;
        const hasAnswerKey = mergedQuestions.some((q) => q.correctOptionIds.length > 0);
        setPreviewReady(hasAnswerKey);
        verified = hasAnswerKey && hasUsableAnswerKey(mergedQuestions, answers);
        if (hasAnswerKey) {
          submittedPreviewRef.current = {
            questions: mergedQuestions,
            mappingId: s(previewData?.mappingId) || state.mappingId || "",
          };
        }
                  message = verified
          ? "Submitted to PW. Q + Answers + Solutions verified from private R2 Preview."
          : "Submitted to PW. Preview returned but some answers are still unavailable.";
      } else {
        submittedPreviewRef.current = null;
        setPreviewReady(false);
        message = "Submitted successfully. PW Preview is syncing in private R2. Tap Retry Preview; no second submission will occur.";
      }
      }
    } catch (e: any) {
      message = s(e?.message) || "Submit failed.";

      if (!submittedRef.current) {
        setSubmitted(false);
        setSubmitting(false);
        setResultMessage(message);
        return;
      }
    }

    const exactResult = resultSummary(mergedQuestions, answers);

    if (verified) {
            const xpResults = mergedQuestions
        .filter((question) => (answers[question.id] || []).length > 0 && question.correctOptionIds.length > 0)
        .map((question) => {
          const selected = answers[question.id] || [];
          const isCorrect = 
            selected.length === question.correctOptionIds.length && 
            selected.every((id) => question.correctOptionIds.includes(id));
          return {
            questionId: question.id,
            correct: isCorrect,
          };
        });

      // XP is independent of Result/Review. Never delay the Result modal
      // after the one authenticated SUBMIT response is ready.
      void awardAssessmentXp({
        contentType: isDpp ? "dpp" : "test",
        contentId: testId,
        results: xpResults,
      }).catch(() => null);

    }

    setState((old) => ({
      ...old,
      questions: mergedQuestions,
    }));

    setResultSnapshot(exactResult);
    setResultVerified(verified);
    setResultMessage(message);
    setResultOpen(true);
    setSubmitting(false);
  }, [
    submitting,
    state.questions,
    state.instructionsHtml,
    state.mappingId,
    testId,
    batchId,
    isDpp,
    queryTitle,
    previewTestCacheKey,
    answers,
    current,
    selectedLanguage,
    resolvedCohortId,
    resolvedDppScheduleId,
    resolvedDppSubjectId,
    chapterId,
    search,
  ]);

  useEffect(() => {
    if (!isDpp || !ready || submitted) return;

    if (!dppTimerStartedAtRef.current) {
      dppTimerStartedAtRef.current = Date.now();
    }

    const syncElapsed = () => {
      const elapsed = Math.max(
        0,
        Math.floor(
          (Date.now() - dppTimerStartedAtRef.current) / 1000
        )
      );
      setDppElapsedSeconds(elapsed);
    };

    syncElapsed();
    const interval = window.setInterval(syncElapsed, 1000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncElapsed();
      }
    };
    const onFocus = () => syncElapsed();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [isDpp, ready, submitted]);

  useEffect(() => {
    if (!ready || submitted || !state.endAt) return;

    let deadlineTimer = 0;

    const sync = () => {
      const remainingMs = state.endAt - Date.now();
      const left = Math.max(0, Math.ceil(remainingMs / 1000));
      setRemainingSeconds(left);

      if (remainingMs <= 0 && !submittedRef.current) {
        void submitWithPreview("timeout");
      }
    };

    sync();

    // Visible countdown.
    const interval = window.setInterval(sync, 1000);

    // Exact deadline auto-submit. This is separate from the 1s display ticker.
    const delay = Math.max(0, state.endAt - Date.now());
    deadlineTimer = window.setTimeout(sync, delay + 40);

    // Mobile/background tabs can throttle intervals. Re-check immediately
    // whenever the page becomes active again.
    const onVisibility = () => {
      if (document.visibilityState === "visible") sync();
    };
    const onFocus = () => sync();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(deadlineTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [ready, submitted, state.endAt, submitWithPreview]);

  const liveResult = useMemo(() => resultSummary(state.questions, answers), [state.questions, answers]);
  const result = resultSnapshot || liveResult;
  const question = state.questions[current];

  function clearCurrent() {
    if (!question || submitted) return;
    setAnswers((old) => {
      const next = { ...old };
      delete next[question.id];
      return next;
    });
  }

  function nextQuestion() {
    setCurrent((x) => Math.min(state.questions.length - 1, x + 1));
  }

  async function enterReview() {
    if (!submittedRef.current && !submitted) {
      setReviewMessage("Submit this assessment before opening its protected Preview.");
      return;
    }
    setReviewLoading(true);
    setReviewMessage("");

    let nextQuestions = state.questions;
    let mappingId = state.mappingId;
    const submittedPreview = submittedPreviewRef.current;
    let loaded = Boolean(submittedPreview?.questions?.some(q => q.correctOptionIds.length > 0)) ||
      (previewReady && nextQuestions.some((q) => q.correctOptionIds.length > 0));

    try {
      // Already authorized by the successful SUBMIT POST: show the same
      // answer+solution payload instantly, no extra GET for Review.
      if (loaded) {
        if (submittedPreview) {
          setState(old => ({
            ...old, questions: submittedPreview.questions,
            mappingId: submittedPreview.mappingId || old.mappingId,
          }));
        }
        setResultOpen(false);
        setReviewMode(true);
        setReviewLoading(false);
        return;
      }

      let previewData = readLongCache(previewTestCacheKey);

      if (previewData == null) {
        if (!batchId) {
          throw new Error("batchId missing. Review is storage-only.");
        }

        const reviewParams = new URLSearchParams({
          batchid: batchId,
          testid: testId,
          source: isDpp ? "dpp" : "batch",
          mode: "review",
        });
        if (queryTitle) reviewParams.set("testname", queryTitle);
        if (isDpp) {
          if (resolvedDppSubjectId) {
            reviewParams.set("subjectId", resolvedDppSubjectId);
            reviewParams.set("batchSubjectId", resolvedDppSubjectId);
          }
          if (resolvedDppScheduleId) {
            reviewParams.set("batchScheduleId", resolvedDppScheduleId);
          }
          if (chapterId) {
            reviewParams.set("chapterId", chapterId);
            reviewParams.set("topicId", chapterId);
          }
        }

        let grant = reviewProofRef.current;
        if (!grant) {
          try { grant = sessionStorage.getItem("pwmax:review-grant:v1:" + batchId + ":" + testId) || ""; } catch {}
        }
        if (!grant) throw new Error("Submit this assessment before opening its protected review.");
        const preview = await getTestJson(reviewParams, undefined, grant);

        if (preview.res.ok && isProtectedPreviewReady(preview.data)) {
          previewData = preview.data;
          mappingId = s(preview.data?.mappingId) || mappingId;
        } else {
          setReviewMessage(
            s(preview.data?.message) ||
            "PW Preview is not ready in private R2 yet. Retry without submitting again."
          );
        }
      }

      if (previewData != null) {
        const globalMarks = globalMarkingFromInstructions(state.instructionsHtml);
        const exactPreview = mergePwPreviewExact(
          state.questions,
          previewData,
          globalMarks
        );

        nextQuestions = exactPreview.questions;
        loaded = isProtectedPreviewReady(previewData) &&
          nextQuestions.some((q) => q.correctOptionIds.length > 0);

        if (loaded) {
          writeLongCache(previewTestCacheKey, previewData);
          if (mappingId) writeLongCache(previewCacheKey(mappingId), previewData);
        }
      }

      if (!loaded) {
        setReviewMessage(
          "Preview not ready yet. Tap Retry Preview; your test is already submitted and will NOT submit again."
        );
      }
    } catch (e: any) {
      setReviewMessage(
        s(e?.message) || "PW Preview answer key could not be loaded for review."
      );
    }

    if (loaded) {
      setPreviewReady(true);
      setState((old) => ({
        ...old,
        questions: nextQuestions,
        mappingId: mappingId || old.mappingId,
      }));
      setResultOpen(false);
      setReviewMode(true);
    } else {
      // Keep the result modal, allowing another proof-gated read-only GET.
      setResultOpen(true);
      setReviewMode(false);
    }
    setReviewLoading(false);
  }
  useEffect(() => {
    const saved = reviewReturnRef.current;
    if (!ready || loading || !saved || reviewReturnRestoredRef.current ||
        !state.questions.length) return;
    reviewReturnRestoredRef.current = true;
    reviewReturnRef.current = null;
    const byId = state.questions.findIndex((item) => item.id === saved.questionId);
    const index = byId >= 0 ? byId : Math.min(saved.index, state.questions.length - 1);
    setCurrent(index);
        setAnswers(saved.selectedAnswers as any); // <--- as any add karo
    if (state.languages.some((lang) => lang.code === saved.language)) {
      setSelectedLanguage(saved.language);
    }
    setSubmitted(true); // review-only: never create another attempt or re-submit
    submittedRef.current = true;
    setResultOpen(false);
    if (previewReady && state.questions.some((item) => item.correctOptionIds.length > 0)) {
      setReviewMode(true);
    } else {
      // The existing proof-gated review loader can recover from server R2.
      // Do not send a new Start/Resume/Submit operation.
      void enterReview();
    }
  }, [ready, loading, state.questions, state.languages]);

  if (loading || preparing) {
    return (
      <main className="thor-loading">
        <style jsx>{styles}</style>
      <style jsx global>{`
        /* V15: real global content-fit rules.
           The main styles string is dynamic, so :global(...) inside that string
           is not transformed by styled-jsx. These selectors must live in an
           actual jsx global style block. */
        .question-text {
          width: 100%;
          max-width: 100%;
          min-width: 0;
          overflow-wrap: anywhere;
          word-break: normal;
        }

        .question-text img,
        img.question-image {
          display: block;
          width: auto !important;
          height: auto !important;
          max-width: 100% !important;
          object-fit: contain !important;
          box-sizing: border-box;
        }

        .question-text svg,
        .question-text video,
        .question-text canvas,
        .question-text iframe {
          max-width: 100% !important;
          height: auto;
          box-sizing: border-box;
        }

        .question-text table {
          display: block;
          width: 100%;
          max-width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }

        .question-text pre {
          max-width: 100%;
          overflow-x: auto;
          white-space: pre-wrap;
        }

        .question-text .katex-display,
        .question-text mjx-container {
          max-width: 100% !important;
          overflow-x: auto;
          overflow-y: hidden;
          -webkit-overflow-scrolling: touch;
        }

        .option-text {
          max-width: 100%;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .option-content img,
        .option-text img {
          width: auto !important;
          height: auto !important;
          max-width: 100% !important;
          object-fit: contain !important;
        }

        @media (max-width: 600px) {
          .question-text {
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible;
          }

          .question-text img,
          img.question-image {
            width: auto !important;
            height: auto !important;
            max-width: 100% !important;
            max-height: none !important;
            margin-left: auto !important;
            margin-right: auto !important;
          }

          .question-text > div,
          .question-text > p,
          .question-text > section {
            max-width: 100%;
          }
        }
      `}</style>
        <div className="loading-copy">Loading Test Panel...</div>
        <button type="button" className="cancel-link" onClick={closeLocalAttempt}>Cancel</button>
      </main>
    );
  }

  // A cold read must never change upstream attempt state. Only this
  // student-triggered button sends START/RESUME as a POST, with private/no-store
  // response; the page is reloaded to use its normal question bootstrap.
  async function prepareAttempt(confirmedAction?: "START" | "RESUME") {
    const requestedAction = confirmedAction || suggestedAction;
    if (!batchId || !testId || preparing || !requestedAction) return;
    setPreparing(true);
    try {
      const params = new URLSearchParams({
        batchid: batchId, testid: testId,
        source: isDpp ? "dpp" : "batch", mode: "attempt",
      });
      const scheduleId = resolvedDppScheduleId || batchScheduleId;
      const currentSubject = resolvedDppSubjectId || subjectId;
      const exerciseId = s(search.get("exerciseId")) || testId;
      if (isDpp) {
        params.set("exerciseId", exerciseId);
        if (scheduleId) params.set("batchScheduleId", scheduleId);
        if (currentSubject) {
          params.set("subjectId", currentSubject);
          params.set("batchSubjectId", currentSubject);
        }
        if (chapterId) params.set("chapterId", chapterId);
      }
      const prepared = await getTestJson(params, {
        action: requestedAction,
        cohortId: resolvedCohortId || s(search.get("cohortId")),
        subjectId: currentSubject,
        batchScheduleId: scheduleId,
        exerciseId,
      });
      if (!prepared.res.ok || prepared.data?.success !== true) {
        throw new Error(s(prepared.data?.message) || "Could not prepare assessment.");
      }
      // Render this authenticated POST's transient questions in memory.
      // No reload (which would lose the user-bound mapping), no localStorage.
      const payload = prepared.data;
      const item = payload?.data || {};
      const questions = normalizeQuestions(payload, globalMarkingFromInstructions(item, payload));
      if (!questions.length) throw new Error("No renderable questions returned for this assessment.");
      const languages = detectLanguages(questions, item, payload);
      const minutes = Number(item?.du || 0);
      const durationSeconds = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60) : 0;
      const attemptStartedAt = Date.now();
      const endAt = durationSeconds > 0 ? attemptStartedAt + durationSeconds * 1000 : 0;
      if (isDpp) {
        dppTimerStartedAtRef.current = attemptStartedAt;
        setDppElapsedSeconds(0);
      }
      if (payload.mappingId) setState((old) => ({...old, mappingId: s(payload.mappingId)}));
      if (payload.cohortId) setResolvedCohortId(s(payload.cohortId));
      if (payload.batchScheduleId) setResolvedDppScheduleId(s(payload.batchScheduleId));
      if (payload.subjectId) setResolvedDppSubjectId(s(payload.subjectId));
      const markingSource = questions.some(q => {
        const mark = questionMarking(q.raw);
        return mark.positive !== undefined || mark.negative !== undefined;
      }) ? "question" : "";
      setState({
        title: queryTitle || (isDpp ? "DPP Quiz" : "Test"),
        instructionsHtml: "", syllabusHtml: "",
        questions, languages,
        mappingId: s(payload.mappingId),
        statusText: "EXPLICIT_" + requestedAction,
        durationSeconds, endAt, markingSource,
      });
      setSelectedLanguage(languages[0]?.code || "en");
      setRemainingSeconds(durationSeconds);
      setSuggestedAction("");
      setError("");
      setReady(true);
    } catch (e: any) {
      setError(s(e?.message) || "Could not start or resume this assessment.");
    } finally {
      setPreparing(false);
    }
  }

  if (!ready || error) {
    return (
      <main className="thor-loading">
        <style jsx>{styles}</style>
        <div className="loading-copy">Unable to load test panel</div>
        <div className="load-error">{error || "Questions are not available for this test."}</div>
        <div className="error-actions">
          {suggestedAction && (
            <button type="button" onClick={() => void prepareAttempt()} disabled={preparing}>
              {preparing ? "Preparing..." : suggestedAction === "RESUME" ? "Resume Test/DPP" : "Start Test/DPP"}
            </button>
          )}
          <button type="button" onClick={closeLocalAttempt}>Back</button>
          <button type="button" onClick={() => window.location.reload()} disabled={preparing}>Retry</button>
        </div>
      </main>
    );
  }

    const selectedAnswer: string[] = question ? (answers[question.id] || []) : [];
  const currentCorrectIds = question?.correctOptionIds || [];
  const showCurrentPositive = question?.positiveMarks !== undefined;
  const showCurrentNegative = question?.negativeMarks !== undefined && Math.abs(question.negativeMarks || 0) > 0;

  return (
    <main className="thor-shell" data-theme={effectiveTheme}>
      <style jsx>{styles}</style>
      <style jsx global>{`
        /* V16 — active test-screen content fit.
           IMPORTANT: this block lives in the final thor-shell render, not only
           in the loading screen, so it remains active while the test is open. */

        .question-text,
        .option-text,
        .option-content {
          min-width: 0 !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        .question-text {
          width: 100% !important;
          overflow-wrap: anywhere;
          word-break: normal;
        }

        .question-text img,
        img.question-image,
        .option-text img,
        .option-content img {
          display: block !important;
          width: auto !important;
          height: auto !important;
          min-width: 0 !important;
          max-width: 100% !important;
          object-fit: contain !important;
          box-sizing: border-box !important;
        }

        .question-text svg,
        .question-text video,
        .question-text canvas,
        .question-text iframe {
          width: auto !important;
          height: auto !important;
          min-width: 0 !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        .question-text table,
        .question-text pre,
        .question-text .katex-display,
        .question-text mjx-container {
          max-width: 100% !important;
          overflow-x: auto !important;
          overflow-y: hidden;
          -webkit-overflow-scrolling: touch;
        }

        @media (max-width: 600px) {
          .question-pane,
          .question-scroll,
          .question-text,
          .option-content {
            min-width: 0 !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
          }

          .question-scroll {
            overflow-x: hidden !important;
          }

          /* Force large PW question screenshots to scale to the actual phone
             width. This overrides inline width/min-width from the upstream HTML. */
          .question-text img,
          img.question-image {
            width: min(100%, var(--pw-natural-width, 100%)) !important;
            height: auto !important;
            min-width: 0 !important;
            max-width: 100% !important;
            max-height: none !important;
            margin: 8px auto 10px !important;
            object-fit: contain !important;
          }

          .option-text img,
          .option-content img {
            width: 100% !important;
            height: auto !important;
            min-width: 0 !important;
            max-width: 100% !important;
            object-fit: contain !important;
          }

          /* PW HTML sometimes wraps an image/content in an inline fixed-width
             div/section. Override those wrappers as well. */
          .question-text [style*="width"],
          .question-text [style*="min-width"],
          .question-text [width] {
            min-width: 0 !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
          }

          .question-text > div,
          .question-text > section,
          .question-text > p {
            min-width: 0 !important;
            max-width: 100% !important;
          }

          .question-text iframe,
          .question-text video,
          .question-text canvas,
          .question-text svg {
            max-width: 100% !important;
          }
        }
      `}</style>

      <header className="thor-topbar">
        <button className="close-btn" type="button" onClick={closeLocalAttempt} aria-label="Close test">×</button>
        <h1 title={state.title}>{state.title}</h1>
        <div className="top-actions">
          <div className={`network-chip ${online ? "online" : "offline"}`} title={online ? "Online" : "Offline"}>
            <i />{online ? "Online" : "Offline"}
          </div>

          {isDpp ? (
            <div
              className={`timer-box ${
                state.durationSeconds > 0 &&
                remainingSeconds <= 60 &&
                !submitted
                  ? "danger"
                  : ""
              }`}
              title={
                state.durationSeconds > 0
                  ? `Elapsed: ${formatClock(
                      dppElapsedSeconds
                    )} • Limit: ${formatClock(
                      state.durationSeconds
                    )} • Auto-submit at limit`
                  : `Elapsed: ${formatClock(
                      dppElapsedSeconds
                    )}`
              }
            >
              <span className="clock-icon">◷</span>
              <b>{formatClock(dppElapsedSeconds)}</b>
            </div>
          ) : state.durationSeconds > 0 || state.endAt > 0 ? (
            <div
              className={`timer-box ${
                remainingSeconds <= 60 && !submitted
                  ? "danger"
                  : ""
              }`}
              title={`Instruction time: ${formatClock(
                state.durationSeconds
              )} • Auto-submit at 00:00`}
            >
              <span className="clock-icon">◷</span>
              <b>
                {submitted
                  ? "00:00"
                  : formatClock(remainingSeconds)}
              </b>
            </div>
          ) : (
            <div
              className="timer-box no-limit"
              title="No time limit found in test instructions"
            >
              <span className="clock-icon">◷</span>
              <b>No limit</b>
            </div>
          )}

          <label className="select-box compact-select">
            <span className="system-icon">▤</span>
            <select value={themeMode} onChange={(e: any) => setThemeMode(e.target.value as "system" | "light" | "dark")} aria-label="Theme">
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>

          {state.languages.length ? (
            <label
              className="select-box language-select"
              title="Question, options and solution language"
            >
              <span className="language-icon">文</span>
              <select
                value={selectedLanguage}
                onChange={(e: any) => setSelectedLanguage(e.target.value)}
                aria-label="Question language"
              >
                {state.languages.map((lang) => (
                  <option value={lang.code} key={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

                    {!reviewMode ? (
            submitted ? (
              <button type="button" className="submit-btn" onClick={() => setResultOpen(true)}>View Result</button>
            ) : (
              <button type="button" className="submit-btn" onClick={() => void submitWithPreview("manual")} disabled={submitting}>{submitting ? "Submitting..." : "Submit"}</button>
            )
          ) : (
            <>
              {result.scorable ? (
                <span className="review-score-chip">Score: {result.marks === null ? "—" : Number(result.marks.toFixed(2))} &nbsp; Acc: {result.accuracy === null ? "—" : `${Math.round(result.accuracy)}%`}</span>
              ) : null}
              <span className="solution-mode-chip">Solution Mode</span>
            </>
          )}
        </div>
      </header>

      <section className="test-body">
        <section className="question-pane">
          {!question ? (
            <div className="empty-question">Questions not available.</div>
          ) : (
            <div className="question-scroll">
              <div className="question-heading-row">
                <h2>Question {current + 1}</h2>
                {(showCurrentPositive || showCurrentNegative) ? (
                  <div className="marks-row" title={state.markingSource ? `Marking from ${state.markingSource}` : "Marking scheme"}>
                    {showCurrentPositive ? <span className="positive">+{question.positiveMarks}</span> : null}
                    {showCurrentNegative ? <span className="negative">-{Math.abs(question.negativeMarks || 0)}</span> : null}
                  </div>
                ) : null}
              </div>

              <div className="mobile-question-status" aria-hidden="true">
                <div className="mobile-question-status-row">
                  <span>{current + 1} / {state.questions.length}</span>
                    <span>{Object.values(answers).filter((a) => a.length > 0).length} answered</span>
                </div>
                <div className="mobile-question-progress">
                  <i
                    style={{
                      width: `${state.questions.length
                        ? Math.max(2, ((current + 1) / state.questions.length) * 100)
                        : 0}%`,
                    }}
                  />
                </div>
              </div>

              {question.subject ? <div className="subject-line">{question.subject}</div> : null}

              <HtmlBlock html={localizedValue(question.textByLanguage, selectedLanguage)} className="question-text" />
              {localizedValue(question.imageByLanguage, selectedLanguage) || question.imageUrl ? (
                <img
                  className="question-image"
                  src={localizedValue(question.imageByLanguage, selectedLanguage) || question.imageUrl}
                  alt={`Question ${current + 1} (${languageLabel(selectedLanguage)})`}
                />
              ) : null}

              <div className="thor-options">
                {question.options.map((option, index) => {
                                    const selected = selectedAnswer.includes(option.id); // <--- .includes() karo
                  const isCorrect = reviewMode && currentCorrectIds.includes(option.id);
                  const isWrongSelected = reviewMode && selected && currentCorrectIds.length > 0 && !isCorrect;
                  return (
                    <button
                      type="button"
                      key={option.id}
                      className={`thor-option ${question.isMultiSelect ? "multi" : ""} ${selected ? "selected" : ""} ${isCorrect ? "correct" : ""} ${isWrongSelected ? "wrong" : ""}`}
                      onClick={() => {
                        if (submitted || reviewMode) return;
                        setAnswers((old) => {
                          const current = old[question.id] || [];
                          if (question.isMultiSelect) {
                            if (current.includes(option.id)) {
                              return { ...old, [question.id]: current.filter((id) => id !== option.id) };
                            }
                            return { ...old, [question.id]: [...current, option.id] };
                          }
                          return { ...old, [question.id]: [option.id] };
                        });
                      }}
                      disabled={submitted || reviewMode}
                    >
                                            <span className="radio-dot" aria-hidden="true">
                        {question.isMultiSelect ? (
                          <i className="checkbox-mark" style={{ display: selected ? "grid" : "none" }}>✓</i>
                        ) : (
                          <i />
                        )}
                      </span>
                      <span className="option-letter">({String.fromCharCode(65 + index)})</span>
                      <span className="option-content">
                        <HtmlBlock html={localizedValue(option.textByLanguage, selectedLanguage)} className="option-text" />
                        {localizedValue(option.imageByLanguage, selectedLanguage) || option.imageUrl ? (
                          <img
                            src={localizedValue(option.imageByLanguage, selectedLanguage) || option.imageUrl}
                            alt={`Option ${index + 1} (${languageLabel(selectedLanguage)})`}
                          />
                        ) : null}
                      </span>
                      {isCorrect ? <span className="answer-tag correct-tag">Correct</span> : null}
                      {isWrongSelected ? <span className="answer-tag wrong-tag">Your answer</span> : null}
                    </button>
                  );
                })}
              </div>

              {reviewMode ? (
                <div className="solution-box">
                  <b>Solution</b>
                  {Object.keys(question.solutionByLanguage || {}).length ? (
                    <HtmlBlock html={localizedValue(question.solutionByLanguage, selectedLanguage)} className="solution-html" />
                  ) : currentCorrectIds.length ? (
                    <p>Correct option is highlighted above.</p>
                  ) : !question.solutionVideos?.length ? (
                    <p>Solution is not available for this question.</p>
                  ) : null}

                  {question.solutionVideos?.length ? (
                    <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                      {question.solutionVideos.map((video, index) => (
                        <button
                          key={`${video.url}-${index}`}
                          type="button"
                          onClick={() => {
                            try {
                                                          saveReviewReturn(sessionStorage, reviewReturnKey(batchId, testId), {
                              index: current,
                              questionId: question.id,
                              language: selectedLanguage,
                              selectedAnswers: answers as any, // <--- as any add karo
                            });
                            } catch {
                              // In private browsing, navigation still works.
                              // Review state may require reopening when storage is unavailable.
                            }
                            const returnTo = window.location.pathname + window.location.search;
                            // A raw CloudFront master.mpd in Preview may be
                            // expired by the time the student opens Review.
                            // Pass stable IDs so /watch can use the normal
                            // authorized /api/get-video-url signed resolver.
                            const stableChildId = video.childId || "";
                            const stableParentId = video.parentId || (
                              /^[a-f0-9]{24}$/i.test(batchId) ? batchId : ""
                            );
                            const canRefresh =
                              /^[a-f0-9]{24}$/i.test(stableChildId) &&
                              /^[a-f0-9]{24}$/i.test(stableParentId) &&
                              /\.mpd(?:$|\?)/i.test(video.url);
                            const watch = new URLSearchParams({
                              returnTo,
                              sourceUrl: video.url,
                              title:
                                video.title ||
                                `Solution Video · Question ${current + 1}`,
                              source: publicPracticePreviewRef.current ? "practice-test-solution" : "test-solution",
                              assessmentKind: isDpp ? "dpp" : "test",
                              testId,
                              questionId: question.id,
                              batchId,
                            });
                            // A fallback read-only Review refresh needs the
                            // exact DPP context; do not put token or mapping
                            // details into the navigation URL.
                            if (isDpp) {
                              const schedule = resolvedDppScheduleId || batchScheduleId;
                              const subj = resolvedDppSubjectId || subjectId;
                              if (schedule) watch.set("batchScheduleId", schedule);
                              if (subj) watch.set("subjectId", subj);
                              watch.set("exerciseId", s(search.get("exerciseId")) || testId);
                            }
                            if (canRefresh) {
                              watch.set("parentId", stableParentId);
                              watch.set("childId", stableChildId);
                            }
                            router.push(`/watch?${watch.toString()}`);
                          }}
                          style={{
                            width: "fit-content",
                            border: "1px solid rgba(37,99,235,.35)",
                            borderRadius: 10,
                            padding: "10px 14px",
                            fontWeight: 800,
                            cursor: "pointer",
                            background: "rgba(37,99,235,.10)",
                            color: "inherit",
                          }}
                        >
                          ▶ Watch Video{video.title ? ` — ${video.title}` : ""}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </section>

        {mobilePaletteOpen ? (
          <button
            type="button"
            className="palette-backdrop"
            aria-label="Close question palette"
            onClick={() => setMobilePaletteOpen(false)}
          />
        ) : null}

        <aside className={`palette-pane ${mobilePaletteOpen ? "mobile-open" : ""}`}>
          <div className="palette-title-row">
            <h2>Question Palette</h2>
            <button
              type="button"
              className="palette-close"
              onClick={() => setMobilePaletteOpen(false)}
              aria-label="Close question palette"
            >
              ×
            </button>
          </div>
          {reviewMessage ? <div className="review-message">{reviewMessage}</div> : null}
          <div className="palette-grid">
            {state.questions.map((q, index) => {
                            const answer = answers[q.id] || [];
              const attempted = answer.length > 0;
              const active = index === current;
              const correct = reviewMode && attempted && answer.length === q.correctOptionIds.length && answer.every((id) => q.correctOptionIds.includes(id));
              const wrong = reviewMode && attempted && q.correctOptionIds.length > 0 && !correct;
              return (
                <button
                  type="button"
                  key={q.id}
                  className={`${!reviewMode && attempted ? "attempted" : ""} ${active ? "active" : ""} ${correct ? "review-correct" : ""} ${wrong ? "review-wrong" : ""}`}
                  onClick={() => {
                    setCurrent(index);
                    setMobilePaletteOpen(false);
                  }}
                  aria-label={`Question ${index + 1}${attempted ? ", attempted" : ""}`}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>

          <div className="palette-legend">
            {reviewMode ? (
              <>
                <span><i className="legend-dot correct-dot" />Correct</span>
                <span><i className="legend-dot wrong-dot" />Wrong</span>
                <span><i className="legend-dot unattempted-dot" />Unattempted</span>
              </>
            ) : (
              <>
                <span><i className="legend-dot attempted-dot" />Attempted</span>
                <span><i className="legend-dot unattempted-dot" />Unattempted</span>
              </>
            )}
          </div>
        </aside>
      </section>

      <footer className="thor-footer">
        {!reviewMode ? (
          <button type="button" className="clear-action" onClick={clearCurrent} disabled={!question || (answers[question.id] || []).length === 0 || submitted}>Clear</button>
        ) : <span />}

        <div className="footer-right">
          <button
            type="button"
            className="mobile-palette-btn"
            onClick={() => setMobilePaletteOpen(true)}
            aria-label="Open question palette"
          >
            <span className="palette-icon">☷</span>
            <span>Q {current + 1}/{state.questions.length}</span>
          </button>
          <button
            type="button"
            className="prev-action"
            onClick={() => setCurrent((x) => Math.max(0, x - 1))}
            disabled={current === 0}
          >
            ‹ <span>Previous</span>
          </button>
          <button
            type="button"
            className="next-action"
            onClick={() => {
              if (current < state.questions.length - 1) nextQuestion();
              else if (!submitted) void submitWithPreview("manual");
            }}
          >
            <span>{reviewMode ? (current < state.questions.length - 1 ? "Next Solution" : "Done") : current < state.questions.length - 1 ? "Save & Next" : "Submit"}</span> ›
          </button>
        </div>
      </footer>


            {resultOpen ? (
        <div className="modal-backdrop" onClick={() => setResultOpen(false)}>
          <div className="result-modal" onClick={(e: any) => e.stopPropagation()}>
            <div className="result-kicker">TEST SUBMITTED</div>
            <button type="button" className="result-x" onClick={() => setResultOpen(false)}>×</button>
            <h2>Your Result Summary</h2>
            <p>{submitReason === "timeout" ? "Time completed. " : ""}{resultVerified ? "Your local answers were checked against the Preview answer key. " : ""}{resultMessage || "Your selected answers were evaluated locally using the available answer key."}</p>

            <div className={`result-cards ${result.marksAvailable ? "with-marks" : "without-marks"}`}>
              {result.marksAvailable ? (
                <div className="result-card marks-card">
                  <span>MARKS</span>
                  <b>{result.marks === null ? "—" : Number(result.marks.toFixed(2))}</b>
                  {result.maxMarks !== null ? <small>/ {Number(result.maxMarks.toFixed(2))}</small> : null}
                </div>
              ) : null}

              <div className="result-card accuracy-card">
                <span>ACCURACY</span>
                <b>{result.accuracy === null ? "—" : `${Math.round(result.accuracy)}%`}</b>
              </div>
              <div className="result-card attempted-card">
                <span>ATTEMPTED</span>
                <b>{result.attempted}/{state.questions.length}</b>
              </div>
            </div>

            <div className="result-mini-grid">
              <div><i className="ok-icon">✓</i><span>CORRECT</span><b>{result.correct === null ? "—" : result.correct}</b></div>
              <div><i className="bad-icon">△</i><span>WRONG</span><b>{result.wrong === null ? "—" : result.wrong}</b></div>
              <div><i className="skip-icon">?</i><span>UNATTEMPTED</span><b>{result.unattempted}</b></div>
            </div>

            {!result.scorable && result.attempted > 0 ? (
              <div className="result-note">
                {result.unknownAttempted > 0
                  ? `${result.unknownAttempted} attempted question${result.unknownAttempted === 1 ? "" : "s"} still do not have a verified Preview answer key. Marks and accuracy stay blank instead of showing a fake result.`
                  : "The Preview answer key is incomplete, so marks and accuracy stay blank instead of showing a fake result."}
              </div>
            ) : null}

            {reviewMessage ? <div className="result-note" role="status">{reviewMessage}</div> : null}
            <button type="button" className="continue-review" onClick={enterReview} disabled={reviewLoading}>
              {reviewLoading ? "CHECKING PRIVATE R2..." : previewReady ? "CONTINUE REVIEW" : "RETRY PREVIEW"}
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

const styles = `
  :global(*){box-sizing:border-box}
  :global(html,body){margin:0;min-height:100%;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
  :global(button),:global(select){font:inherit}
  :global(img){max-width:100%}

  .thor-loading{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fff;color:#718198;gap:24px}
  .loading-copy{font-size:20px;letter-spacing:.01em}.cancel-link{border:0;background:transparent;color:#111;font-weight:650;cursor:pointer;font-size:14px}
  .load-error{max-width:620px;text-align:center;color:#d14343;font-size:14px;padding:0 24px}.error-actions{display:flex;gap:12px}.error-actions button{border:1px solid #d8dee9;background:#fff;border-radius:8px;padding:10px 18px;cursor:pointer}.error-actions button:last-child{background:#111c36;color:#fff;border-color:#111c36}

  .thor-shell{--bg:#fff;--panel:#fff;--soft:#f6f8fb;--soft2:#eef2f7;--line:#d9e0ea;--text:#121722;--muted:#67768d;--navy:#111c36;--option:#fff;--shadow:rgba(31,41,55,.16);height:100vh;min-height:600px;background:var(--bg);color:var(--text);display:grid;grid-template-rows:74px minmax(0,1fr) 74px;overflow:hidden}
  .thor-shell[data-theme="dark"]{--bg:#10151f;--panel:#151c28;--soft:#1c2533;--soft2:#222d3c;--line:#334052;--text:#f5f7fb;--muted:#a5b0c2;--navy:#dfe7ff;--option:#151c28;--shadow:rgba(0,0,0,.45)}

  .thor-topbar{border-bottom:1px solid var(--line);display:flex;align-items:center;gap:18px;padding:0 22px 0 30px;background:var(--panel);z-index:10}.close-btn{width:30px;height:30px;border:0;background:transparent;font-size:25px;line-height:1;cursor:pointer;color:var(--text);padding:0}.thor-topbar h1{margin:0;font-size:20px;font-weight:780;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:34vw}.top-actions{margin-left:auto;display:flex;align-items:center;gap:10px}
  .network-chip{height:34px;padding:0 10px;border:1px solid var(--line);border-radius:999px;display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);background:var(--panel)}.network-chip i{width:7px;height:7px;border-radius:50%;background:#94a3b8}.network-chip.online i{background:#1db954}.network-chip.offline i{background:#ef4444}.timer-box{height:40px;border:1px solid var(--line);border-radius:6px;padding:0 12px;display:flex;align-items:center;gap:8px;background:var(--soft);min-width:88px;justify-content:center}.timer-box b{font-size:14px;letter-spacing:.04em}.timer-box.danger{border-color:#f2a6a6;color:#d82727}.timer-box.no-limit b{font-size:12px;letter-spacing:0;color:var(--muted)}.clock-icon{font-size:18px;color:var(--muted)}
  .select-box{height:40px;border:1px solid var(--line);border-radius:6px;background:var(--panel);display:flex;align-items:center;padding:0 8px;gap:6px}.select-box select{border:0;outline:0;background:transparent;color:var(--text);height:100%;cursor:pointer}.select-box option{color:#111;background:#fff}.compact-select select{min-width:76px}.language-select select{min-width:82px}.language-icon{font-size:14px;color:var(--muted);font-weight:800}.system-icon{color:var(--muted);font-size:17px}.submit-btn{height:40px;border:0;border-radius:6px;background:#16a34a;color:#fff;font-weight:700;padding:0 20px;cursor:pointer}.submit-btn:disabled{opacity:.5;cursor:not-allowed}.solution-mode-chip{height:36px;border-radius:999px;background:#e9fff1;color:#07813a;padding:0 13px;display:flex;align-items:center;font-size:12px;font-weight:800}.review-score-chip{height:36px;border-radius:8px;background:#eef6ff;color:#2454a6;padding:0 12px;display:flex;align-items:center;font-size:12px;font-weight:800;white-space:nowrap}

  .test-body{min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 320px;background:var(--bg)}.question-pane{min-width:0;border-right:1px solid var(--line);background:var(--panel);overflow:hidden}.question-scroll{height:100%;overflow:auto;padding:27px 7.1vw 115px 7.1vw}.question-heading-row{display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:1px solid var(--line);padding-bottom:15px;margin-bottom:46px}.question-heading-row h2{font-size:20px;margin:0;font-weight:760}.marks-row{display:flex;gap:12px}.marks-row span{padding:7px 12px;border-radius:5px;font-weight:780;font-size:14px}.positive{background:#dcfbe7;color:#0a9b3e}.negative{background:#ffe3e3;color:#e44343}.subject-line{font-size:12px;color:var(--muted);font-weight:700;margin:-30px 0 24px;text-transform:uppercase;letter-spacing:.04em}
  :global(.question-text){font-size:21px;line-height:1.36;color:var(--text);max-width:830px}:global(.question-text p){margin:0 0 12px}:global(.question-text img),.question-image{display:block;max-height:360px;margin:18px 0;object-fit:contain}.thor-options{display:flex;flex-direction:column;gap:12px;margin-top:28px;max-width:850px}.thor-option{width:100%;min-height:58px;border:1px solid var(--line);background:var(--option);color:var(--text);border-radius:10px;padding:13px 16px;display:flex;align-items:flex-start;gap:10px;text-align:left;cursor:pointer;position:relative}.thor-option:hover:not(:disabled){border-color:#a9b7cf;background:var(--soft)}.thor-option.selected{border-color:#35466a;box-shadow:0 0 0 1px #35466a inset}.thor-option.correct{border-color:#22a95a;background:#edfff3;box-shadow:none}.thor-option.wrong{border-color:#e44d5c;background:#fff1f2;box-shadow:none}.thor-shell[data-theme="dark"] .thor-option.correct{background:#123322}.thor-shell[data-theme="dark"] .thor-option.wrong{background:#3a1c22}.thor-option:disabled{cursor:default}.radio-dot{width:20px;height:20px;border:1.7px solid #8090a8;border-radius:50%;display:grid;place-items:center;flex:0 0 auto;margin-top:2px}.thor-option.selected .radio-dot{border-color:#101b35}.thor-option.selected .radio-dot i{width:10px;height:10px;background:#101b35;border-radius:50%}.thor-option.correct .radio-dot{border-color:#0e9f4d}.thor-option.correct .radio-dot i{background:#0e9f4d}.thor-option.wrong .radio-dot{border-color:#d93445}.thor-option.wrong .radio-dot i{background:#d93445}.option-letter{font-size:18px;line-height:1.25;min-width:30px}.option-content{font-size:18px;line-height:1.4;min-width:0;flex:1}:global(.option-text p){margin:0}.option-content img{max-height:180px;margin-top:8px}.answer-tag{font-size:10px;font-weight:800;border-radius:999px;padding:4px 7px;white-space:nowrap}.correct-tag{background:#c9f8d9;color:#087738}.wrong-tag{background:#ffd9de;color:#b51d2d}.solution-box{margin-top:28px;border:1px solid var(--line);border-radius:10px;background:var(--soft);padding:18px 20px}.solution-box>b{display:block;margin-bottom:10px;font-size:15px}.solution-box p{margin:0;color:var(--muted);font-size:14px}.solution-html{font-size:15px;line-height:1.55}

  .palette-pane{min-width:0;background:var(--panel);display:grid;grid-template-rows:62px minmax(0,1fr) auto;overflow:hidden}.palette-title-row{display:flex;align-items:center;justify-content:center;position:relative;border-bottom:1px solid var(--line)}.palette-title-row h2{font-size:18px;margin:0}.palette-close{display:none;position:absolute;right:10px;top:50%;transform:translateY(-50%);width:36px;height:36px;border:0;border-radius:8px;background:var(--soft);color:var(--text);font-size:24px;line-height:1;cursor:pointer}.palette-backdrop{display:none}.mobile-palette-btn{display:none}.review-message{padding:9px 12px;font-size:11px;color:#855b12;background:#fff5d8;border-bottom:1px solid #edd9a0}.palette-grid{align-content:start;overflow:auto;padding:16px 14px 22px;display:grid;grid-template-columns:repeat(5,1fr);gap:12px 10px}.palette-grid button{width:46px;height:46px;border-radius:50%;border:0;background:var(--soft2);color:var(--text);font-weight:700;cursor:pointer;justify-self:center}.palette-grid button.active{outline:2px solid var(--text);outline-offset:3px}.palette-grid button.attempted{background:#101c37;color:#fff}.palette-grid button.review-correct{background:#15a34a;color:#fff}.palette-grid button.review-wrong{background:#e33f4e;color:#fff}.palette-legend{border-top:1px solid var(--line);padding:16px 20px;display:grid;gap:10px;font-size:13px}.palette-legend span{display:flex;align-items:center;gap:10px}.legend-dot{width:16px;height:16px;border-radius:50%;border:1px solid var(--line);background:var(--soft2)}.attempted-dot{background:#101c37;border-color:#101c37}.correct-dot{background:#15a34a;border-color:#15a34a}.wrong-dot{background:#e33f4e;border-color:#e33f4e}

  .thor-footer{border-top:1px solid var(--line);background:var(--panel);display:flex;align-items:center;justify-content:space-between;padding:0 16px;z-index:12}.thor-footer button{height:40px;border-radius:7px;cursor:pointer}.mobile-palette-btn{border:1px solid var(--line);background:var(--soft);color:var(--text);padding:0 11px;align-items:center;gap:6px;font-size:12px;font-weight:800;white-space:nowrap}.palette-icon{font-size:16px}.thor-footer button:disabled{opacity:.45;cursor:not-allowed}.clear-action{border:1px solid var(--line);background:var(--panel);color:var(--muted);padding:0 16px}.footer-right{display:flex;gap:12px}.prev-action{border:0;background:var(--soft);color:var(--muted);padding:0 16px}.next-action{border:0;background:#111c36;color:#fff;padding:0 18px;font-weight:700}.thor-shell[data-theme="dark"] .next-action{background:#eef3ff;color:#111827}

    .radio-dot .checkbox-mark {
    font-style: normal;
    font-size: 12px;
    font-weight: 900;
    color: #101b35;
    width: 100%;
    height: 100%;
    place-items: center;
    line-height: 1;
  }
  .thor-option.selected .checkbox-mark {
    display: grid !important;
  }
  .thor-option.correct .checkbox-mark { color: #0e9f4d; }
  .thor-option.wrong .checkbox-mark { color: #d93445; }
  .thor-option.multi .radio-dot{border-radius:4px}

  .mobile-question-status{display:none}
  .mobile-question-status-row{display:flex;align-items:center;justify-content:space-between}
  .mobile-question-progress{height:4px;border-radius:999px;background:var(--soft2);overflow:hidden}
  .mobile-question-progress i{display:block;height:100%;border-radius:inherit;background:var(--navy);transition:width .18s ease}
  .submit-short{display:none}

  .modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.56);z-index:100;display:grid;place-items:center;padding:20px}.result-modal{width:min(670px,96vw);max-height:90vh;overflow:auto;background:#fff;color:#121722;border-radius:24px;box-shadow:0 25px 90px rgba(0,0,0,.32);padding:34px 32px 32px;position:relative}.result-kicker{font-size:12px;font-weight:900;letter-spacing:.24em;margin-bottom:10px}.result-x{position:absolute;right:22px;top:20px;width:34px;height:34px;border:0;background:transparent;font-size:24px;cursor:pointer}.result-modal h2{font-size:30px;margin:0 0 6px;font-weight:850}.result-modal>p{margin:0 0 24px;color:#6f7d95;font-size:14px}.result-cards{display:grid;gap:12px;margin-bottom:16px}.result-cards.with-marks{grid-template-columns:repeat(3,1fr)}.result-cards.without-marks{grid-template-columns:repeat(2,1fr)}.result-card{min-height:122px;border:1px solid #dbe2ee;border-radius:16px;padding:20px 16px;display:flex;flex-direction:column;justify-content:center}.result-card span,.result-mini-grid span{font-size:12px;color:#68768e;font-weight:750}.result-card b{font-size:31px;line-height:1.1;margin-top:5px}.result-card small{font-size:12px;color:#8490a2}.marks-card{background:#edf5ff}.marks-card b{color:#1749d1}.accuracy-card{background:#eefcf4}.accuracy-card b{color:#0a8740}.attempted-card{background:#f5f1ff}.attempted-card b{color:#6326df}.result-mini-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.result-mini-grid>div{min-height:82px;border:1px solid #dbe2ee;border-radius:14px;padding:15px;display:grid;grid-template-columns:38px 1fr;grid-template-rows:auto auto;align-items:center}.result-mini-grid i{grid-row:1/3;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:900}.result-mini-grid b{font-size:25px}.ok-icon{background:#cff9e1;color:#0aa65a}.bad-icon{background:#ffe0e4;color:#f03d51}.skip-icon{background:#edf2f7;color:#6e7c91}.result-note{margin-top:14px;border-radius:10px;background:#fff5dd;color:#805d18;padding:10px 12px;font-size:12px;line-height:1.45}.continue-review{margin-top:24px;width:100%;height:50px;border:0;border-radius:14px;background:#111c36;color:#fff;font-weight:850;letter-spacing:.08em;cursor:pointer}.continue-review:disabled{opacity:.65;cursor:wait}

  @media(max-width:900px){
    .thor-shell{
      height:100vh;
      height:100dvh;
      min-height:0;
      grid-template-rows:auto minmax(0,1fr) auto;
      padding-top:env(safe-area-inset-top);
      background:var(--bg)
    }

    /* Compact two-row exam header — no horizontal scrolling */
    .thor-topbar{
      min-height:0;
      padding:8px 10px 9px;
      gap:8px;
      display:grid;
      grid-template-columns:40px minmax(0,1fr);
      grid-template-rows:40px auto;
      align-items:center;
      background:color-mix(in srgb,var(--panel) 96%,transparent);
      backdrop-filter:blur(14px);
      -webkit-backdrop-filter:blur(14px);
      box-shadow:0 1px 10px var(--shadow)
    }
    .close-btn{
      grid-column:1;
      grid-row:1;
      order:initial;
      width:38px;
      height:38px;
      border-radius:11px;
      background:var(--soft);
      font-size:24px;
      display:grid;
      place-items:center
    }
    .thor-topbar h1{
      grid-column:2;
      grid-row:1;
      order:initial;
      max-width:none;
      width:100%;
      font-size:15px;
      line-height:1.2;
      padding-right:2px
    }
    .top-actions{
      grid-column:1/-1;
      grid-row:2;
      order:initial;
      width:100%;
      margin:0;
      padding:0;
      gap:6px;
      display:grid;
      grid-template-columns:minmax(100px,1.25fr) minmax(78px,.95fr) minmax(82px,1fr) auto;
      overflow:visible;
      align-items:stretch
    }
    .network-chip{display:none}
    .timer-box,.select-box,.submit-btn{
      height:38px;
      min-width:0;
      border-radius:10px;
      flex:none
    }
    .timer-box{
      width:100%;
      padding:0 9px;
      position:static;
      justify-content:center;
      border-color:var(--line);
      background:var(--soft)
    }
    .timer-box b{font-size:13px}
    .clock-icon{font-size:16px}
    .select-box{
      width:100%;
      padding:0 7px;
      overflow:hidden;
      justify-content:center
    }
    .select-box select{
      width:100%;
      min-width:0!important;
      font-size:13px;
      padding:0;
      text-overflow:ellipsis
    }
    .system-icon,.language-icon{flex:0 0 auto;font-size:13px}
    .submit-btn{
      margin:0;
      min-width:74px;
      padding:0 12px;
      font-size:12px;
      box-shadow:0 4px 12px rgba(22,163,74,.20)
    }
    .submit-full{display:none}
    .submit-short{display:inline}
    .solution-mode-chip,.review-score-chip{
      height:38px;
      min-width:0;
      border-radius:10px;
      padding:0 9px;
      font-size:11px;
      overflow:hidden;
      text-overflow:ellipsis
    }

    /* Question viewport */
    .test-body{grid-template-columns:1fr;min-height:0}
    .question-pane{border-right:0;min-height:0;background:var(--bg)}
    .question-scroll{
      height:100%;
      overscroll-behavior-y:contain;
      -webkit-overflow-scrolling:touch;
      padding:14px 12px calc(22px + env(safe-area-inset-bottom))
    }
    .question-heading-row{
      margin:0;
      padding:0 2px 11px;
      gap:8px;
      border-bottom:0;
      align-items:center
    }
    .question-heading-row h2{
      font-size:17px;
      font-weight:850;
      letter-spacing:-.01em
    }
    .marks-row{gap:5px}
    .marks-row span{
      padding:5px 8px;
      border-radius:8px;
      font-size:11px
    }

    .mobile-question-status{
      display:block;
      margin:0 2px 16px;
      color:var(--muted);
      font-size:11px;
      font-weight:750
    }
    .mobile-question-status-row{margin-bottom:7px}
    .mobile-question-progress{height:4px}

    .subject-line{
      display:inline-flex;
      max-width:100%;
      margin:0 0 13px;
      padding:5px 9px;
      border-radius:999px;
      background:var(--soft);
      font-size:10px;
      letter-spacing:.045em
    }

    :global(.question-text){
      font-size:17px;
      line-height:1.48;
      letter-spacing:-.005em
    }
    :global(.question-text p){margin:0 0 10px}
    :global(.question-text img),.question-image{
      width:auto;
      max-width:100%;
      max-height:43vh;
      margin:12px auto 16px;
      border-radius:8px
    }

    .thor-options{
      gap:10px;
      margin-top:18px;
      max-width:none
    }
    .thor-option{
      min-height:58px;
      padding:13px 12px;
      gap:10px;
      border-radius:13px;
      box-shadow:0 1px 1px rgba(0,0,0,.02);
      touch-action:manipulation;
      -webkit-tap-highlight-color:transparent
    }
    .thor-option:active:not(:disabled){transform:scale(.995)}
    .radio-dot{
      width:21px;
      height:21px;
      margin-top:1px
    }
    .option-letter{
      font-size:16px;
      min-width:24px;
      font-weight:800
    }
    .option-content{
      font-size:16px;
      line-height:1.45
    }
    .option-content img{
      max-width:100%;
      max-height:28vh;
      border-radius:7px
    }
    .answer-tag{font-size:9px;padding:4px 6px}

    .solution-box{
      margin-top:18px;
      padding:14px 13px;
      border-radius:13px
    }
    .solution-box>b{font-size:14px}
    .solution-html{font-size:14px;line-height:1.55}
    .solution-html :global(img){
      max-width:100%!important;
      height:auto!important;
      border-radius:8px
    }

    /* Smooth, thumb-friendly question drawer */
    .palette-backdrop{
      display:block;
      position:fixed;
      inset:0;
      z-index:39;
      border:0;
      background:rgba(7,12,22,.52);
      backdrop-filter:blur(2px);
      -webkit-backdrop-filter:blur(2px)
    }
    .palette-pane{
      position:fixed;
      right:0;
      top:env(safe-area-inset-top);
      bottom:0;
      width:min(350px,92vw);
      z-index:40;
      border-left:1px solid var(--line);
      border-radius:22px 0 0 0;
      box-shadow:-18px 0 48px rgba(0,0,0,.22);
      display:grid;
      transform:translateX(105%);
      transition:transform .22s cubic-bezier(.22,.8,.22,1);
      padding-bottom:env(safe-area-inset-bottom)
    }
    .palette-pane.mobile-open{transform:translateX(0)}
    .palette-title-row{
      min-height:62px;
      padding:0 54px 0 18px;
      justify-content:flex-start
    }
    .palette-title-row h2{font-size:17px}
    .palette-close{
      display:grid;
      place-items:center;
      width:40px;
      height:40px;
      right:11px;
      border-radius:12px
    }
    .palette-grid{
      padding:15px 13px 20px;
      gap:11px 7px
    }
    .palette-grid button{
      width:46px;
      height:46px;
      touch-action:manipulation
    }
    .palette-grid button.active{
      outline-width:2px;
      outline-offset:2px
    }
    .palette-legend{
      padding:13px 17px;
      gap:8px;
      font-size:12px
    }

    /* Bottom navigation behaves like a mobile exam app */
    .thor-footer{
      min-height:62px;
      padding:7px 8px calc(7px + env(safe-area-inset-bottom));
      gap:6px;
      display:grid;
      grid-template-columns:auto minmax(0,1fr);
      background:color-mix(in srgb,var(--panel) 97%,transparent);
      backdrop-filter:blur(14px);
      -webkit-backdrop-filter:blur(14px);
      box-shadow:0 -3px 16px var(--shadow)
    }
    .thor-footer>span{display:none}
    .thor-footer button{
      height:46px;
      min-height:44px;
      border-radius:12px;
      touch-action:manipulation;
      -webkit-tap-highlight-color:transparent
    }
    .clear-action{
      min-width:58px;
      padding:0 10px;
      font-size:12px
    }
    .footer-right{
      min-width:0;
      width:100%;
      gap:6px;
      display:grid;
      grid-template-columns:auto auto minmax(105px,1fr)
    }
    .mobile-palette-btn{
      display:flex;
      justify-content:center;
      min-width:72px;
      padding:0 9px;
      font-size:11px
    }
    .palette-icon{font-size:15px}
    .prev-action{
      min-width:46px;
      padding:0 12px;
      font-size:20px
    }
    .prev-action span{display:none}
    .next-action{
      width:100%;
      min-width:0;
      padding:0 12px;
      font-size:12px;
      font-weight:850;
      box-shadow:0 4px 12px rgba(17,28,54,.16)
    }

    /* Result becomes a comfortable bottom sheet on phones/tablets */
    .modal-backdrop{
      align-items:end;
      padding:0;
      background:rgba(0,0,0,.58)
    }
    .result-modal{
      width:100%;
      max-height:92dvh;
      border-radius:24px 24px 0 0;
      padding:28px 16px calc(18px + env(safe-area-inset-bottom));
      box-shadow:0 -18px 55px rgba(0,0,0,.25)
    }
    .result-modal:before{
      content:"";
      display:block;
      width:42px;
      height:4px;
      border-radius:99px;
      background:#cbd3df;
      margin:-14px auto 16px
    }
    .result-x{top:14px;right:13px}
    .result-modal h2{font-size:25px;padding-right:32px}
    .result-modal>p{font-size:13px;margin-bottom:18px}
    .result-cards.with-marks,.result-cards.without-marks{
      grid-template-columns:repeat(2,minmax(0,1fr));
      gap:9px
    }
    .result-card{
      min-height:98px;
      padding:13px 11px;
      border-radius:14px
    }
    .result-card b{font-size:26px}
    .result-mini-grid{
      grid-template-columns:repeat(3,minmax(0,1fr));
      gap:7px
    }
    .result-mini-grid>div{
      min-height:74px;
      padding:10px 7px;
      grid-template-columns:28px 1fr
    }
    .result-mini-grid i{width:26px;height:26px;font-size:12px}
    .result-mini-grid b{font-size:20px}
    .result-mini-grid span{font-size:10px}
    .continue-review{
      position:sticky;
      bottom:0;
      height:50px;
      margin-top:18px;
      border-radius:13px
    }
  }

  @media(max-width:520px){
    .thor-topbar{
      padding-left:8px;
      padding-right:8px;
      grid-template-columns:38px minmax(0,1fr)
    }
    .close-btn{width:36px;height:36px}
    .thor-topbar h1{font-size:14px}
    .top-actions{
      gap:5px;
      grid-template-columns:minmax(91px,1.18fr) minmax(68px,.82fr) minmax(72px,.9fr) auto
    }
    .timer-box,.select-box,.submit-btn{height:36px}
    .timer-box{padding:0 7px}
    .timer-box b{font-size:12px}
    .clock-icon{font-size:15px}
    .select-box{padding:0 5px}
    .select-box select{font-size:12px}
    .system-icon,.language-icon{font-size:12px}
    .submit-btn{min-width:62px;padding:0 9px;font-size:11px}

    .question-scroll{padding:12px 10px calc(18px + env(safe-area-inset-bottom))}
    .question-heading-row h2{font-size:16px}
    .mobile-question-status{margin-bottom:14px}
    :global(.question-text){font-size:16px;line-height:1.48}
    .thor-option{min-height:56px;padding:12px 10px}
    .option-letter,.option-content{font-size:15px}
    .radio-dot{width:19px;height:19px}
    .answer-tag{font-size:8px}

    .thor-footer{
      min-height:60px;
      padding-left:6px;
      padding-right:6px
    }
    .thor-footer button{height:44px}
    .clear-action{min-width:50px;padding:0 8px;font-size:11px}
    .footer-right{gap:5px;grid-template-columns:auto auto minmax(92px,1fr)}
    .mobile-palette-btn{min-width:64px;padding:0 7px;font-size:10px}
    .prev-action{min-width:42px;padding:0 9px}
    .next-action{padding:0 8px;font-size:11px}

    .result-cards.with-marks,.result-cards.without-marks{grid-template-columns:1fr 1fr}
    .result-mini-grid{grid-template-columns:1fr}
    .result-mini-grid>div{
      min-height:62px;
      padding:9px 11px;
      grid-template-columns:32px 1fr
    }
  }

  @media(max-width:390px){
    .top-actions{
      grid-template-columns:minmax(86px,1.1fr) minmax(62px,.8fr) minmax(66px,.85fr) auto
    }
    .language-icon,.system-icon{display:none}
    .select-box{padding:0 4px}
    .submit-btn{min-width:58px;padding:0 7px}
    .mobile-palette-btn span:last-child{font-size:0}
    .mobile-palette-btn span:last-child:after{
      content:"Q";
      font-size:11px
    }
    .clear-action{min-width:46px;padding:0 6px}
  }

  @media(max-width:900px) and (orientation:landscape) and (max-height:520px){
    .thor-topbar{
      grid-template-columns:38px minmax(0,1fr) minmax(330px,auto);
      grid-template-rows:38px;
      padding:5px 8px
    }
    .close-btn{grid-column:1;grid-row:1;width:34px;height:34px}
    .thor-topbar h1{grid-column:2;grid-row:1;font-size:13px}
    .top-actions{
      grid-column:3;
      grid-row:1;
      grid-template-columns:96px 72px 76px auto;
      max-width:430px
    }
    .timer-box,.select-box,.submit-btn{height:34px}
    .question-scroll{padding-top:10px}
    .palette-pane{width:min(330px,60vw)}
  }

  /* =========================================================
     V14 MOBILE FOCUS MODE
     Goal: give the QUESTION the maximum possible screen area.
     Core logic is unchanged.
     ========================================================= */

  @media(max-width:600px){
    .thor-shell{
      grid-template-rows:auto minmax(0,1fr) auto;
    }

    /* One compact control bar. Test title is intentionally hidden on phones
       so the student sees more of the actual question. */
    .thor-topbar{
      display:grid;
      grid-template-columns:34px minmax(78px,1.25fr) minmax(62px,.85fr) minmax(64px,.9fr) auto;
      grid-template-rows:36px;
      gap:5px;
      padding:5px 7px 6px;
      min-height:47px;
      border-bottom:1px solid var(--line);
    }

    .close-btn{
      grid-column:1;
      grid-row:1;
      width:34px;
      height:34px;
      border-radius:10px;
      font-size:22px;
    }

    .thor-topbar h1{
      display:none;
    }

    .top-actions{
      display:contents;
    }

    .network-chip{
      display:none;
    }

    .timer-box{
      grid-column:2;
      grid-row:1;
      height:34px;
      min-width:0;
      width:100%;
      padding:0 5px;
      border-radius:9px;
      gap:5px;
    }

    .timer-box b{
      font-size:12px;
      letter-spacing:.025em;
    }

    .clock-icon{
      font-size:14px;
    }

    .compact-select{
      grid-column:3;
      grid-row:1;
      height:34px;
      min-width:0;
      padding:0 3px;
      border-radius:9px;
    }

    .language-select{
      grid-column:4;
      grid-row:1;
      height:34px;
      min-width:0;
      padding:0 3px;
      border-radius:9px;
    }

    .compact-select select,
    .language-select select{
      width:100%;
      min-width:0!important;
      font-size:11px;
      padding:0;
      text-align:center;
    }

    .system-icon,
    .language-icon{
      display:none;
    }

    .submit-btn{
      grid-column:5;
      grid-row:1;
      height:34px;
      min-width:57px;
      padding:0 8px;
      border-radius:9px;
      font-size:11px;
      box-shadow:none;
    }

    .solution-mode-chip,
    .review-score-chip{
      grid-column:2/5;
      grid-row:1;
      height:34px;
      min-width:0;
      border-radius:9px;
      padding:0 7px;
      font-size:10px;
      justify-content:center;
    }

    /* More vertical room for the question itself */
    .question-scroll{
      padding:9px 10px calc(12px + env(safe-area-inset-bottom));
      overflow-x:hidden;
      max-width:100%;
    }

    .question-heading-row{
      padding:0 0 6px;
      margin:0;
      min-height:26px;
    }

    .question-heading-row h2{
      font-size:14px;
      line-height:1.15;
    }

    .marks-row{
      gap:4px;
    }

    .marks-row span{
      padding:3px 6px;
      border-radius:6px;
      font-size:9px;
    }

    .mobile-question-status{
      margin:0 0 8px;
      font-size:9px;
    }

    .mobile-question-status-row{
      margin-bottom:4px;
    }

    .mobile-question-progress{
      height:3px;
    }

    .subject-line{
      margin:0 0 7px;
      padding:3px 7px;
      font-size:9px;
      line-height:1.2;
    }

    /* Question gets deliberately larger typography */
    :global(.question-text){
      font-size:clamp(18px,4.7vw,20px);
      line-height:1.5;
      letter-spacing:0;
    }

    :global(.question-text p){
      margin:0 0 8px;
    }

    :global(.question-text table){
      max-width:100%;
      display:block;
      overflow-x:auto;
    }

    :global(.question-text img),
    .question-image{
      max-width:100%;
      max-height:55dvh;
      width:auto;
      height:auto;
      margin:8px auto 10px;
      object-fit:contain;
    }

    .thor-options{
      gap:8px;
      margin-top:12px;
    }

    .thor-option{
      min-height:52px;
      padding:10px 9px;
      gap:8px;
      border-radius:11px;
    }

    .radio-dot{
      width:18px;
      height:18px;
      margin-top:2px;
    }

    .thor-option.selected .radio-dot i{
      width:8px;
      height:8px;
    }

    .option-letter{
      min-width:21px;
      font-size:15px;
    }

    .option-content{
      font-size:15px;
      line-height:1.42;
    }

    .option-content img{
      max-height:32dvh;
      margin-top:5px;
    }

    .answer-tag{
      padding:3px 5px;
      font-size:8px;
    }

    .solution-box{
      margin-top:12px;
      padding:11px 10px;
      border-radius:11px;
    }

    /* Slim bottom bar: enough for fingers, less screen consumption */
    .thor-footer{
      min-height:52px;
      padding:4px 6px calc(4px + env(safe-area-inset-bottom));
      gap:4px;
      grid-template-columns:auto minmax(0,1fr);
      box-shadow:0 -1px 8px var(--shadow);
    }

    .thor-footer button{
      height:42px;
      min-height:42px;
      border-radius:10px;
    }

    .clear-action{
      min-width:44px;
      padding:0 6px;
      font-size:10px;
    }

    .footer-right{
      gap:4px;
      grid-template-columns:auto auto minmax(86px,1fr);
    }

    .mobile-palette-btn{
      min-width:58px;
      padding:0 5px;
      font-size:9px;
      gap:3px;
    }

    .palette-icon{
      font-size:13px;
    }

    .prev-action{
      min-width:38px;
      padding:0 7px;
      font-size:18px;
    }

    .next-action{
      min-width:0;
      padding:0 7px;
      font-size:10px;
    }

    /* Drawer remains large enough to tap, but does not cover full width. */
    .palette-pane{
      width:min(330px,88vw);
    }

    .palette-title-row{
      min-height:54px;
    }

    .palette-grid{
      padding:12px 10px 16px;
      gap:9px 5px;
    }

    .palette-grid button{
      width:43px;
      height:43px;
    }
  }

  @media(max-width:380px){
    .thor-topbar{
      grid-template-columns:32px minmax(73px,1.15fr) minmax(55px,.75fr) minmax(57px,.8fr) auto;
      gap:4px;
      padding-left:5px;
      padding-right:5px;
    }

    .close-btn{
      width:32px;
      height:32px;
    }

    .timer-box,
    .compact-select,
    .language-select,
    .submit-btn{
      height:32px;
    }

    .timer-box b{
      font-size:11px;
    }

    .compact-select select,
    .language-select select{
      font-size:10px;
    }

    .submit-btn{
      min-width:51px;
      padding:0 5px;
      font-size:10px;
    }

    :global(.question-text){
      font-size:17px;
    }

    .option-content{
      font-size:14.5px;
    }

    .mobile-palette-btn span:last-child{
      font-size:0;
    }

    .mobile-palette-btn span:last-child:after{
      content:"Q";
      font-size:10px;
    }
  }

  @media(max-width:600px) and (orientation:landscape){
    .thor-topbar{
      min-height:42px;
      grid-template-rows:32px;
      padding-top:4px;
      padding-bottom:4px;
    }

    .close-btn,
    .timer-box,
    .compact-select,
    .language-select,
    .submit-btn{
      height:32px;
    }

    .question-scroll{
      padding-top:6px;
    }

    :global(.question-text){
      font-size:16px;
    }

    :global(.question-text img),
    .question-image{
      max-height:60dvh;
    }

    .thor-footer{
      min-height:48px;
      padding-top:3px;
      padding-bottom:calc(3px + env(safe-area-inset-bottom));
    }

    .thor-footer button{
      height:38px;
      min-height:38px;
    }
  }


  /* =========================================================
     V17 DEVICE-WISE ADAPTIVE FIT
     Fluid first, then device bands.
     ========================================================= */

  /* Fluid sizing shared by all screens */
  .question-scroll{
    --content-pad:clamp(10px,3.2vw,42px);
    padding-left:var(--content-pad);
    padding-right:var(--content-pad);
  }

  :global(.question-text){
    font-size:clamp(16px,1.15vw + 13px,22px);
    line-height:1.48;
  }

  .option-content{
    font-size:clamp(15px,.75vw + 12px,19px);
  }

  .thor-option{
    border-radius:clamp(10px,1vw,14px);
  }

  .question-image{
    max-width:100%;
    width:auto;
    height:auto;
  }

  /* Tiny phones / narrow split-screen */
  @media(max-width:359px){
    .thor-topbar{
      grid-template-columns:30px minmax(68px,1.1fr) minmax(50px,.72fr) minmax(52px,.76fr) auto;
      gap:3px;
      padding:4px;
    }
    .close-btn{width:30px;height:30px;font-size:20px}
    .timer-box,.compact-select,.language-select,.submit-btn{height:30px}
    .timer-box b{font-size:10.5px}
    .select-box select{font-size:9.5px}
    .submit-btn{min-width:46px;padding:0 4px;font-size:9.5px}
    .question-scroll{--content-pad:8px;padding-top:7px}
    :global(.question-text){font-size:16px}
    .option-content{font-size:14px}
    .thor-option{padding:9px 8px}
    .mobile-palette-btn{min-width:52px}
    .next-action{font-size:9.5px}
  }

  /* Standard phones */
  @media(min-width:360px) and (max-width:599px){
    .question-scroll{--content-pad:clamp(9px,2.6vw,14px)}
    :global(.question-text){font-size:clamp(17px,4.45vw,20px)}
    .option-content{font-size:clamp(14.5px,3.9vw,16px)}
    .question-image{max-height:none}
  }

  /* Large phones / small foldables */
  @media(min-width:600px) and (max-width:767px){
    .thor-shell{
      grid-template-rows:auto minmax(0,1fr) auto;
    }
    .thor-topbar{
      min-height:56px;
      padding:7px 10px;
      gap:7px;
    }
    .thor-topbar h1{
      display:block;
      font-size:14px;
      max-width:28vw;
    }
    .top-actions{gap:6px}
    .timer-box,.select-box,.submit-btn{height:36px}
    .question-scroll{--content-pad:clamp(16px,4vw,28px);padding-top:16px}
    :global(.question-text){font-size:clamp(18px,2.7vw,21px)}
    .option-content{font-size:clamp(15px,2.15vw,17px)}
    .thor-options{max-width:none}
    .palette-pane{width:min(360px,72vw)}
  }

  /* Tablets portrait / foldable inner screens */
  @media(min-width:768px) and (max-width:1024px){
    .thor-shell{
      grid-template-rows:64px minmax(0,1fr) 64px;
    }
    .thor-topbar{
      padding:0 14px;
      gap:10px;
    }
    .thor-topbar h1{
      display:block;
      max-width:28vw;
      font-size:16px;
    }
    .top-actions{gap:7px}
    .timer-box,.select-box,.submit-btn{height:38px}
    .test-body{
      grid-template-columns:minmax(0,1fr) 280px;
    }
    .question-scroll{
      --content-pad:clamp(24px,5vw,52px);
      padding-top:24px;
      padding-bottom:90px;
    }
    :global(.question-text){font-size:clamp(18px,2.1vw,22px)}
    .option-content{font-size:clamp(16px,1.75vw,18px)}
    .palette-pane{
      position:static;
      width:auto;
      transform:none;
      box-shadow:none;
      border-radius:0;
      display:grid;
    }
    .palette-backdrop,.palette-close,.mobile-palette-btn{display:none!important}
    .palette-grid button{width:44px;height:44px}
    .thor-footer{
      grid-template-columns:auto 1fr;
      padding:0 12px;
    }
  }

  /* Small laptops */
  @media(min-width:1025px) and (max-width:1365px){
    .test-body{
      grid-template-columns:minmax(0,1fr) clamp(280px,24vw,320px);
    }
    .question-scroll{
      --content-pad:clamp(34px,5.4vw,72px);
    }
    :global(.question-text){font-size:clamp(19px,1.4vw,22px)}
    .thor-options{max-width:900px}
  }

  /* Large desktop */
  @media(min-width:1366px){
    .test-body{
      grid-template-columns:minmax(0,1fr) 330px;
    }
    .question-scroll{
      --content-pad:clamp(72px,7vw,128px);
    }
    :global(.question-text){font-size:21px}
    .thor-options{max-width:920px}
  }

  /* Short-height devices: Chromebook split-screen, landscape phones */
  @media(max-height:560px){
    .thor-shell{
      grid-template-rows:auto minmax(0,1fr) auto;
    }
    .thor-topbar{
      min-height:42px;
    }
    .question-scroll{
      padding-top:8px;
      padding-bottom:10px;
    }
    .question-heading-row{
      margin-bottom:8px;
      padding-bottom:6px;
    }
    .mobile-question-status{
      margin-bottom:7px;
    }
    .thor-options{
      margin-top:10px;
      gap:7px;
    }
    .thor-footer{
      min-height:48px;
    }
    .thor-footer button{
      min-height:38px;
      height:38px;
    }
  }

  /* Touch devices: larger tap targets regardless of physical size */
  @media(pointer:coarse){
    .thor-option{
      min-height:52px;
    }
    .palette-grid button{
      min-width:42px;
      min-height:42px;
    }
    button,select{
      touch-action:manipulation;
    }
  }

  /* Mouse/trackpad devices can stay denser */
  @media(pointer:fine) and (min-width:768px){
    .thor-option{
      min-height:54px;
    }
  }

  /* Notch / gesture safe areas */
  @supports(padding:max(0px)){
    @media(max-width:767px){
      .thor-topbar{
        padding-left:max(6px,env(safe-area-inset-left));
        padding-right:max(6px,env(safe-area-inset-right));
      }
      .question-scroll{
        padding-left:max(var(--content-pad),env(safe-area-inset-left));
        padding-right:max(var(--content-pad),env(safe-area-inset-right));
      }
      .thor-footer{
        padding-left:max(6px,env(safe-area-inset-left));
        padding-right:max(6px,env(safe-area-inset-right));
      }
    }
  }

`;
