# Maddx Wheels — Page-by-Page Audit (all phases)

Date: 2026-12-13 · Scope: every route, component, server function, RPC, RLS policy, upload path.
Method: code audit of `src/`, `supabase/setup.sql`, `drizzle/migrations/0000–0008`, local test run
(`npm test` → **11/11 passed**, 3 files: `format`, `commerce`, routing only).
Caveat: live-DB state cannot be verified from the repo. `SECURITY_TODO.md:10-15` states migration
`0008` is written but **not yet applied live** — every "written" verdict below means present in files.

## 0. Terminology mapping (your villa phases vs this codebase)

This is a die-cast car shop, not a villa/booking app. Phases map as:

| Your term | This app | Your term | This app |
|---|---|---|---|
| Villa | Car (`cars` table) | Booking | Order (`orders` + `order_items`) |
| Blocked dates | Sold-out / `quantity = 0` | Cancellation | Order `status → Cancelled` (admin select) |
| Check-in/out dates | — (none; delivery address only) | Offers/discounts | — (none implemented; totals are price × qty) |
| 123456 OTP | — (no test OTP exists, see §9) | Dashboard totals | — (none; only counts over truncated fetches) |

Routes audited: `/` `src/routes/index.tsx` · `/cars` `src/routes/cars.tsx` · `/cart`
`src/routes/cart.tsx` · `/account` `src/routes/account.tsx` · `/admin` `src/routes/admin.tsx` (830 lines,
5 tabs) · `POST /api/webhooks/razorpay` `src/routes/api/webhooks/razorpay.ts` · global shell
`src/routes/__root.tsx`, `src/components/*`, data layer `src/lib/shop.ts` + `src/lib/commerce.ts`,
server `src/lib/razorpay.functions.ts` / `razorpay.server.ts` / `email.server.ts`, DB `supabase/setup.sql` (mirrors 0008).

**Headline verdict: NOT release-ready until P0 items (§10) are applied live.** The checkout/payment core is
genuinely well-built (server-priced, locked, idempotent — *once 0008 is applied*); pagination, audit,
concurrency on admin edits, storage cleanup, and UX states are the weak layers.

---

## 1. Global shell — `__root.tsx`, `SiteHeader`, `FloatingCartBar`, `WhatsAppButton`

- **Auth/session:** single `onAuthStateChange` (`__root.tsx:125-146`); `SIGNED_OUT` clears query cache +
  session (`:131-134`), `CartProvider` clears cart — logout hygiene is good. No explicit expiry redirect;
  pages just re-render signed-out. Refresh/back-forward works; `scrollRestoration: true`, but
  `defaultPreloadStaleTime: 0` (`router.tsx:12-14`) → queries refetch constantly (fresh, but heavy).
- **UX:** **No toast system mounted** — `sonner` exists (`ui/sonner.tsx`) but `__root.tsx:148-156` mounts no
  `Toaster`. All feedback is inline text/`alert()`. Error boundary never displays/logs the error (`:41-73`),
  "Go home" is a raw `<a>` full-reload. No skip-link.
- **Header:** good menu basics (`aria-haspopup/expanded`, Escape/outside-click close, `SiteHeader.tsx:19-69`)
  but no focus trap/return/arrow-keys; admin-link error is silent (falls back to customer menu);
  "Categories" link hidden below `lg` (`:44`) — mobile dead-end. Both header links reset search params, dropping `?cat=`.
- **FloatingCartBar / WhatsApp:** `aria-live` present; cart bar has **no dismiss**; rendered last in tab order;
  possible crowding with WhatsApp button at ~1024px. WhatsApp button shows even on `/admin` and `/account`.

## 2. Homepage — `/` (`index.tsx`)

- **Data:** 3 parallel queries (`:26-28`): settings video, all categories (unbounded, `shop.ts:21`), all cars
  `select("*") … limit(1000)` (`shop.ts:30`). Category filter is client-side over the full list (`:34-36`).
