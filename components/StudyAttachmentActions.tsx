"use client";

import { StudyEyeIcon, StudyDownloadIcon, downloadStudyFile } from "./StudyFileActions";

type Props = {
  url?: string;
  title: string;
  onView: () => void;
  onError: (message: string) => void;
};

export default function StudyAttachmentActions({ url, title, onView, onError }: Props) {
  const download = async () => {
    if (!url) {
      onError("Download file link is not available.");
      return;
    }
    const filename = /\.pdf(?:$|\?)/i.test(title) ? title : `${title || "PW-MAX-Notes"}.pdf`;
    if (!(await downloadStudyFile(url, filename))) onError("Download file link is not available.");
  };

  return (
    <span className="study-attachment-actions" role="group" aria-label={`Actions for ${title}`} onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        className="study-attachment-eye"
        title="View PDF"
        aria-label={`View ${title}`}
        onClick={(event) => { event.stopPropagation(); onView(); }}
      >
        <StudyEyeIcon size={17} />
      </button>
      <button
        type="button"
        className="study-attachment-save"
        title="Download PDF"
        aria-label={`Download ${title}`}
        onClick={(event) => { event.stopPropagation(); void download(); }}
      >
        <StudyDownloadIcon size={17} />
      </button>
    </span>
  );
}
