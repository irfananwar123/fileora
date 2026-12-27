# Plans, entitlements, ads and billing

Fileora keeps browser-side processing free and gates only secure-server and
premium features. Limits live in `fileora/plans.py`; who is actually Pro is
decided in `fileora/entitlements.py` (the Python twin of
`web/lib/auth/entitlements.ts`).

## Effective plan (server-verified)

```
anonymous                                                              -> FREE
role = admin                                                           -> PRO (always ad-free)
ENABLE_PAYMENTS=true and plan = Pro/Team/Enterprise/Business/Premium
  and pro_expires_at is a valid future timestamp                       -> PRO
everything else                                                        -> FREE
```

Admin rights come **only** from `users.role = 'admin'`. `ADMIN_EMAILS` is a
legacy deployment setting and never promotes a user or grants Pro. Admins are
ad-free and bypass every quota. While `ENABLE_PAYMENTS` is false there is **no
way for a normal user to unlock Pro** - even a stored Pro plan and a future
`pro_expires_at` are ignored. That is the "admin-only Pro lock" state.

## Tiers

| | Free | Pro |
|---|---|---|
| Daily server tasks | 3 | unlimited |
| Max file size | 15 MB | 250 MB |
| Max pages per job | 25 | unlimited |
| Files per job | 2 | 50 |
| History | 24 hours | 90 days |
| Ads | shown | never rendered |

Usage is derived from the `jobs` table: a job counts until it is `FAILED` or
`CANCELLED`, so failures refund quota automatically. Enforcement is always on in
production and can be enabled elsewhere with `FILEORA_PLAN_ENFORCEMENT=1`.

`GET /api/session` returns the user, CSRF token, plan limits and
`entitlements` (`plan`, `adFree`, `admin`, `paymentsEnabled`). `paymentsEnabled`
is true only when `ENABLE_PAYMENTS` is on and Cashfree checkout is actually
configured (credentials present and, for live payments, a public HTTPS
`FILEORA_PUBLIC_URL`). Mobile login/refresh/me payloads expose the same
authoritative effective plan and checkout readiness.

## Ads

`GET /api/ads` returns `showAds: false` for Pro/admin sessions, and no ad
component or third-party script is rendered for them in the Studio
(`components/ads/AdSlot.tsx`). Free users get a house/sponsor card or an AdSense
unit when configured.

Admin-editable settings (Settings tab in `/admin`):

- `ad_adsense_client`, `ad_adsense_slot_home`, `ad_adsense_slot_tool`
- `ad_sponsor_text`, `ad_sponsor_link`, `ad_sponsor_image`

The AdSense script is only injected when a publisher ID and slot exist and the
viewer is not ad-free.

## Payments (Cashfree Payment Gateway)

Checkout defaults to Cashfree's **live** environment in production-like
deployments (`FILEORA_ENV` = `production`/`staging`/`prod`, or `RENDER=true`).
`ENABLE_PAYMENTS=1` plus valid server-side Cashfree credentials and, in
production, a public HTTPS `FILEORA_PUBLIC_URL` enable checkout. If any of
those is missing, or `CASHFREE_ENV=sandbox`/an unknown value is set in
production, `/api/session` reports `paymentsEnabled: false`, checkout returns a
clear 503 configuration error and no order is created. Sandbox is available
only outside production for local development and tests.

### Environment variables

- `ENABLE_PAYMENTS` - checkout switch. It is `true` in `render.yaml`; set it to
  `false` to pause sales. Paid entitlements are also locked while it is false.
- `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY` - backend-only credentials from the
  existing Production API key pair. Never commit them; do not generate another
  key pair. Fileora only reads these values from the server environment.
- `CASHFREE_ENV` - `production` (also accepts `prod`/`live`) for
  `https://api.cashfree.com/pg`, or `sandbox`/`test` for
  `https://sandbox.cashfree.com/pg` in local development. Defaults to
  `production` in production-like environments and `sandbox` elsewhere.
  Sandbox and unknown values are rejected in production. Production keys are
  `PROD_...`.
- `CASHFREE_API_VERSION` - defaults to `2026-01-01`.
- `FILEORA_PUBLIC_URL` - public HTTPS site origin (for example
  `https://fileora.example`). It is required for live checkout and is used to
  build the Cashfree `return_url`. The request `Host` header is never trusted
  for a live return URL.
- `CASHFREE_WEBHOOK_SECRET` - optional explicit override. Cashfree signs
  webhooks with the PG secret key itself, so when this is unset Fileora uses
  `CASHFREE_SECRET_KEY`.
- `CASHFREE_WEBHOOK_MAX_AGE_SECONDS` - timestamp age ceiling; default `3600`
  to tolerate Cashfree's standard retry windows. Replay is separately blocked
  by the `billing_events` receipt table.
- `CASHFREE_DEFAULT_CUSTOMER_PHONE` - fallback 10-digit Indian phone sent to
  Cashfree because Fileora accounts do not store a phone number. Override with
  a real merchant support/test number if Cashfree requires one; it must be a
  valid 10-digit value.
