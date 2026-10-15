# Temporary manual MPD Watch inspector

Open an **authorized** lecture in PW Max Study, then append `&manualMpd=1` to the Watch URL (or `?manualMpd=1` if it has no existing query). A closable local-only inspection panel appears.

## Steps

1. Download the MPD for a stream you own or are authorized to inspect; avoid sharing the signed URL, cookies, tokens or DRM credentials.
2. Click **Upload MPD file** and select a local `.mpd` or `.xml` file, or paste the MPD XML.
3. The panel displays the DASH type, number of Periods/AdaptationSets/Representations/ContentProtection nodes, BaseURL counts, segment address information and PSSH/KID counts.
4. Optionally paste **KID** and **PSSH** values into separate fields. These are **only compared** with local MPD metadata; they are **never injected into Shaka**, never used to request a decryption key, and not transmitted to PW MAX APIs.
5. To independently test whether the **Worker** MPD preflight is a failure point, add `&dashProbe=1` too, choose DASH, and inspect **Network → get-video-url → Response → data.mpdPreflight**. You need both production changes deployed. The expected value is `skipped-worker-only` when the probe is active.
6. In **Network → All**, inspect real MPD, segment, and license *HTTP status codes*. Do not share a HAR or the full signed media URL.

The inspector is visible only with the query flag, accepts at most 2 MiB of XML, rejects XML DOCTYPE and ENTITY, performs browser XML parsing validation, never calls `fetch`, `localStorage`, OTP, DRM keys or player `load`, and clears local text on close or when the page is reloaded.

**Important:** A local MPD, manual PSSH or KID do not replace the real MPD required by DASH playback, and they do not authorize licensed DRM content. A CDN HTTP 403 remains a separate issue. **Live HLS uses `index.m3u8` and is outside this DASH-only inspector.**