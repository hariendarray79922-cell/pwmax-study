// Shared weekly schedule classification: resource type describes the primary
// card, not the subject label or a lecture's attached notes/DPP.
export type WeeklyResourceKind = "video" | "note" | "dpp_pdf" | "dpp_test" | "file";

export function weeklyResourceKind(item: any): WeeklyResourceKind {
  const raw = item?.raw || item || {};
  const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw?.raw || raw;
  const rows = [item, raw, detail];
  const normalize = (v: unknown) => typeof v === "string" ? v.trim().toLowerCase().replace(/[ -]+/g, "_") : "";
  const types = rows.flatMap(row => [row?.contentType, row?.content_type, row?.scheduleType, row?.resourceType, row?.type]).map(normalize).filter(Boolean);
  for (const type of types) {
    if (/^(?:dpp_)?(?:video|videos|lecture|lectures|live|live_class|recorded_class|bulk_schedule|class)$/.test(type)) return "video";
    if (/^(?:dpp_)?(?:quiz|quizzes|test|tests)$/.test(type)) return "dpp_test";
    if (/^(?:dpp_pdf|dpp_pdfs|dpp_notes)$/.test(type)) return "dpp_pdf";
    if (/^(?:note|notes|notice|notices|announcement|announcements)$/.test(type)) return "note";
    if (/^(?:pdf|file|files|document|documents|assignment|homework|worksheet|study_material|material)$/.test(type)) return "file";
  }
  // A real video identity wins over words such as DPP or PDF in a title.
  const hasVideo = rows.some(row => [row?.videoId, row?.videoDetailsId, row?.videoDetails?._id, row?.videoDetails?.videoDetails?._id].some(v => typeof v === "string" && v.trim()) ||
    [row?.videoUrl, row?.video_url].some(v => typeof v === "string" && v.trim()));
  if (hasVideo) return "video";
  if (rows.some(row => row?.notesDetails && typeof row.notesDetails === "object" && Object.keys(row.notesDetails).length)) return "note";
  if (rows.some(row => row?.noticeDetails && typeof row.noticeDetails === "object" && Object.keys(row.noticeDetails).length)) return "note";
  // Keep the existing Study default for untyped weekly schedule rows. Never
  // treat words from an attachment or a lecture title as a PDF content type.
  return "video";
}