- `PRO_PRICE_INR` - Pro price in whole rupees, default `999` (₹999 / 30 days).

### Order and entitlement flow

1. `POST /api/billing/checkout` requires a signed-in user, CSRF protection
   (web) and `ENABLE_PAYMENTS=true`. It creates a unique `fileora_<uuid>` order
   (40 chars, within Cashfree's 45-character limit), validates credentials and
   the public URL, and inserts a local `billing_orders` row **before** calling
   Cashfree. The row stores owner, plan, amount in paise, currency, duration and
   status; provider secrets are never stored or returned.
2. Cashfree order creation uses the latest documented API version with the
   required `customer_details.customer_id`, `customer_phone`, name/email and a
   whitelisted `return_url` of
   `FILEORA_PUBLIC_URL/pricing?order_id=<order_id>`. A provider failure marks
   the local order `FAILED`; no Pro access is granted.
3. `GET /api/billing/orders/<order_id>` (owner-only) is the browser return
   confirmation endpoint. It never trusts the redirect: for a pending order it
   calls Cashfree's Get Order API, verifies `order_id`, amount and currency
   against the local row, and activates Pro only when Cashfree reports
   `order_status = PAID`. `ACTIVE`/unknown stays pending; `EXPIRED`/`TERMINATED`
   becomes `FAILED`.
4. `POST /api/webhooks/billing` is CSRF-exempt but provider-authenticated. For
   Cashfree it verifies `x-webhook-signature` = base64 HMAC-SHA256 of
   `x-webhook-timestamp` + exact raw body using the PG secret key, validates
   the timestamp, and processes only:
   - `PAYMENT_SUCCESS_WEBHOOK`: requires `payment_status = SUCCESS`, matching
     order/payment amount and INR currency, then calls Get Order API and
     requires `order_status = PAID`. It marks the local order `PAID` and extends
     Pro by 30 days atomically with the replay receipt.
   - `REFUND_STATUS_WEBHOOK`: only `refund_status = SUCCESS`, matching INR
     currency and a full-order refund revokes Pro when no other paid Fileora
     order remains. Partial refunds are ignored and do not revoke access.
   - Other events and unknown order IDs return `200 {"received": true,
     "updated": false}` without touching Fileora users or plans. This keeps
     unrelated products sharing the same Cashfree merchant account isolated.
   - Verified event payload digests are stored in `billing_events`; a replay is
     ignored (`duplicate: true`) and cannot extend the subscription again.
5. `billing_orders` is Fileora-owned and separate from any other product's
   database. Plans are never granted from email matching or unverified payload
   fields for Cashfree.

Legacy Stripe/Razorpay hosted links and their existing email-based webhook
handling remain available when configured, but are separate from the Cashfree
order flow.

### Cashfree production go-live checklist (must be confirmed before enabling)

- Complete Cashfree KYC and website activation for the merchant account.
- Whitelist the Fileora production domain with Cashfree. Requirements include
  HTTPS (no custom ports), policy pages for **Contact Us**, **Terms and
  Conditions**, and **Refunds and Cancellations**, a clear list of products or
  services, and pricing shown in **INR**. The new domain's line of business must
  match the account's existing line of business; otherwise Cashfree may require
  a separate account/email.
- Set `FILEORA_PUBLIC_URL` to the exact whitelisted HTTPS origin, set
  `CASHFREE_APP_ID`/`CASHFREE_SECRET_KEY` to the existing Production key pair,
  set `CASHFREE_ENV=production`, and set `ENABLE_PAYMENTS=true` after approval
  is confirmed. Verify `/api/session` reports `paymentsEnabled: true` before
  announcing live checkout; if it reports false, read the checkout 503 error or
  server logs for the missing setting.
- Configure the production webhook URL (`https://<domain>/api/webhooks/billing`)
  only after resolving how the webhook is shared with the Grocery Store
  integration. Cashfree's webhook configuration is per merchant/MID and URL
  updates are rate-limited (5 updates per rolling 24 hours); changing a single
  merchant-level URL could redirect or disrupt Grocery Store events. Confirm
  with Cashfree whether multiple endpoints/subscriptions can coexist or use an
  approved routing arrangement, without modifying Grocery Store's configuration.
- Confirm payment methods (UPI/cards/netbanking) and API alerts are enabled in
  the Cashfree dashboard. Automated tests use mocked Cashfree responses; after
  go-live, run one real low-value live purchase yourself (for example the
  cheapest plan), confirm the webhook or order-status check activates the plan,
  then refund it from the Cashfree dashboard to verify the refund path. Never
  initiate a real payment as part of automated testing.

## Studio frontend

The UI is a Next.js static export in `web/`, served by Flask from
`fileora/static/studio_app`. Pricing shows INR amounts and, after a Cashfree
redirect, calls the owner-only order status endpoint; it only claims success
after the backend confirms `PAID` and refreshes the session entitlements.

```powershell
cd web
npm run typecheck
npm run build
Copy-Item -Recurse -Force -Path out\* -Destination ..\fileora\static\studio_app
```
