# Temporary manual MPD Watch inspector

Open an **authorized** lecture in PW Max Study, then append `&manualMpd=1` to the Watch URL (or `?manualMpd=1` if it has no existing query). The manual panel is **full-screen (step 1 of 2)** and suppresses the normal device picker, media prefetch and player loading until a valid manual Send succeeds. The MPD file remains local.

## Steps

1. **First:** paste your KID (UUID/32 hexadecimal digits) and PSSH (base64) into the two top-of-panel fields.
2. Click **Send KID/PSSH to resolver (diagnostic only)** directly below the fields. The raw values are sent only in private HTTPS request headers for a redacted validation result.
3. **Only after a successful authorized resolver diagnostic**, the panel closes and **Select Playback Device** appears. Choose Android/Windows (DASH) or iPhone/Mac (HLS); that starts a fresh authorized media request.
4. **Optional:** expand the full MPD file upload/paste section below Send. Valid MPDs automatically fill previously blank KID/PSSH inputs; the **Use KID + PSSH from uploaded MPD** button can overwrite those fields explicitly. The uploaded MPD stays local; do not share signed URLs, cookies, tokens or DRM credentials.
5. The manual diagnostic button sends `dashProbe=1&manualMetadata=1` in the private API request, leaving the Watch URL unchanged. For a **successful authorized review with valid KID/PSSH formats**, Watch closes the inspector and shows **Select Playback Device** (Android/Windows DASH or iPhone/Mac HLS). The selected device then triggers a **fresh authorized video URL request**. DASH uses the previously implemented Worker-preflight diagnostic flag; Live HLS uses the normal Live HLS route. User-entered KID/PSSH values are **never passed into the player or used for decryption**. If the review fails, the chooser does not appear.
6. In **Network → All**, inspect real MPD, segment, and license *HTTP status codes*. Do not share a HAR or the full signed media URL.

The inspector is visible only with the query flag, accepts at most 2 MiB of XML, rejects XML DOCTYPE and ENTITY, performs browser XML parsing validation, calls the authorized get-video-url API only after the manual diagnostic button is pressed, never calls `localStorage`, OTP, DRM keys or player `load`, and clears local text on close or when the page is reloaded.

**Important:** A local MPD, manual PSSH or KID do not replace the real MPD required by DASH playback, and they do not authorize licensed DRM content. A CDN HTTP 403 remains a separate issue. **Live HLS uses `index.m3u8` and is outside this DASH-only inspector.**

## Why the selector previously appeared before Send

The ordinary recorded-class device modal did not exclude `manualMpd=1` and its fullscreen z-index obscured the manual inspection panel. Both the normal modal and prefetch/boot are now gated in manual mode. The **Send** button is immediately below KID/PSSH. The overlay has a higher z-index than the existing device modal; the panel unmounts after a valid resolver response. **Exit** removes the manual mode flag and reloads normal Watch behavior.

**Deployment required:** If the public website still opens directly on the device selector, a previous Watch build is probably still serving traffic. These UI changes require the **pwmax-study** production deployment to succeed; a merged PR alone does not deploy it.


### Recognizing the correct version

The new overlay heading is **Manual MPD — Step 1 of 2** and is centered on a dark fullscreen backdrop, with **1. KID**, **2. PSSH**, and **Send KID/PSSH to resolver** in order. If the old right-hand **Manual MPD Inspector · Temporary** panel or a premature device popup still appears, the new Cloudflare Study build has **not reached that browser**; check deployment before changing more UI code.
