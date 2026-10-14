/** Approved publisher placements mirrored from pwmax/studyelite/worker.mjs.
 * Only render inside a sandboxed iframe after an adult opts in. The
 * Study access/ads switch does not control Batches, Contact or Donate ads.
 * No popunder, forced click, or background refresh.
 * If an ad blocker/provider does not fill an impression, no paid impression
 * or revenue is claimed.
 */
export type ApprovedFormat = "banner" | "mobile" | "native" | "social";

const banner = '<script>atOptions={key:"c29342bd2847c3cb172a07f38d3dbdf8",format:"iframe",height:250,width:300,params:{}};</script><script src="https://www.highrevenueformat.com/c29342bd2847c3cb172a07f38d3dbdf8/invoke.js"></script>';
const mobile = '<script>atOptions={key:"5e2c2c9e460fce17ed8914acfb5f31ee",format:"iframe",height:50,width:320,params:{}};</script><script src="https://www.highrevenueformat.com/5e2c2c9e460fce17ed8914acfb5f31ee/invoke.js"></script>';
const native = '<script async data-cfasync="false" src="https://pl31404643.profitableratecpmnetwork.com/481fd4124c430b4324ee4d2d83175202/invoke.js"></script><div id="container-481fd4124c430b4324ee4d2d83175202"></div>';
const social = '<script src="https://pl31404644.profitableratecpmnetwork.com/18/4c/d0/184cd05ac2fc78fadb6da614916bdbb9.js"></script>';

const publisherCode: Record<ApprovedFormat, string> = { banner, mobile, native, social };

/** Copy the existing publisher code into an opaque-origin ad frame.
 * This avoids the broken/denied external VPS frame document while still
 * isolating third-party scripts from PW MAX profile, cookies, and pages.
 */
export function approvedSponsorFrame(format: ApprovedFormat): string {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="referrer" content="strict-origin-when-cross-origin">' +
    '<style>html,body{margin:0;padding:0;min-height:100%;overflow:hidden;background:transparent}img,iframe{max-width:100%}</style>' +
    '</head><body>' + publisherCode[format] + '</body></html>';
}
