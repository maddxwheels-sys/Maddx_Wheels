-- ⚠️ TEST SEEDING — run ONLY against a throwaway Supabase project or local stack.
-- NEVER run against production: it inserts 600 fake cars that customers could buy.
--
-- Seeds: 6 categories + 600 cars with heavily tied created_at values
-- (the pagination stress case). Cleanup at the bottom removes everything.
-- Orders/profiles pagination can't be seeded by pure SQL (FKs to auth.users);
-- create 500+ test customers via the Auth API/admin in the throwaway project
-- if you need order/profile volume. The in-repo unit suite
-- (src/test/pagination.test.ts) covers the same logic over 600 in-memory frows.

BEGIN;

INSERT INTO public.categories (id, name, sort_order)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'TEST Premium', 9001),
  ('22222222-2222-2222-2222-222222222222', 'TEST Mainline', 9002),
  ('33333333-3333-3333-3333-333333333333', 'TEST Mini GT', 9003),
  ('44444444-4444-4444-4444-444444444444', 'TEST RC', 9004),
  ('55555555-5555-5555-5555-555555555555', 'TEST Inno64', 9005),
  ('66666666-6666-6666-6666-666666666666', 'TEST Majorette', 9006)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.cars (id, name, category_id, price, description, stock, quantity, created_at)
SELECT
  md5('testcar' || g)::uuid,
  'TEST Car ' || g,
  (ARRAY[
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '33333333-3333-3333-3333-333333333333',
    '44444444-4444-4444-4444-444444444444',
    '55555555-5555-5555-5555-555555555555',
    '66666666-6666-6666-6666-666666666666'
  ])[1 + (g % 6)],
  499 + (g % 20) * 100,
  'Seed row ' || g || ' — 100%_escaped LIKE chars % _ \ included on purpose every 50th row',
  CASE WHEN g % 50 = 0 THEN 'Sold out' ELSE 'In stock' END,
  CASE WHEN g % 50 = 0 THEN 0 ELSE 1 + (g % 5) END,
  -- Only 28 distinct timestamps → constant ties stress (created_at, id) ordering.
  now() - ((g % 28) || ' days')::interval
FROM generate_series(1, 600) AS g
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verify the id set the UI must be able to page through exactly once:
--   select count(*) from public.cars where name like 'TEST Car %';  -- expect 600

-- ── Cleanup (throwaway project) ────────────────────────────────────────────
-- BEGIN;
-- DELETE FROM public.cars WHERE name LIKE 'TEST Car %';
-- DELETE FROM public.categories WHERE name LIKE 'TEST %';
-- COMMIT;
