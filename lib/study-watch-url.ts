// Shared URL contract for batch lecture and DPP video navigation.
// URL fields are metadata only; playback authorization remains server-side.
type StudyWatchInput = {
  batchId: string;
  subjectId: string;
  childId: string;
  videoId?: string;
  startTime?: string;
  isLocked?: boolean;
};

export function buildStudyWatchQuery(input: StudyWatchInput): URLSearchParams {
  return new URLSearchParams({
    batchId: input.batchId,
    subjectId: input.subjectId,
    childId: input.childId,
    videoId: input.videoId || "",
    startTime: input.startTime || "",
    type: "penpencilvdo",
    vType: "BATCHES",
    isLocked: String(input.isLocked ?? false),
  });
}

// A schedule row ID is never used as a stand-in for the video details ID.
export function lectureVideoDetailsId(...records: any[]): string {
  const candidates = records.flatMap(record => [
    record?.videoDetails?.videoDetails?._id,
    record?.videoDetails?.videoDetails?.id,
    record?.videoDetails?._id,
    record?.videoDetails?.id,
    record?.videoDetailsId,
    record?.videoId,
  ]);
  return candidates.find(value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value.trim()))?.trim() || "";
}

export function lectureLockFlag(...records: any[]): boolean {
  return records.some(record => record?.isLocked === true || record?.isLocked === "true");
}
