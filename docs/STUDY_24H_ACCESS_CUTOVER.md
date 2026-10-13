# Study 24-hour access gate (deployment runbook)

## What changes
- All navigable Study pages require the existing PW MAX `pwmax_access` 24-hour JWT, or backend-confirmed Ads OFF status.
- Without access, redirect to `https://study.pwmax.live/key?next=<original-path>`.
- The new Study-domain key page launches the **existing** `studyelite.shop` server-timed, five-step flow in a new tab.
- The existing PW MAX backend handles final redemption, sets a 24-hour HttpOnly cookie on `.pwmax.live`, and returns to the original Study URL.
- No forced advertising clicks, Google search clicks or third-party redirects are part of validation.

## Security and cost
- The middleware first verifies HS256 signatures using **the matching private** `PWMAX_JWT_SECRET` configured on `pwmax-study` as a Cloudflare Worker secret. It also verifies the SHA-256 binding to the `auth_token` JWT and the `purpose`, `iat` and `exp` claims.
- **Never put the secret into Git, frontend JS, Google Drive, R2 or a URL.**
- If the secret is unavailable, the middleware **fails closed** to `POST https://pwmax.live/api/access/verify`, so there **will be a PW MAX Worker invocation per protected page navigation**. It does **not** promise zero Worker requests. The access start/redeem/auth backend remains on PW MAX Worker+D1 even with local page verification.
- Google's Drive API is neither a fast nor secure primary store for user grants. Treat Drive only as an optional encrypted admin backup. Existing signed HttpOnly access grants are the primary verification state.
- Do **not** cache any personalized or key verification endpoints on the shared CDN.

## Operator gates before production merge
1. CI Next.js build and Study Access regression tests must pass.
2. Check `/key` returns 200 and does not redirect itself. The Study fallback must return 307 to `/key?next=...` for unauthorized requests; errors go to `/access-unavailable`, not a silent bypass.
3. Verify that `/api/access/start` through the Study proxy accepts only an actual `Origin: https://study.pwmax.live` browser request, then forwards trusted backend origin. Confirm cookies survive the proxy.
4. Complete a real test session with an isolated test user and confirm return URL, signed cookie, 24h expiry, and re-entry to multiple Study pages.
5. If zero extra *page verification* Worker calls is required, configure exactly the existing backend HMAC signing secret on the Study Worker under `PWMAX_JWT_SECRET`, then confirm a valid session navigates without a `pwmax.live/api/access/verify` fetch.
6. Confirm redirects do not intercept `/_next/*`, static assets, `/key` or `/api/*`. Backend still must enforce permissions for private API data.
7. Verify a rollback to previous Study Worker release before enabling for all students.

## Rollback
Re-deploy the previous `pwmax-study` commit if the server-side gate or same-origin Study access route fails. No D1 migrations or student data changes are required by this feature.
