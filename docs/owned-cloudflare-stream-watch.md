# PW MAX — authorized owned-video playback

PW MAX Study already supports two distinct player modes:

- Third-party YouTube videos: official YouTube embed; attribution and controls remain visible.
- Existing authorized DASH/HLS streams: branded Shaka player. Normal non-YouTube **recorded** lectures keep the DASH/HLS device choice and live HLS remains automatic.

A third **opt-in** route now supports **owned or properly licensed Cloudflare Stream HLS** through the same branded Shaka player without a device picker.

## Integration contract

The existing entitlement-checked, server-side `/api/get-video-url` resolver must return this response **only** after verifying that (a) the video is owned/licensed for hosting and (b) the logged-in student has access:

```json
{
  "success": true,
  "data": {
    "url": "https://customer-YOURCODE.cloudflarestream.com/YOUR_SIGNED_TOKEN/manifest/video.m3u8",
    "ownedMedia": true,
    "mediaProvider": "cloudflare-stream",
    "format": "HLS"
  }
}
```

The URL above is a **placeholder**, not an active stream or secret.

The front-end accepts only HTTPS Cloudflare Stream delivery origins (`videodelivery.net` or `*.cloudflarestream.com`) and an HLS `/manifest/video.m3u8` path. Both explicit flags are required. Third-party signed URLs from the normal resolver **must not** be marked owned. The front-end isn't proof of media rights; the backend remains the authoritative access control.

## Before activating for students

1. Have the original video files and the relevant hosting/distribution rights. Do **not** download or rehost YouTube videos as a way to conceal their source.
2. Upload those files to the Cloudflare Stream account you control. Enable signed URL requirements or an equivalently restricted delivery policy where content is access-controlled.
3. Configure the **backend**, never a browser parameter or hard-coded frontend setting, to issue short-lived signed HLS playback URLs *after* the student's entitlement/`/key` checks.
4. Return the opt-in flags only for your own Cloudflare Stream assets. Do not include account API tokens or permanent signing secrets in frontend JSON.
5. Verify CORS/player compatibility and watch tests with a genuinely authorized account. Confirm that expired links are rejected and replay gets a fresh authorized URL.

## Notes

- This change does **not** upload or migrate any media, create a Cloudflare Stream account, or modify the backend resolver.
- The video remains playable with standard PW MAX progress, quality and speed controls. YouTube stays in an ordinary YouTube iframe.
- R2-backed licensed HLS can continue using the existing authorized DASH/HLS path. To support auto-play for a custom R2 media domain, add an **explicit backend-approved origin** and separate tests; never broadly whitelist user-supplied URLs.
- Signed stream URLs should never be published in a repository, README, user-facing logs, browser history or public caches. Avoid long-lived public tokens.

Run `node --test tests/watch-owned-stream.test.mjs tests/watch-youtube-before-device.test.mjs` for routing contracts.