- **Controls:** category `Link`s are URL-synced (`?cat=`, survives back/forward ✅). Retry buttons have no
  disabled-while-refetching state. Settings-query failure is **silent** (gradient fallback, `:43-51`).
- **Perf:** renders up to 1,000 `CarCard`s (`:126-128`); hero video streams the full upload (≤50MB allowed)
  with no poster/`preload`/reduced-motion; images lazy but full-size signed originals (≤10MB), no `srcSet`.
- **Edge:** invalid `?cat=` silently becomes "All"; deep-linked `?cat=X` flashes "All" first, then jumps when
  categories load (`effectiveCat` undefined until success, `:35`).

## 3. Catalog — `/cars` (`cars.tsx`)

- **Data/controls:** same 1,000-row fetch; filters client-side (`:37-45`): category, in-stock, text search on
  name+description. **Only `cat` is URL-synced** — `q` and `inStock` are `useState` (`:27-28`), lost on
  refresh/share; `?q=` ignored. No sort controls (fixed `created_at desc`). No debounce — every keystroke
  re-renders all matches. Search is literal `includes` → `% _ \` are safe ✅ (no SQL LIKE anywhere).
- **UX:** loading = plain text; empty state "No matching cars found" is identical for zero-catalog vs
  over-filtering, with **no "clear filters" action**. Result count not `aria-live` (`:59-61`).
- **A11y/mobile:** search input has `aria-label` ✅ but border-only focus; checkbox target ~16px.
- **Detail page:** none — `CarCard` is add-only; there is no `/cars/:id` route and customers can't open
  `ImageLightbox`. Stepper minus at qty 1 **removes the item with no confirm** (`CarCard.tsx:77`); touch
  targets ~26px (`:78,88`), below 44px guidance. `justAdded` feedback is unreachable dead code (`:35-37` vs `:72-92`).

## 4. Cart & checkout — `/cart` (`cart.tsx`) + Razorpay server fns

**Best-guarded page in the app.** Duplicate-submit protection is exemplary: `busyRef`/`verifyBusyRef`
(`:102,106,118-126,156-157`), controls disabled while busy, script loader dedupes + 10s timeout (`:29-78`).
Prices are **never sent by the client** — server re-prices from DB (`razorpay.functions.ts:47-78`), payment is
bound via `pending_checkouts`, signature + amount + capture all verified server-side (`razorpay.functions.ts:211-314`).

Gaps:
- `createCheckoutOrder` returning `!ok` **silently redirects to `/account` with no reason** (`:134-138`) —
  possible account↔cart loop. Raw server errors are shown to the user (`:182,203`) — internal-detail leak.
- `placedOrderId` is captured but **never rendered** (`:161-162` vs success pane `:213-218`); refresh after
  paying loses the confirmation screen. No order number shown anywhere post-payment.
- No confirm/undo on item remove (`:239`); dismissing Razorpay orphans an unpaid pending checkout (30-min
  expiry in RPC, but rows accumulate — no cleanup job). Verify has no timeout — a hang spins forever.
- Summary shows subtotal and total as the same line twice (`:252-253`) — no tax/shipping breakdown fields.
- `formatINR` (`format.ts:1-5`): null price renders **₹0** (looks free), negatives unclamped, paise not padded.

## 5. Account — `/account` (`account.tsx`)

- **Data:** profile `select("*")` own row (`:41`), orders via `fetchOrders` (200 cap + unbounded items,
  `commerce.ts:63-71`) — **both queries run regardless of active tab**. No pagination/search for orders.
- **Profile form:** Zod (`commerce.ts:18-25`: phone digits+≥10, PIN `^\d{6}$`, lengths) + HTML `required`;
  only **first** error shown, same colour for success/error, no `aria-invalid`/focus-to-error (`:227,252`).
  Save guard is state-only, not ref-based (`:224`) — weaker than cart/Google buttons. "Continue to checkout"
  link lags until refetch completes (`:177-179`).
- **Unsaved changes:** `ProfileForm` unmounts on tab switch (`:163`) and uncontrolled inputs lose edits on
  tab-switch, refresh, or session expiry. **No dirty-form warning anywhere in the app.**
- **Auth UX:** Google-only (`GoogleSignInButton.tsx` — well guarded, `busyRef`, `role="alert"`; but OAuth
  failure return-params are never parsed → silent signed-out landing). Payment-expired flag via
  `sessionStorage` is a nice touch (`:58-67`). Admins briefly see the customer hub before redirect (`:77-81`).
  Customers have **no bill/invoice access** — `OrderBillModal` is admin-only.
- **Privacy:** full raw `status`/`payment_status` strings shown; no masking needed customer-side (own data only ✅).

## 6. Admin — `/admin` (`admin.tsx`, 5 tabs, no URL state)

Auth: dual fail-closed check — hardcoded owner email (`commerce.ts:10-14`) **and** `user_roles` row (`admin.tsx:95-122`);
RLS `has_role(uid,'admin')` fences every read/write server-side ✅. Weakness: RLS trusts the role row alone —
the email restriction lives in the trigger + client, so a manually-inserted admin row for a stranger would pass RLS.
OTP sign-in is real Supabase email OTP to the fixed owner address (`:185-191,218-222`), 60s cooldown + 5-failure
lockout are client-state only (Supabase rate-limit is the real backstop). Sign-out clears the whole query cache ✅.

| Tab | Works | Broken/missing |
|---|---|---|
| **Cars** (`:333-481`) | Zod create form (`:324-331`), image upload-first, per-row pending disables | **No pagination** (≤1000 rows rendered); no text search; category filter only; empty-state lies ("No cars yet" when filter excludes all, `:476`); **name/category/description/image cannot be edited** — price/qty via native `prompt()` (`:400-416`), and **qty `0` deletes the car**; delete via native `confirm()`, no undo/soft-delete; no loading indicator |
| **Orders** (`:638-793`) | Status pills + per-status counts, bill modal + print, item lightbox | Fetches **200 max** (`commerce.ts:63`) — older orders unreachable, pill counts **wrong beyond 200**; no search by number/name/phone; status change has **no confirm** even for Cancelled (`:654-665`); no payment editing (correct) |
| **Customers** (`:795-830`) | Read-only cards, joined date, completeness badge | **500 cap** (`commerce.ts:56`); no search/sort; full PII visible, no masking/export controls (no export exists ✅) |
| **Categories** (`:483-582`) | Add + cover photo, delete warns about cars | No rename/reorder; `sort_order = list.length+1` race (`:512`); no pagination (PostgREST 1000 default) |
| **Homepage video** (`:584-636`) | Replace/upload/remove w/ confirm | Loading shows misleading "No video yet" (`:625`); clearing omits `updated_at` (`:607`) |

Cross-admin issues: tabs are `useState` — **refresh/back/forward lose the tab and all filters**; no deep links;
errors are mostly `alert("Something went wrong")` (`:381,393,527,535,659`) vs inline elsewhere; tab buttons lack
`role=tablist/aria-selected` (`:311-315`); most inputs placeholder-only labels; **no dashboard totals exist at all** —
every count is computed client-side over truncated fetches (`:446,651-652,801`), so they silently lie past caps.
Uploads (`shop.ts:64-101`): solid allowlists/size caps (10MB img/50MB video), canonical content-type, UUID paths —
but **no pre-upload preview**, category/video pickers clear the input on error, and **replaced/deleted media objects
are never deleted from storage** (`storage.remove()` appears nowhere) → orphan accumulation; a failed DB insert after
upload also orphans the file. Signed URLs last **10 years** and are stored in DB rows.

## 7. Backend / DB / payments (`setup.sql`, migrations 0000–0008, server fns)

**Strong (written, pending live application of 0008):** RLS on every table; `place_order` dropped and
`place_paid_order` is service-role-only with atomic `pending_checkouts` claim, 30-min expiry, amount binding,
stable lock order + `SELECT FOR UPDATE` per car (oversell/race-safe ✅), re-price from current rows, sold-out sets
`quantity=0/stock='Sold out'` **without deleting the car** (`0008:182-186`), partial-unique indexes on razorpay ids,
webhook HMAC-verified with replay protection via consumed-pending ack (`razorpay.ts:108-110`), emails HTML-escaped.
Server functions use `requireSupabaseAuth` + Zod (auth-middleware validates JWT claims).

**Open/residual:**
- 🔴 If 0008 is **not live**, the old authenticated-callable `place_order` + row-deleting RPCs (`0006:64-77`, `0007:80-93`)
  are still the live posture. App code already *requires* 0008 (`razorpay.functions.ts:131-133`) → checkout would break
  if code deployed without the migration. Apply together.
- 🟡 `media` bucket keeps an anon "Public read" SELECT policy (`setup.sql:245-247`) — anyone with the publishable key
  can list/read by path; deferred by design. 10-year signed URLs compound this.
- 🟡 Profile `email` lock is UPDATE-only — a first INSERT can forge `email`, and order mail goes to `profile.email`
  (`razorpay.functions.ts:355`). `has_role` is a boolean oracle for probing any user's admin status.
- 🟡 Admin UPDATE on `orders` has no column locks — a role-holder can rewrite `total`/`payment_status` via PostgREST.
- 🟡 No DB CHECKs on `cars.name/stock` lengths/enum or `categories.name` — client Zod only. No `updated_at` triggers
  (manual client timestamps, one path omits it). No `created_by/updated_by`/audit table anywhere.
- 🟡 Webhook-placed orders get **no confirmation email** (email only on verify path). `RAZORPAY_WEBHOOK_SECRET` was
  absent from local env key lists — production must define it or the webhook 500s.
- 🟡 `.env` exists in git history (Razorpay secret compromised → rotate, SECURITY_TODO item h, still **open**);
  `.env.production` is tracked (publishable keys only, low impact). `sourcemap:false` ✅, security headers ✅.
- 🟡 Indexes exist for `(category_id, created_at)`, `(user_id, created_at)`, razorpay uniques — but **none** for
  `profiles(created_at)` (admin sorts by it), `orders(status, created_at)`, `cars(name)` trigram/search, or price sort.

## 8. Phase-by-phase verdicts

| # | Phase | Verdict | Evidence |
|---|---|---|---|
| 1 | Security: auth, permissions, validation, protected APIs | 🟡 Partial (strong if 0008 live) | §7. Server fns + RLS + service-role RPC ✅; live-application unverified 🔴 |
| 2 | Data integration (save/update/delete/display) | 🟡 Partial | CRUD works via PostgREST + `.select("id")` RLS-denial detection; car name/category/image immutable post-create; no realtime/refetch-on-focus on mutations |
| 3 | Performance / loading / storage behaviour | 🔴 Weak | 1000-row fetches re-downloaded per page (`staleTime` unset); full-size images/video; no skeletons; up to 1000 DOM rows |
| 4 | Pagination + 500+ test | 🔴 **Missing everywhere** | Zero `.range()` in `src/`; caps 1000/200/500 silently truncate. Plan in §11 |
| 5 | All controls / complete workflows | 🟡 Partial | Cart/checkout exemplary; admin uses `prompt()/confirm()/alert()`; missing: car edit, order/customer search, bill for customers, clear-filters |
| 6 | UX: loading, success/error, empty, navigation | 🟡 Partial | Inline messages but no toasts (Toaster unmounted); plain-text loading; several misleading empty/loading states (`admin.tsx:476,625`) |
| 7 | Edge cases: offline, failed, slow, invalid, duplicate, expired | 🟡 Partial | Duplicate-submit ✅ (cart/Google/admin `busy`+refs); offline = default retries then generic boxes; silent settings/checkout failures; verify can hang; expiry drops unsaved forms |
| 8 | Business rules: overlap, dates, prices, offers | 🟡 Partial→✅* | Oversell + mispricing prevented by RPC (*once 0008 live); dates N/A; **no offers/discount engine exists**; price-change-between-pay-and-verify strands a paid customer (support-copy only) |
| 9 | Data consistency: stock/bookings/payments/totals in sync | 🟡 Partial | Order↔stock↔payment consistent transactionally ✅; dashboard totals **don't exist**; displayed counts derived from truncated sets ❌; cart reconciles on cart-page load ✅ |
| 10 | Concurrent edits | 🔴 Weak (admin) / ✅ (checkout) | Checkout: locks + atomic claim ✅. Admin: last-write-wins, no version/`updated_at` precondition (`admin.tsx:380,512,658`); two tabs admins silently overwrite; cart: no cross-tab sync |
| 11 | Safe actions: confirm destructive, recovery | 🔴 Weak | `confirm()` on car/category/video deletes; **no confirm** on order-cancel, cart-remove, qty-to-zero; **no undo/soft-delete/trash anywhere** |
| 12 | Audit history: who/when | 🔴 **Missing** | No `created_by/updated_by`, no audit table, `updated_at` never displayed; only `created_at` + razorpay ids + snapshots give partial traceability |
| 13 | Pagination correctness (no dup/missing, preserve filters) | 🔴 N/A — must design in | No secondary sort key today (`created_at` ties nondeterministic) → spec in §11 |
| 14 | Search & filters: combine, reset, special chars, no-results | 🟡 Partial | Client-side literal search (special chars safe ✅); single-dimension filters only; reset = "All" pill (cars/orders) but filters lost on tab-switch/refresh; no server search at all |
| 15 | Dates & money | 🟡 Partial | Money: server paise rounding + final assert ✅; display: ₹0-for-null, unpadded paise ⚠️. Dates: no TZ handling found — DB UTC displayed in viewer locale (verify IST rendering); no check-in/out concept |
| 16 | Uploads: validate, fail, preview, replace, delete | 🟡 Partial | Validation ✅ (ext/MIME/size, bucket limits); **no preview, no old-object cleanup, orphan-on-failed-insert, 10-year URLs** |
| 17 | Privacy: masking, exports, personal-data access | 🟡 Partial | No exports at all ✅; RLS own-or-admin ✅; but admin sees **all** customers' full PII unmasked, bill modal exposes full address/phone/payment id; forged-profile-email gap (§7) |
| 18 | Accessibility & mobile | 🔴 Weak | Border-only focus; placeholder-only labels; no tablist semantics; modal/menu focus traps absent; small touch targets (stepper, checkbox); tables avoided (cards ✅ responsive grids) |
| 19 | Navigation & recovery: back/forward, refresh, direct links, unsaved, expiry | 🟡 Partial | `?cat=`/`?tab=`/`?next=` URL-synced ✅; admin tabs + `/cars` q/inStock **not** synced ❌; **zero unsaved-change warnings**; expiry handled by re-render, unsaved work lost |
| 20 | Cache & local storage | 🟡 Partial | Cart `localStorage` thoroughly validated + cleared on sign-out ✅; stored prices trusted for display until reconcile (tamper = display-only); no TTL, no cross-tab sync; query cache cleared on logout ✅; no sensitive tokens in localStorage (Supabase-managed) ✅ |
| 21 | Test data & cleanup | 🔴 Weak | 11 unit tests only (format/commerce/routing); **zero admin/pagination/E2E tests**; no seed/cleanup tooling; no test-data separation mechanism |
| 22 | Release checks (incl. remove 123456 OTP) | 🔴 Blocked | **No `123456` (or any test OTP) exists in repo — grep: 0 matches** ✅. But: 0008 unapplied, Razorpay secret rotation unevidenced, `RAZORPAY_WEBHOOK_SECRET` presence unverified, regression suite absent |

## 9. The "temporary 123456 OTP"

Searched repo-wide: **zero occurrences** of `123456` and no test/bypass OTP patterns. Admin OTP is real Supabase
email OTP (`admin.tsx:185-191,218-222`); customers use Google OAuth only. Nothing to remove — but also no test
accounts should be created in production data (use a separate Supabase project for load tests, §11).

## 10. Fix order (severity)

**P0 — before any production traffic**
1. Apply `0008` to live DB **together with** app code; run preflight queries in its header; `VALIDATE` the `NOT VALID`
   constraints after cleanup. Verify live grants: `place_paid_order` EXECUTE = service_role only, `place_order` gone.
2. Rotate Razorpay secret + service-role key (`.env` is in git history); move secrets to platform store; confirm
   `RAZORPAY_WEBHOOK_SECRET` is set in production. List live `user_roles` admin rows (expect only the owner);
   confirm Auth email-confirmation ON.
3. Reconcile schema sources (SECURITY_TODO d): drizzle journal 0005–0008, snapshots, `types.ts` relationships,
   `AGENTS.md` checkout line (item i).

**P1 — data correctness at scale**
4. Server-side pagination + search/sort everywhere (§11) with stable `(created_at, id)` ordering and count queries;
   stop deriving displayed counts from truncated fetches; render counts from `count: exact`.
5. Storage lifecycle: `storage.remove()` old object on replace/delete + cleanup-on-failed-insert; plan migration to
   `storage_path` + short-lived signed URLs; drop anon SELECT policy on `media` once URLs are minted server-side.
6. Audit trail: `created_by/updated_by` + `updated_at` trigger on cars/categories (add `updated_at`), an
   `audit_log` table written by triggers/RPC for order status changes and car deletes; display `updated_at` in admin.
7. Optimistic concurrency for admin edits: `WHERE id = ? AND updated_at = ?` precondition → conflict toast "changed by …".
8. Confirmations: replace `prompt()` price/qty with inline edit + Zod; confirm order-cancel and qty-to-zero-delete;
   soft-delete (`deleted_at`) for cars/categories with restore.

**P2 — UX/a11y/perf polish**
9. Mount `<Toaster/>`; skeleton loaders; fix misleading empty states (`admin.tsx:476,625`); clear-filters actions;
   account "View bill"; show `placedOrderId` + order number on payment success; explain checkout `!ok` failures
   instead of silent redirect; verify-timeout.
10. URL-sync admin tabs + `/cars` `q`/`sort`/`inStock`; dirty-form guards (`beforeunload` + router blocker) on
    profile + admin forms; focus traps/return in modals & header menu; `role=tablist`, real labels, `aria-invalid`,
    `aria-live` result counts; ≥44px targets; visible focus rings.
11. Image pipeline: resize/thumbnail on upload or CDN params (`srcSet/sizes`, `decoding`), video poster +
    `preload="metadata"` + reduced-motion; featured limit/virtualization on home; `staleTime` defaults +
    `select` only needed columns (drop `select("*")` on cars/orders/profiles).
12. Privacy: mask phone/email in customer list (reveal on demand), admin-column locks on `orders`, profile-email
    INSERT guard (force `email = auth email` trigger), `pending_checkouts` TTL cleanup job, email on webhook orders.

## 11. Pagination design + 500-record test spec (Phase 4/13/21)

**Per-list spec** (all: `.range(from,to)` + `{ count: 'exact' }`, order by `created_at DESC, id DESC`,
page + filters in URL search params, reset page→1 on any filter/search/sort change, preserve on page change):

| List | Today | Target |
|---|---|---|
| Cars (public + admin) | `limit(1000)`, client filter | Server: `category_id` eq + `name/description` `ilike` (escape `% _ \`) + stock filter; page 24; indexes: existing `(category_id, created_at)` + add `(created_at, id)`, trigram `name` |
| Categories | unbounded | All (small) but add `count` of cars per category server-side; page if >100 |
| Orders (account) | 200 cap | `user_id` eq, page 20, items fetched per-page only |
| Orders (admin) | 200 cap, counts from set | Server status filter + `count` grouped by status (one aggregate query) |
| Customers (admin) | 500 cap | Page 50, search name/phone/email server-side; add `profiles(created_at DESC, id)` index (currently missing) |
| Pending checkouts | unbounded growth | TTL delete job for `consumed_at IS NOT NULL OR created_at < now()-1d` |

**500+ test protocol** (run against a throwaway Supabase project or local stack — never prod):
1. Seed generators (SQL `generate_series`): 600 cars across 6 categories incl. same-`created_at` ties, 550 orders
   (multiple users/statuses), 520 profiles. Mark rows `is_test` or keep project isolated; teardown = truncate.
2. Correctness: iterate all pages at page sizes 10/24/50, collect IDs → assert union == seeded set, **no duplicates,
   no missing** (proves stable secondary sort). Repeat with each filter and with search terms incl. `%`, `_`, `\`.
3. Filter fidelity: apply category+search+in-stock combos server-side; assert counts match direct SQL `count(*)`
   with same predicates; change page → assert filters/sort preserved in URL; reset → page 1 + unfiltered count.
4. Scale spot-check: 5,000 cars / 5,000 orders → page-2 latency budget (<300ms server-side via `EXPLAIN` showing
   index scans, not seq scans); home should render ≤24 cards.
5. Regression: existing 11 unit tests + new pagination/search unit tests (escape + itertools) + admin smoke per tab.

## 12. SECURITY_TODO a–i status (from backend audit)

a RPC lockdown ✅written · b idempotency/binding ✅written (add TTL cleanup) · c sold-out-no-delete ✅written ·
d single schema source ❌open · e admin bootstrap ✅written, live verification open · f storage 🟡partial
(anon-read policy + 10y URLs remain) · g integrity ✅written (`NOT VALID` → validate after cleanup) ·
h secret rotation ❌unevidenced · i AGENTS.md sync ❌open.

---
*Evidence line refs are to files as audited 2026-12-13; re-grep before acting on any single line.*

## Appendix — fixes implemented (2026-12-14, in code + new migration 0009)

Verified locally: `npm test` **27/27 ✅** (new `pagination.test.ts`: 600-record no-dupe/no-missing
assertions at page sizes 10/24/50/100 + filtered subsets; format + profile-field-error tests),
`npx tsc --noEmit` ✅, `npm run build` ✅, eslint on touched files ✅ (0 errors; repo-wide
Prettier drift pre-exists and was not mass-reformatted). **Not** done from here: applying
0008+0009 to the live DB, secret rotation, live admin-row verification — see `RELEASE_RUNBOOK.md`.

| Phase | Fix |
|---|---|
| 1 Security | 0009: `has_role` oracle closed (self-only for authenticated); profile-email INSERT guard forces `auth.users` email; order money/payment columns locked to service_role. Existing server-fn/Zod/RLS unchanged. |
| 2 Data integration | Cars fully editable in admin (name/category/desc/price/qty/stock/photo). Orders keep status-only editing (deliberate). |
| 3 Performance | Home fetches 12 featured server-paged (was ≤1000); cart fetches only its cars by id; `staleTime` defaults (30s queries/60s catalog); skeletons; lazy+async images; catalog not re-downloaded per mount. |
| 4/13 Pagination | Server-side `.range()` + `count: exact` everywhere via `fetchCarsPage` (24/page, sort+search+filter), `fetchOrdersPage` (account 10, admin 10), `fetchProfilesPage` (50); stable `(created_at, id)` ordering; URL-synced page/filters/?tab=; counts from server (incl. per-status counts + dashboard cards). 600-record tests + `supabase/test-seed-500.sql`. |
| 5 Controls | Admin `prompt()` price/qty → inline validated forms; car Edit-details form; category rename; order/customer search inputs; clear-filters actions; customers can view bills. |
| 6 UX | `<Toaster/>` mounted (admin success/conflict toasts, no more `alert()` in admin flows); skeleton loaders; fixed lying empty states ("No cars yet" vs "No matches"); retry buttons disabled while refetching; order # shown on payment success; checkout profile-incomplete now explains itself (banner on account) instead of silent redirect; 45s verify timeout. |
| 7 Edge | Dirty-profile `beforeunload` guard; ref-guarded profile save; Razorpay verify timeout; pending-checkout cleanup on checkout-create; webhook orders now send confirmation emails. |
| 8 Business rules | Unchanged (already in RPC); qty 0 in admin now marks Sold out instead of deleting the car. |
| 9 Consistency | Dashboard totals are server counts (cars/orders-by-status/customers), no longer derived from truncated fetches. |
| 10 Concurrency | Admin car + order edits carry `updated_at` preconditions → "changed by someone else — refreshed" conflict toast (cars need 0009's `updated_at`; code degrades gracefully before it). |
| 11 Safe actions | Confirms added for order-cancel, cart remove / decrement-to-zero, qty-0; deletes keep `confirm()` with clearer copy. Still no soft-delete/undo (hard delete + confirm; order items keep snapshots). |
| 12 Audit | 0009 adds `created_by`/`updated_by`/`updated_at` (auto-triggers) + `audit_log` (admin-readable) written by triggers on cars/categories/orders/site_settings. |
| 14 Search/filters | Server-side literal search (LIKE-escaped via `escapeOrTerm`) on cars/orders/customers; combinable with category/status/in-stock/sort; `aria-live` result counts; reset reliably returns to page 1 unfiltered. |
| 15 Dates/money | `formatINR`: null/invalid → "—" (not ₹0), negatives clamped, paise padded. `formatDateTimeIST/DateIST` pin display to Asia/Kolkata. |
| 16 Uploads | `uploadMediaWithPath` + `deleteMediaByPath/deleteMediaByUrl`: failed inserts clean up their upload; replacing/deleting car/category/video media removes the old storage object. |
| 17 Privacy | Admin customer list masks email/phone (full details remain on order cards where needed); no exports added. |
| 18 A11y/mobile | Focus trap + initial focus + focus-return + scroll-lock in bill/lightbox modals; header menu returns focus on Escape, `aria-controls`; tablist semantics (admin/account); real labels + `aria-invalid/describedby` + focus-first-error on profile; ≥44px targets on steppers/pager/controls; `aria-live` counts. |
| 19 Navigation | Admin tabs URL-synced (`?tab=`); `/cars` q/inStock/sort/page URL-synced; `/account` orders `?page=`; profile edits survive Orders-tab switches (kept mounted) + `beforeunload` guard. |
| 20 Cache/storage | Unchanged cart validation; query defaults now cache 30s. Cross-tab cart sync/TTL still deferred. |
| 21 Test data | `supabase/test-seed-500.sql` (throwaway-project only, 600 cars, cleanup included) + 600-record unit tests. |
| 22 Release | No `123456` OTP existed (nothing to remove). Live steps packaged in `RELEASE_RUNBOOK.md`; AGENTS.md + SECURITY_TODO synced. |

Deliberately not done in code: dropping the anon `media` read policy and shortening signed-URL
lifetime (needs `storage_path` migration + re-minting existing URLs — runbook §7), image resizing
pipeline, cross-tab cart sync, soft-delete/trash.
