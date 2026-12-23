# Plans, entitlements, ads and billing

Fileora keeps browser-side processing free and gates only secure-server and
premium features. Limits live in `fileora/plans.py`; who is actually Pro is
decided in `fileora/entitlements.py` (the Python twin of
`web/lib/auth/entitlements.ts`).

## Effective plan (server-verified)

```
anonymous            -> FREE
role = admin         -> PRO     (always, and always ad-free)
email in ADMIN_EMAILS-> PRO     (role is promoted to admin automatically)
ENABLE_PAYMENTS=true and plan = Pro/Team and pro_expires_at in the future -> PRO
everything else      -> FREE
```

`ADMIN_EMAILS` is a comma-separated env var. Admins are ad-free and bypass every
quota. While `ENABLE_PAYMENTS` is false there is **no way for a normal user to
unlock Pro** - even a stored Pro plan is ignored. That is the "admin-only Pro
lock" state.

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
`entitlements` (`plan`, `adFree`, `admin`, `paymentsEnabled`).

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

## Payments

`ENABLE_PAYMENTS=1` plus Cashfree credentials turn on checkout:

- `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox`/`production`)
- `CASHFREE_WEBHOOK_SECRET`, `PRO_PRICE_INR` (default 999)

`POST /api/billing/checkout` creates a Cashfree order and returns a
`paymentSessionId` for the Cashfree JS SDK. Legacy Stripe/Razorpay hosted links
still work if `STRIPE_PAYMENT_LINK` / `RAZORPAY_PAYMENT_LINK` are set.

`POST /api/webhooks/billing` is CSRF-exempt but verifies provider signatures
(Cashfree `x-webhook-signature` = base64 HMAC-SHA256 of timestamp + body; Stripe
HMAC with a 5-minute window; Razorpay HMAC). It is the only automated path that
changes a plan, and it sets `pro_expires_at` to 30 days out.

Without payments, an administrator can still change a plan from the admin
console (Users tab) - the stored plan only takes effect once payments are on.

## Studio frontend

The UI is a Next.js static export in `web/`, served by Flask from
`fileora/static/studio_app`.

```powershell
cd web
npm run build
Copy-Item -Recurse -Force -Path out\* -Destination ..\fileora\static\studio_app
```
