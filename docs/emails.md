# E-mails

Every e-mail the store sends goes through **Resend** from the verified domain `imaginnelab.com`
(region São Paulo). There are two senders, with one look: the brand mascot on top, a white card,
amber buttons (`src/lib/email/layout.ts`).

| E-mail | When | Sent by | From |
| --- | --- | --- | --- |
| Confirm your email | an account is created | Supabase Auth (SMTP) | `no-reply@imaginnelab.com` |
| Reset your password | "Forgot my password" in the sign-in window | Supabase Auth (SMTP) | `no-reply@imaginnelab.com` |
| Two-step verification on | an administrator sets up the authenticator | Supabase Auth (SMTP) | `no-reply@imaginnelab.com` |
| Purchase confirmed + PDF receipt | the Stripe webhook records the payment | the site (Resend API) | `pedidos@imaginnelab.com` |
| In production, packing, shipped (tracking), delivered, canceled | an administrator moves the order | the site (Resend API) | `pedidos@imaginnelab.com` |
| Refund | Stripe reports a new refund | the site (Resend API) | `pedidos@imaginnelab.com` |

Replies to order e-mails go to `imaginnelab@gmail.com`. Each e-mail is in the buyer's language:
the order e-mails follow the language of the purchase (Stripe Checkout locale); the account
e-mails follow the account's `locale` (user metadata, set at sign-up and at each sign-in).

## Free plan budget (never near the limit)

Resend's free plan allows **100 e-mails a day and 3,000 a month**, for both senders together.

- Order e-mails: at most **30 in any 24 hours and 800 in any 30 days** (`take_email_slot`,
  `supabase/migrations/20261216_email_budget.sql`; the ceilings are also capped in SQL at 40 and
  1,000). When the budget is used up nothing is sent. The purchase e-mail is retried later by
  Stripe's webhook redeliveries (up to three days); stage e-mails are simply skipped.
- Account e-mails: Supabase Auth `rate_limit_email_sent` = **2 an hour** (48 a day at most).

Worst case together: 78 a day and 2,288 a month.

## E-mails that did not go out

Every e-mail that should have been sent and was not is recorded as a security event
`email_unsent` with the e-mail (`order_paid`, `order_shipped`, `order_refund`,
`signup_confirmation`, `password_reset`...), the reason (`limit`, `error`, `rejected`,
`no_address`, `not_configured`, `order_unreadable`) and the order id. Never the buyer's address.
While there is any in the last 7 days, the admin dashboard shows a red warning on top with a link
to the Security alerts. A `limit` reason means the free plan budget was used up: time to raise the
ceilings (and the Resend plan).

## Account e-mail templates

`node scripts/email/auth-templates.mts` writes `supabase/email-templates/*.html` and
`subjects.json` (each file holds English, Portuguese and French, chosen by `.Data.locale`).
Add `--preview <folder>` to also write one plain preview page per e-mail and language. The
templates are applied to the project's auth config (`mailer_templates_*_content`,
`mailer_subjects_*`) with the Supabase Management API.

The confirmation and reset links open `/api/auth/confirm/` with the one-time `token_hash`. The
route verifies it with the auth server and redirects only to fixed pages of this site:
`/account/confirmed/` (address confirmed, or `?invalid=1`) and `/account/password/` (new
password; an account with a second factor gives its 6-digit code first). These pages sit outside
the store layout, so they work during maintenance.

## Keys

- `RESEND_API_KEY` (Vercel, Production, Sensitive): a sending-only key for `imaginnelab.com`.
- The same kind of key is the SMTP password in Supabase Auth (host `smtp.resend.com`, port 465,
  user `resend`).

Never commit a key. Rotating one means creating a new sending key in Resend, updating both
places, then deleting the old key.

## Tests

- `src/lib/email/*.test.ts`: rendering in three languages, escaping, idempotency keys, budget,
  retries.
- `src/lib/auth/reset.test.ts`, `src/app/api/auth/confirm/route.test.ts`: reset request, new
  password (with and without second factor), confirmation links.
- `tests-store/account-emails.spec.ts` and the paid-checkout test in `tests-store/checkout.spec.ts`
  (the isolated backend stands in for Resend and the auth server).
- `node tests-store/check-email-budget-migration.mjs <pglite prefix>`.
