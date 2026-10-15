# Temporary manual MPD Watch inspector

Open an **authorized** lecture in PW Max Study, then append `&manualMpd=1` to the Watch URL (or `?manualMpd=1` if it has no existing query). A closable manual diagnostic panel appears. The MPD file remains local.

## Steps

1. Download the MPD for a stream you own or are authorized to inspect; avoid sharing the signed URL, cookies, tokens or DRM credentials.
2. Click **Upload MPD file** and select a local `.mpd` or `.xml` file, or paste the MPD XML.
3. The panel displays the DASH type, number of Periods/AdaptationSets/Representations/ContentProtection nodes, BaseURL counts, segment address information and PSSH/KID counts.
4. Paste **KID** and **PSSH** values into the separate fields. They are compared locally with MPD metadata. Press **Send KID/PSSH to resolver (diagnostic only)** to send just those two fields in private HTTPS request headers to the authorized backend. The values are validated, redacted, and **not** forwarded to the media provider, OTP or DRM.
5. The manual diagnostic button sends `dashProbe=1&manualMetadata=1` in the private API request, leaving the Watch URL unchanged. For a **successful authorized review with valid KID/PSSH formats**, Watch closes the inspector and shows **Select Playback Device** (Android/Windows DASH or iPhone/Mac HLS). The selected device then triggers a **fresh authorized video URL request**. DASH uses the previously implemented Worker-preflight diagnostic flag; Live HLS uses the normal Live HLS route. User-entered KID/PSSH values are **never passed into the player or used for decryption**. If the review fails, the chooser does not appear.
6. In **Network → All**, inspect real MPD, segment, and license *HTTP status codes*. Do not share a HAR or the full signed media URL.

The inspector is visible only with the query flag, accepts at most 2 MiB of XML, rejects XML DOCTYPE and ENTITY, performs browser XML parsing validation, calls the authorized get-video-url API only after the manual diagnostic button is pressed, never calls `localStorage`, OTP, DRM keys or player `load`, and clears local text on close or when the page is reloaded.

**Important:** A local MPD, manual PSSH or KID do not replace the real MPD required by DASH playback, and they do not authorize licensed DRM content. A CDN HTTP 403 remains a separate issue. **Live HLS uses `index.m3u8` and is outside this DASH-only inspector.**