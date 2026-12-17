import { readStudyVpsScheduleAttachments } from "../../../lib/study-vps-metadata";

export const dynamic = "force-dynamic";

// The browser cannot read static.pw.live responses without CORS. Only serve
// PDFs explicitly made available by this lecture's public schedule.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const batchId = params.get("batchId") || "";
  const subjectId = params.get("subjectId") || "";
  const scheduleId = params.get("scheduleId") || "";
  const path = params.get("file") || "";
  const fail = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403);
  if (![batchId, subjectId, scheduleId].every(id => /^[0-9a-f]{24}$/.test(id)) ||
      !/^\/[^?#]+\.pdf$/i.test(path)) return fail(400);

  const schedule = await readStudyVpsScheduleAttachments(batchId, subjectId, scheduleId, request.signal)
    .catch(error => {
      if (error?.status === 401 || error?.status === 403) return fail(403);
      if (error?.status === 404) return fail(404);
      if (error?.status === 429) return fail(429);
      return fail(error instanceof TypeError ? 502 : 503);
    });
  if (schedule instanceof Response) return schedule;
  try {
    const file = schedule.items.find((row: { kind: string; url?: string }) =>
      (row.kind === "note" || row.kind === "dpp_pdf") && row.url === "https://static.pw.live" + path);
    if (!file?.url) return fail(404);

    const pdf = await fetch(file.url, {
      credentials: "omit", redirect: "error", signal: request.signal,
      headers: { accept: "application/pdf, application/octet-stream", referer: "https://study.pwmax.live/watch" },
    });
    const type = pdf.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (pdf.status !== 200 || !pdf.body) {
      await pdf.body?.cancel();
      return fail(424);
    }
    if (type && !["application/pdf", "application/octet-stream", "binary/octet-stream"].includes(type)) {
      await pdf.body.cancel();
      return fail(415);
    }
    const title = (file.title || "Lecture").replace(/\.pdf$/i, "").replace(/[/\\\x00-\x1f"]/g, "-");
    const filename = encodeURIComponent(title + ".pdf").replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
    return new Response(pdf.body, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "attachment; filename=\"lecture.pdf\"; filename*=UTF-8''" + filename,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return fail(424);
  }
}
