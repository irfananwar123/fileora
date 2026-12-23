# Plans, quotas and billing

Fileora keeps browser-side processing free and gates only the secure-server
steps. The limits live in `fileora/plans.py` so the API, the job worker and the
Studio UI all read the same numbers.

## Tiers

| | Free | Pro |
|---|---|---|
| Daily server tasks | 3 | unlimited |
| Max file size | 15 MB | 250 MB |
| Max pages per job | 25 | unlimited |
| Files per job | 2 | 50 |
| History | 24 hours | 90 days |

Usage is derived from the `jobs` table: a job counts until it is `FAILED` or
`CANCELLED`, so a failed job automatically refunds its quota. Enforcement is
always on in production and can be enabled elsewhere with
`FILEORA_PLAN_ENFORCEMENT=1`.

The signed-in plan and remaining quota are exposed by `GET /api/session`:

```json
{
  "user": {"id": "...", "name": "...", "email": "...", "role": "user", "plan": "Free"},
  "csrfToken": "...",
  "plan": {"tier": "free", "dailyTasks": 3, "usedToday": 1, "remaining": 2, "maxFileMb": 15, "maxPages": 25, "batch": 2, "enforced": true}
}
```

## Billing

No payment SDK is required. Configure these environment variables to turn on
checkout links and webhooks:

- `STRIPE_PAYMENT_LINK` / `RAZORPAY_PAYMENT_LINK` - hosted checkout URLs returned
  by `POST /api/billing/checkout`.
- `STRIPE_WEBHOOK_SECRET` - Stripe signing secret (`whsec_...`).
- `RAZORPAY_WEBHOOK_SECRET` - Razorpay webhook secret.

`POST /api/webhooks/billing` is CSRF-exempt but verifies the provider signature
(HMAC-SHA256, 5-minute window for Stripe) before changing a plan. It is the only
automated path that upgrades or downgrades an account.

Without billing configured, an administrator can grant Pro from the admin
console (Users tab) or with:

```
POST /api/admin/users/<user_id>/plan   {"plan": "Pro"}
```

## Studio frontend

The UI is a Next.js static export in `web/`, served by Flask from
`fileora/static/studio_app`.

```powershell
cd web
npm run build
Copy-Item -Recurse -Force -Path out\* -Destination ..\fileora\static\studio_app
```
