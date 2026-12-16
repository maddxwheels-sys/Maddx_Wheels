# Security TODO — database & dashboard work

> These items must be applied via the database/dashboard (Supabase migrations and
> settings), not by editing app code. Do not hand-edit `supabase/migrations/` or
> `drizzle/` casually, and do not rewrite published git history. This file is a
> ready-to-paste request list only.

## Status

Code-side fixes and the database migrations (`drizzle/migrations/0008_security_hardening.sql` +
`0009_audit_concurrency_privacy.sql`, mirrored in `supabase/setup.sql`) are **written in this repo
but NOT yet applied to the live database**. Apply 0008 then 0009 in the Supabase SQL editor together
with deploying the app code (service-role `pending_checkouts` + webhook), following
**`RELEASE_RUNBOOK.md`** step by step (preflight queries, `VALIDATE` the `NOT VALID` constraints,
secret rotation, live admin-row check, full page-by-page smoke test, 500+ pagination test on a
throwaway project via `supabase/test-seed-500.sql`). Before applying, run the preflight
queries in the migration header notes (duplicate razorpay ids, orphan orders, dirty
profiles) — CHECK/FK constraints were added `NOT VALID`, so validate them after cleanup.

Update (audit fix pass): pagination/search/counts, storage cleanup, audit log + optimistic
concurrency (0009), profile-email/order-money locks, has_role hardening, masked customer PII,
and UX/a11y fixes are implemented in code + 0009. Items d (schema source-of-truth), h (secret
rotation), and the live-application halves of a/b/e/g remain open until the runbook is executed
against the live project — the checklist boxes below stay unchecked until then.

## Copy-paste prompt

```text
Please apply the following security hardening in the Supabase dashboard
(tables + migrations + generated types), then regenerate setup/types and confirm
each item. Do not ask me to hand-edit supabase/migrations/ or drizzle/.

1. REVOKE EXECUTE on place_paid_order + place_order FROM authenticated (service_role only).
   NOTE: when you do this, the app must switch its verify server function to a
   service-role Supabase client to call place_paid_order (currently it calls the RPC
   with the user's JWT client via src/lib/razorpay.functions.ts) — coordinate both
   sides together so checkout does not break.
2. Add UNIQUE constraints on orders.razorpay_payment_id and orders.razorpay_order_id;
   consider a pending_checkout table (user_id, razorpay_order_id unique, items jsonb,
   amount_paise, created_at, consumed_at) for payment binding.
3. In place_paid_order / place_order: STOP deleting the car row at zero qty — set
   quantity = 0 and stock = 'Sold out' instead.
4. Regenerate supabase/setup.sql + generated types.ts from the live schema including
   razorpay columns; reconcile the drizzle journal 0005-0007 so there is a single
   source of truth.
5. Verify the live DB has applied 0005-0007; list all user_roles admin rows (expect
   only maddxwheels@gmail.com); fix assign_first_admin to require email_confirmed_at;
   confirm email confirmation is ON.
6. Storage: enforce the media bucket public = false (UPDATE, not DO NOTHING), decide
   the public-read policy, and set bucket file_size_limit + allowed_mime_types.
   Future: store storage_path + short-lived signed URLs.
7. Integrity: FK orders.user_id -> auth.users; CHECK cars.price >= 0; REVOKE INSERT
   on orders / order_items FROM authenticated; profile column locks (email /
   created_at) + CHECK constraints mirroring profileSchema (phone digits,
   6-digit PIN).
8. Rotate the Razorpay secret (it was committed in .env git history) if not already
   done; move secrets to the platform secrets store (Cloudflare / Supabase).
9. Once 1–2 are done, update the AGENTS.md checkout line (place_order ->
   place_paid_order model).

Please report back: what changed, migration names, and the current admin rows.
```

## Checklist

- [ ] **a. RPC execute lockdown** — `REVOKE EXECUTE` on `place_paid_order` + `place_order`
      `FROM authenticated` (service_role only). Clients must not be able to set payment
      state or totals directly.
- [ ] **b. Payment idempotency + binding** — `UNIQUE` constraints on
      `orders.razorpay_payment_id` (and `razorpay_order_id`). Consider implementing a
      `pending_checkout` table: `user_id`, `razorpay_order_id` (unique), `items` (jsonb),
      `amount_paise`, `created_at`, `consumed_at` — created before payment, consumed
      exactly once by `place_paid_order` — so the Razorpay order amount/items/user are
      bound server-side and cannot be replayed or swapped.
- [ ] **c. Stop deleting sold-out cars** — In `place_paid_order` / `place_order`, STOP
      deleting the car row at zero quantity. Set `quantity = 0` and `stock = 'Sold out'`
      instead, so car history / FKs / order details survive sell-out.
- [ ] **d. Single source of truth for schema** — Regenerate `supabase/setup.sql` +
      generated `types.ts` from the live schema, including the razorpay columns.
      Reconcile the drizzle journal `0005`-`0007` so `supabase/`, `drizzle/`, and the
      live DB all agree. Never delete/remove an already-applied migration — if
      anything is wrong in applied history, add a new corrective migration instead.
- [ ] **e. Admin bootstrap + email confirmation** — Verify the live DB has applied
      `0005`-`0007`. List all `user_roles` rows with role `admin` (expect only
      `maddxwheels@gmail.com`; remove any others). Fix `assign_first_admin` to require
      `email_confirmed_at IS NOT NULL`. Confirm email confirmation is ON in Auth settings,
      so the first-signup admin trigger cannot be claimed with an unconfirmed address.
- [ ] **f. Storage bucket hardening** — Enforce the `media` bucket `public = false`
      (an `UPDATE`, not `DO NOTHING` on conflict, so an existing public bucket is fixed).
      Decide and document the public-read policy for `media`. Set the bucket
      `file_size_limit` and `allowed_mime_types`. Future work: store `storage_path`
      on rows and mint short-lived signed URLs instead of the current 10-year signed
      URLs stored in `image_url` / `hero_video_url` (changing that now would break
      already-stored URLs, so it is deliberately out of scope for the client-side fix).
- [ ] **g. Integrity constraints** — FK `orders.user_id -> auth.users(id)`;
      `CHECK cars.price >= 0`; `REVOKE INSERT` on `orders` / `order_items` from
      `authenticated` (writes only via the service-role RPC); profile column locks so
      `email` / `created_at` cannot be changed by the client, plus `CHECK` constraints
      mirroring `profileSchema` (phone digits only, 6-digit PIN).
- [ ] **h. Secret rotation** — Rotate the Razorpay key secret if not already done: it
      was committed in `.env` git history, so treat the old secret as compromised even
      after `.env` is untracked. Move all secrets (Razorpay secret, service-role key,
      `DATABASE_URL`) into the platform secrets store; never commit real values.
- [ ] **i. AGENTS.md sync** — Once a + b are done, update the `AGENTS.md` shop/checkout
      line from the `place_order` description to the `place_paid_order` model
      (pending checkout binding, service_role-only RPC, sold-out handling).

## Notes (client-side changes already made)

- `src/lib/shop.ts` `uploadMedia` now allowlists folders (`cars` / `categories` /
  `video`), extensions and MIME types per kind, derives the canonical `contentType`
  from the extension instead of trusting `file.type`, and caps sizes (images 10MB,
  video 50MB). It still creates 10-year signed URLs — see item f above.
- `vite.config.ts` sets `build.sourcemap: false`; `.env` is gitignored (see
  `.env.example` for variable names only).
