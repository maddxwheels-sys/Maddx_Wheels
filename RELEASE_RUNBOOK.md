# Release runbook — apply migrations 0008 + 0009 and go live

> Why this is a manual runbook: migrations touch the **live production database** and secret
> rotation happens in third-party dashboards. Neither can be done safely from the repo.
> Everything else (code) is already implemented and verified (`npm test` 27/27, `npm run build` ✅,
> `npx tsc --noEmit` ✅). Do the steps **in order**, in one sitting, deploying app code together
> with 0008 — the current app code *requires* 0008 (`src/lib/razorpay.functions.ts` throws otherwise).

## 0. Before you start (30 seconds)

- [ ] Pause: note the current deployment. If anything breaks, redeploy the previous build; migrations are
      additive/backward-compatible (0009 only adds columns/triggers/indexes; 0008 revokes the old RPCs —
      redeploying *old* code after 0008 would break checkout, so roll forward, not back).
- [ ] Back up: Supabase Dashboard → Database → Backups → create a fresh backup (or `pg_dump`).

## 1. Preflight queries (Supabase SQL editor) — from the 0008 header

Run these first (exact SQL is in the header comments of `drizzle/migrations/0008_security_hardening.sql`):

- [ ] Duplicate `razorpay_payment_id` / `razorpay_order_id` in `orders` (must be none — clean up first).
- [ ] Orphan orders (`user_id` with no `auth.users` row).
- [ ] Dirty profiles (phones/PINs violating the new CHECKs — fix or null them).
- [ ] Current admins — must list **only** `maddxwheels@gmail.com`:
  ```sql
  select u.email, ur.role from public.user_roles ur
  join auth.users u on u.id = ur.user_id where ur.role = 'admin';
  ```
- [ ] Email confirmation is ON: Dashboard → Authentication → Providers → Email → "Confirm email" enabled.

## 2. Apply migrations (SQL editor, in order)

- [ ] Paste/run **`drizzle/migrations/0008_security_hardening.sql`** in full. No errors.
- [ ] Paste/run **`drizzle/migrations/0009_audit_concurrency_privacy.sql`** in full. No errors.
      (0009 adds: `updated_at`/`created_by`/`updated_by` on cars/categories/orders/profiles/site_settings,
      `audit_log` table + triggers, `has_role` hardening, profile-email + order-money column locks,
      NOT VALID CHECKs, pagination/trigram indexes.)
- [ ] Validate the NOT VALID constraints now that dirty rows are cleaned:
  ```sql
  ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_stock_valid;
  ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_name_len;
  ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_desc_len;
  ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_quantity_max;
  ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_price_max;
  ALTER TABLE public.categories  VALIDATE CONSTRAINT categories_name_len;
  ```
  (0008's constraints also: see its header. Any `VALIDATE` failure = fix that data first, then re-run.)
- [ ] Regenerate types: Supabase Dashboard → API → generate types, or `npx supabase gen types` —
      confirm `audit_log` + new columns appear, then replace `src/integrations/supabase/types.ts`
      (keep our manual cars/categories additions if the generator output lacks them).
      Also reconcile the drizzle journal (entries/snapshots for 0005–0009) — SECURITY_TODO item d.

## 3. Verify the security posture (SQL editor)

```sql
-- place_paid_order must be service_role ONLY (expect 1 row: service_role)
select grantee, privilege_type from information_schema.routine_privileges
where routine_name = 'place_paid_order';

-- place_order (1-arg) must be gone (expect 0 rows)
select proname from pg_proc where proname = 'place_order';

-- media bucket must be private with limits
select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media';
```

- [ ] Bucket: if `public = true`, run the UPDATE in 0008 §storage (it is included in the migration).
- [ ] Decide on the anon "Public read media" SELECT policy (still present by design).
      Dropping it requires testing that signed URLs still work (they bypass RLS) — do it only after §5 smoke tests pass.

## 4. Rotate secrets (dashboards — the old ones are in git history)

- [ ] **Razorpay**: Dashboard → Settings → API Keys → regenerate Key Secret. Update the platform secret store
      (Cloudflare/Supabase env) with `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and **`RAZORPAY_WEBHOOK_SECRET`**
      (create/rotate the webhook secret too — the webhook returns 500 without it).
- [ ] **Supabase service-role key**: Project Settings → API → roll the service_role secret. Update platform env `SUPABASE_SERVICE_ROLE_KEY`.
- [ ] Confirm platform env also has: `SUPABASE_URL`/`VITE_SUPABASE_URL`, publishable key, Zoho mail key, `ORDER_EMAIL_FROM`.
- [ ] Delete `.env.production` from git tracking (`git rm --cached .env.production`) — it only holds publishable keys, but keep the repo clean.
  History rewrite (`git filter-repo`) is optional; rotation above already neutralizes the leaked secret.

## 5. Deploy app + smoke test (every page/control)

`npm run build` then deploy the prebuilt output. Work through:

- [ ] `/` — hero video plays; category pills filter; ≤12 featured cars; View-all link works.
- [ ] `/cars` — search (try `%`, `_`), in-stock toggle, sort (price ↑/↓, name), category pills, pagination
      through all pages with filters preserved; share a `?q=&page=2` link and refresh.
- [ ] Add to cart from card + photo lightbox; stepper ± and remove-confirm on `/cart`.
- [ ] Sign in (Google) → `/account`: save profile (try a bad PIN/phone — per-field errors), orders tab
      pagination, **View bill** + print.
- [ ] `/cart` checkout with an incomplete profile (sign in fresh) → lands on profile with the explanation banner.
- [ ] Full Razorpay test payment (test-mode keys) → order confirmed, order # shown, email received,
      stock decremented, car at qty 0 shows Sold out (row still exists in admin).
- [ ] `/admin` (OTP sign-in): dashboard total cards shown; Cars — search + paginate, edit name/price/qty/photo,
      qty 0 marks Sold out, delete asks confirm + photo removed from Storage (check bucket);
      Categories — rename + photo replace old file gone; Video — replace/remove old file gone;
      Orders — search, status pills show **server counts**, Cancel asks confirm, change status in a
      second tab then try in the first (expect "changed by someone else" toast);
      Customers — search + pagination, contacts masked.
- [ ] Webhook: Razorpay dashboard → Webhooks → send test `payment.captured` (or pay once more with the
      browser closed mid-flow) → order appears + confirmation email arrives (webhook path now emails).

## 6. 500+ pagination verification (throwaway project ONLY — never prod)

Use a separate Supabase project (or local stack). `supabase/test-seed-500.sql` seeds 600 cars + 6 categories
with tied timestamps. Then: `/cars` page-through at several page sizes (no repeats/gaps vs SQL `select id`),
filter combos vs direct `count(*)` queries, page-2 latency, and the in-repo unit suite
(`src/test/pagination.test.ts`, 600-record in-memory equivalent). Delete the throwaway project afterwards.

## 7. After go-live

- [ ] Tick off SECURITY_TODO items a–i (d/h/i close once §2 types/journal, §4 rotation, and the AGENTS.md
      update below are done — AGENTS.md was updated in the same change set as this runbook; re-check it matches live).
- [ ] Schedule: pending-checkout cleanup already runs best-effort on each checkout-create; the `audit_log`
      grows by design (admin-readable) — review monthly, archive >1 year if needed.
- [ ] Future (deliberately deferred, see SECURITY_TODO f): store `storage_path` + short-lived signed URLs
      instead of 10-year URLs, then drop the anon bucket-read policy.
