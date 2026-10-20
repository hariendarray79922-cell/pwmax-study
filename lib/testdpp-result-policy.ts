/**
 * Browser side is display policy only. Backend must independently enforce
 * authentication, submit ownership and short-lived Review proof.
 */
export function isConfirmedAssessmentSubmit(payload: any): boolean {
  return payload?.success === true && payload?.submitted === true;
}

/** A pending R2 placeholder, partial preview or ordinary attempt is never Review. */
export function isProtectedPreviewReady(payload: any): boolean {
  return payload?.success === true && payload?.answerKeyReady === true &&
    payload?.previewCached === true && payload?.data?.r === 1 &&
    Array.isArray(payload?.data?.q) && payload.data.q.length > 0;
}
