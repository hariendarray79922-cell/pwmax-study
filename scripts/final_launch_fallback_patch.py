from pathlib import Path

p = Path("app/study/batches/[batchId]/page.tsx")
s = p.read_text()

def replace_once(old, new, label):
    global s
    n = s.count(old)
    if n != 1:
        raise SystemExit(f"{label}: expected 1 match, found {n}")
    s = s.replace(old, new, 1)

replace_once(
'''  "/api/weekly-schedules",
  "/api/batch-announcements",
]);''',
'''  "/api/weekly-schedules",
  "/api/batch-announcements",
  "/api/schedule-details",
  "/api/teacher-avatar",
]);''',
"public paths")

replace_once(
'''const CACHE_30_MIN_MS = 30 * 60 * 1000;
const CACHE_24_HOURS_MS = 24 * 60 * 60 * 1000;''',
'''const CACHE_30_MIN_MS = 30 * 60 * 1000;
const CACHE_2_HOURS_MS = 2 * 60 * 60 * 1000;
const CACHE_24_HOURS_MS = 24 * 60 * 60 * 1000;''',
"2h constant")

replace_once(
'''  if (
    lower.includes("/api/study/fast-schedule") ||
    lower.includes("/api/weekly-schedules") ||
    lower.includes("/api/schedule-details")
  ) {
    // No custom browser schedule cache. Cloudflare/Gcore + ETag handle it.
    return 0;
  }''',
'''  if (lower.includes("/api/schedule-details")) {
    // Attachment fallback is stable enough to avoid repeat Worker calls.
    return CACHE_2_HOURS_MS;
  }

  if (
    lower.includes("/api/study/fast-schedule") ||
    lower.includes("/api/weekly-schedules")
  ) {
    // No custom browser schedule cache. Cloudflare/Gcore + ETag handle it.
    return 0;
  }''',
"attachment ttl")

helper = r'''
function classTeacherId(item: ClassItem) {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};
  const teacher =
    raw?.teacher ||
    raw?.faculty ||
    raw?.teacherDetails ||
    raw?.faculties?.[0] ||
    detail?.teacher ||
    detail?.faculty ||
    detail?.teacherDetails ||
    detail?.faculties?.[0] ||
    {};

  return firstText(
    raw?.teacherId,
    raw?.teacher_id,
    raw?.facultyId,
    raw?.faculty_id,
    raw?.teacherIds?.[0],
    raw?.facultyIds?.[0],
    detail?.teacherId,
    detail?.teacher_id,
    detail?.facultyId,
    detail?.faculty_id,
    detail?.teacherIds?.[0],
    detail?.facultyIds?.[0],
    teacher?._id,
    teacher?.id,
    teacher?.teacherId,
    teacher?.facultyId
  );
}

function classTeacherImageSrc(item: ClassItem, batchId: string) {
  const direct = firstText(item.teacherImageUrl);
  if (direct) return direct;

  const teacherId = classTeacherId(item);
  const teacherName = firstText(item.teacherName, "PW Faculty");

  // Combined weekly-schedules stays first choice. Only when it has no image do
  // we fall back to the separately cached public avatar endpoint (1 day CDN TTL).
  if (!teacherId && !teacherName) return "";

  const params = new URLSearchParams();
  if (teacherId) params.set("id", teacherId);
  if (teacherName) params.set("name", teacherName);
  if (batchId) params.set("batchId", batchId);
  return `${PUBLIC_API_BASE}/api/teacher-avatar?${params.toString()}`;
}

'''
anchor = "\n\ntype ScheduleVisualKind =\n"
n = s.count(anchor)
if n != 1:
    raise SystemExit(f"teacher helper anchor: expected 1, found {n}")
s = s.replace(anchor, "\n\n" + helper + "type ScheduleVisualKind =\n", 1)

old_panel = '''    const items = classKnownAttachments(item);

    setAttachmentPanel({
      key,
      lectureTitle: item.title,
      batchId,
      scheduleId: scheduleRowId,
      subjectId: firstText(item.subjectId),
      loading: false,
      items,
      error: items.length ? "" : "No attachment is available for this class yet.",
    });'''
new_panel = '''    const combinedItems = classKnownAttachments(item);

    // One-request path: if weekly-schedules already contains attachments, use it
    // directly and do not call the fallback endpoint.
    if (combinedItems.length) {
      setAttachmentPanel({
        key,
        lectureTitle: item.title,
        batchId,
        scheduleId: scheduleRowId,
        subjectId: firstText(item.subjectId),
        loading: false,
        items: combinedItems,
        error: "",
      });
      return;
    }

    // Only missing combined metadata falls back to schedule-details. This
    // endpoint is cached for 2 hours, so repeat opens do not keep hitting Worker.
    setAttachmentPanel({
      key,
      lectureTitle: item.title,
      batchId,
      scheduleId: scheduleRowId,
      subjectId: firstText(item.subjectId),
      loading: true,
      items: [],
      error: "",
    });

    const controller = new AbortController();
    try {
      const query = new URLSearchParams({
        batchId,
        scheduleId: scheduleRowId,
        batchScheduleId: scheduleRowId,
        id: scheduleRowId,
      });
      if (item.subjectId) query.set("subjectId", firstText(item.subjectId));

      const payload = await fetchJson(
        `/api/schedule-details?${query.toString()}`,
        controller.signal
      );
      const fallbackItems = normalizeScheduleDetailAttachments(payload);

      setAttachmentPanel((current) =>
        current?.key === key
          ? {
              ...current,
              loading: false,
              items: fallbackItems,
              error: fallbackItems.length
                ? ""
                : "No attachment is available for this class yet.",
            }
          : current
      );
    } catch (error: any) {
      setAttachmentPanel((current) =>
        current?.key === key
          ? {
              ...current,
              loading: false,
              error: firstText(
                error?.message,
                "No attachment is available for this class yet."
              ),
            }
          : current
      );
    }'''
replace_once(old_panel, new_panel, "attachment fallback")

replace_once(
'''                          {item.teacherImageUrl ? (
                            <img
                              src={item.teacherImageUrl}''',
'''                          {classTeacherImageSrc(item, apiBatchId) ? (
                            <img
                              src={classTeacherImageSrc(item, apiBatchId)}''',
"teacher image render")

p.write_text(s)
