-- Maddx Wheels — Complete Idempotent Supabase Setup Script
-- Safe to run multiple times in Supabase SQL Editor (creates everything in order).

-- 1. Roles enum & user_roles table
DO $$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own roles" ON public.user_roles;
CREATE POLICY "Users read own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 2. Role helper & admin trigger (locked to maddxwheels@gmail.com)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assign_first_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF lower(coalesce(new.email, '')) = 'maddxwheels@gmail.com' AND new.email_confirmed_at IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (new.id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN new;
END
$$;

REVOKE ALL ON FUNCTION public.assign_first_admin() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_first_admin() TO service_role;

DROP TRIGGER IF EXISTS on_auth_user_created_admin ON auth.users;
CREATE TRIGGER on_auth_user_created_admin
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.assign_first_admin();

-- Email/password signups are unconfirmed at INSERT and confirmed later via
-- UPDATE; grant admin at confirmation time too (function checks NEW row).
DROP TRIGGER IF EXISTS on_auth_user_confirmed_admin ON auth.users;
CREATE TRIGGER on_auth_user_confirmed_admin
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION public.assign_first_admin();

-- Ensure maddxwheels@gmail.com has admin role if already registered, and remove admin from other accounts
DELETE FROM public.user_roles
WHERE role = 'admin'
  AND user_id NOT IN (
    SELECT id FROM auth.users WHERE lower(email) = 'maddxwheels@gmail.com'
  );

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE lower(email) = 'maddxwheels@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;

-- 3. Categories table
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  image_url text,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT ALL ON public.categories TO service_role;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads categories" ON public.categories;
CREATE POLICY "Anyone reads categories" ON public.categories
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admins insert categories" ON public.categories;
CREATE POLICY "Admins insert categories" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins update categories" ON public.categories;
CREATE POLICY "Admins update categories" ON public.categories
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins delete categories" ON public.categories;
CREATE POLICY "Admins delete categories" ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 4. Cars table
CREATE TABLE IF NOT EXISTS public.cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  price numeric(10,2) NOT NULL DEFAULT 0 CONSTRAINT cars_price_nonnegative CHECK (price >= 0),
  description text,
  image_url text,
  stock text NOT NULL DEFAULT 'In stock',
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cars ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 0);

-- Ensure the price CHECK exists if cars predates it (fresh CREATE TABLE has it inline)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'cars_price_nonnegative'
      AND conrelid = 'public.cars'::regclass
  ) THEN
    ALTER TABLE public.cars
      ADD CONSTRAINT cars_price_nonnegative CHECK (price >= 0) NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS cars_category_created_idx ON public.cars (category_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cars_created_idx ON public.cars (created_at DESC);

GRANT SELECT ON public.cars TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.cars TO authenticated;
GRANT ALL ON public.cars TO service_role;
ALTER TABLE public.cars ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads cars" ON public.cars;
CREATE POLICY "Anyone reads cars" ON public.cars
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admins insert cars" ON public.cars;
CREATE POLICY "Admins insert cars" ON public.cars
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins update cars" ON public.cars;
CREATE POLICY "Admins update cars" ON public.cars
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins delete cars" ON public.cars;
CREATE POLICY "Admins delete cars" ON public.cars
  FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 5. Site settings table
CREATE TABLE IF NOT EXISTS public.site_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  hero_video_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads settings" ON public.site_settings;
CREATE POLICY "Anyone reads settings" ON public.site_settings
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admins insert settings" ON public.site_settings;
CREATE POLICY "Admins insert settings" ON public.site_settings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins update settings" ON public.site_settings;
CREATE POLICY "Admins update settings" ON public.site_settings
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

INSERT INTO public.site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Seed default categories only if none exist yet
INSERT INTO public.categories (name, sort_order)
SELECT v.name, v.sort_order
FROM (
  VALUES
    ('Mini GT', 1),
    ('Hot Wheels Premium', 2),
    ('Hot Wheels', 3),
    ('Inno64', 4),
    ('RC Cars', 5)
) AS v(name, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.categories);

-- 6. Storage bucket & media policies
INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', false)
ON CONFLICT (id) DO NOTHING;

-- Enforce bucket posture on reruns (INSERT above is DO NOTHING on conflict):
-- private bucket, 50 MB per-object limit, image/video MIME allow-list.
-- Guarded so older Supabase projects without these columns do not fail setup.
DO $$
BEGIN
  UPDATE storage.buckets
  SET public = false,
      file_size_limit = 52428800,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']
  WHERE id = 'media';
EXCEPTION
  WHEN undefined_column THEN NULL;
  WHEN undefined_table THEN NULL;
END $$;

-- NOTE: the "Public read media" SELECT policy below is intentionally kept.
-- App image URLs are 10-year signed URLs (token-based, bypass RLS), produced
-- server-side; some client reads may also rely on this SELECT policy, so
-- dropping it is a separate deliberately-tested change. The bucket itself
-- remains private (public = false above).
DROP POLICY IF EXISTS "Public read media" ON storage.objects;
CREATE POLICY "Public read media" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'media');

DROP POLICY IF EXISTS "Admins upload media" ON storage.objects;
CREATE POLICY "Admins upload media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'media' AND (SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins update media" ON storage.objects;
CREATE POLICY "Admins update media" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'media' AND (SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Admins delete media" ON storage.objects;
CREATE POLICY "Admins delete media" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'media' AND (SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 7. Customer profiles table & trigger
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  phone text,
  address text,
  city text,
  state text,
  postal_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_phone_check CHECK (phone IS NULL OR (phone ~ '^[0-9+() -]{8,18}$' AND length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 10)),
  CONSTRAINT profiles_pin_check CHECK (postal_code IS NULL OR postal_code ~ '^\d{6}$'),
  CONSTRAINT profiles_name_len CHECK (full_name IS NULL OR length(full_name) <= 100),
  CONSTRAINT profiles_address_len CHECK (address IS NULL OR length(address) <= 500)
);

-- Ensure profile CHECKs exist if profiles predates them (fresh CREATE TABLE has them inline)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'profiles_phone_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_phone_check
      CHECK (phone IS NULL OR (phone ~ '^[0-9+() -]{8,18}$' AND length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 10)) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'profiles_pin_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_pin_check
      CHECK (postal_code IS NULL OR postal_code ~ '^\d{6}$') NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'profiles_name_len'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_name_len
      CHECK (full_name IS NULL OR length(full_name) <= 100) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'profiles_address_len'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_address_len
      CHECK (address IS NULL OR length(address) <= 500) NOT VALID;
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers and admins read profiles" ON public.profiles;
CREATE POLICY "Customers and admins read profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Customers create own profile" ON public.profiles;
CREATE POLICY "Customers create own profile" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Customers and admins update profiles" ON public.profiles;
CREATE POLICY "Customers and admins update profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK (id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE INDEX IF NOT EXISTS profiles_updated_at_idx ON public.profiles (updated_at DESC);

-- Lock email/created_at against tampering by non-admin authenticated users
-- (admins and service_role updates are unaffected).
CREATE OR REPLACE FUNCTION public.lock_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'authenticated' AND NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.email := OLD.email;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_profile_fields() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_profile_fields() TO service_role;

DROP TRIGGER IF EXISTS lock_profile_fields_trigger ON public.profiles;
CREATE TRIGGER lock_profile_fields_trigger
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.lock_profile_fields();

CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, COALESCE(NEW.email, ''), NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user_profile() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user_profile() TO service_role;

DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_profile();

INSERT INTO public.profiles (id, email, full_name)
SELECT id, COALESCE(email, ''), NULLIF(raw_user_meta_data ->> 'full_name', '') FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- 8. Orders & order_items tables
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  user_id uuid NOT NULL CONSTRAINT orders_user_id_fk REFERENCES auth.users(id) ON DELETE CASCADE,
  razorpay_order_id text,
  razorpay_payment_id text,
  status text NOT NULL DEFAULT 'Placed' CHECK (status IN ('Placed', 'Confirmed', 'Packed', 'Out for delivery', 'Delivered', 'Cancelled')),
  payment_method text NOT NULL DEFAULT 'Online payment' CHECK (payment_method = 'Online payment'),
  payment_status text NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
  total numeric NOT NULL DEFAULT 0 CHECK (total >= 0),
  full_name text NOT NULL,
  phone text NOT NULL,
  address text NOT NULL,
  city text NOT NULL,
  state text NOT NULL,
  postal_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure orders columns/constraints match if table existed from an older migration
ALTER TABLE public.orders ALTER COLUMN payment_method SET DEFAULT 'Online payment';
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method = 'Online payment');
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded'));
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS razorpay_order_id text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS razorpay_payment_id text;
COMMENT ON COLUMN public.orders.payment_status IS 'Orders are created Paid by the service_role-only place_paid_order RPC after Razorpay payment verification against a pending_checkouts row; payment_status defaults to Pending.';

-- Ensure orders.user_id FK exists if orders predates it (fresh CREATE TABLE has it inline)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'orders_user_id_fk'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_user_id_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

GRANT SELECT, UPDATE ON public.orders TO authenticated;
REVOKE INSERT ON public.orders FROM public, anon, authenticated;
GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers and admins read orders" ON public.orders;
CREATE POLICY "Customers and admins read orders" ON public.orders
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Customers place own orders" ON public.orders;
DROP POLICY IF EXISTS "Admins update orders" ON public.orders;
CREATE POLICY "Admins update orders" ON public.orders
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE INDEX IF NOT EXISTS orders_user_created_idx ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_created_idx ON public.orders (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_payment_id_key ON public.orders (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_order_id_key ON public.orders (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  car_id uuid REFERENCES public.cars(id) ON DELETE SET NULL,
  car_name text NOT NULL,
  image_url text,
  unit_price numeric NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 20),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.order_items TO authenticated;
REVOKE INSERT ON public.order_items FROM public, anon, authenticated;
GRANT ALL ON public.order_items TO service_role;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers and admins read ordered cars" ON public.order_items;
CREATE POLICY "Customers and admins read ordered cars" ON public.order_items
  FOR SELECT TO authenticated
  USING (
    order_id IN (SELECT id FROM public.orders WHERE user_id = (SELECT auth.uid()))
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  );

DROP POLICY IF EXISTS "Customers add cars to own orders" ON public.order_items;

CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_car_id_idx ON public.order_items (car_id);

-- Pending checkouts: written via service_role at Razorpay checkout-create
-- time and claimed atomically by place_paid_order. RLS enabled with NO
-- policies, so only service_role can access this table.
CREATE TABLE IF NOT EXISTS public.pending_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razorpay_order_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  items jsonb NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz
);

ALTER TABLE public.pending_checkouts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pending_checkouts FROM public, anon, authenticated;
GRANT ALL ON public.pending_checkouts TO service_role;

-- 9. Atomic paid order placement RPC (service_role only)
-- The unpaid client-callable place_order RPC is intentionally NOT created
-- here; DROP makes reruns of this script remove it on older databases.
DROP FUNCTION IF EXISTS public.place_order(jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.place_paid_order(jsonb, text, text);
DROP FUNCTION IF EXISTS public.place_paid_order(jsonb, text, text, uuid, numeric);

-- NOTE: auth.uid() is NULL under service_role, so p_user_id is REQUIRED for
-- service_role callers. pending_checkouts (above) is authoritative for items
-- and amount; the `items` argument is not trusted and is not required to
-- equal the pending items.
CREATE OR REPLACE FUNCTION public.place_paid_order(
  items jsonb,
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_user_id uuid,
  p_expected_paise numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
  v_existing uuid;
  v_pending public.pending_checkouts%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_car public.cars%ROWTYPE;
  v_quantity integer;
  v_total numeric := 0;
  v_shipping constant numeric := 200;
  v_remaining integer;
BEGIN
  v_user := CASE WHEN auth.role() = 'service_role' THEN p_user_id ELSE auth.uid() END;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to place an order';
  END IF;
  IF p_user_id IS NOT NULL AND auth.role() <> 'service_role' AND p_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'User mismatch';
  END IF;
  IF NULLIF(btrim(p_razorpay_order_id), '') IS NULL
    OR NULLIF(btrim(p_razorpay_payment_id), '') IS NULL
    OR p_expected_paise IS NULL THEN
    RAISE EXCEPTION 'Missing payment verification details';
  END IF;

  -- Idempotency first: a retried webhook/callback for the same payment
  -- returns the already-created order without consuming another checkout.
  SELECT id INTO v_existing
  FROM public.orders
  WHERE razorpay_payment_id = btrim(p_razorpay_payment_id);
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Claim the pending checkout created (via service_role) at checkout-create
  -- time. A raised exception below rolls back this claim (un-consumes it).
  UPDATE public.pending_checkouts
  SET consumed_at = now()
  WHERE razorpay_order_id = btrim(p_razorpay_order_id)
    AND user_id = v_user
    AND consumed_at IS NULL
  RETURNING * INTO v_pending;
  IF NOT FOUND THEN
    -- Concurrent loser: the winner committed while we waited on the claim
    -- lock. Return the existing order instead of failing the payment.
    SELECT id INTO v_existing
    FROM public.orders
    WHERE razorpay_payment_id = btrim(p_razorpay_payment_id) AND user_id = v_user;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
    RAISE EXCEPTION 'No pending checkout found for this payment';
  END IF;
  IF v_pending.created_at < now() - interval '30 minutes' THEN
    RAISE EXCEPTION 'Pending checkout expired';
  END IF;
  IF v_pending.amount_paise <> p_expected_paise THEN
    RAISE EXCEPTION 'Amount mismatch';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user;
  IF NOT FOUND OR NULLIF(btrim(v_profile.full_name), '') IS NULL
    OR NULLIF(btrim(v_profile.phone), '') IS NULL
    OR NULLIF(btrim(v_profile.address), '') IS NULL
    OR NULLIF(btrim(v_profile.city), '') IS NULL
    OR NULLIF(btrim(v_profile.state), '') IS NULL
    OR NULLIF(btrim(v_profile.postal_code), '') IS NULL THEN
    RAISE EXCEPTION 'Please complete your delivery details before ordering';
  END IF;
  IF jsonb_typeof(v_pending.items) IS DISTINCT FROM 'array'
    OR jsonb_array_length(v_pending.items) = 0
    OR jsonb_array_length(v_pending.items) > 20 THEN
    RAISE EXCEPTION 'Your cart must contain between 1 and 20 cars';
  END IF;

  INSERT INTO public.orders (
    user_id, payment_status, razorpay_order_id, razorpay_payment_id,
    full_name, phone, address, city, state, postal_code
  )
  VALUES (
    v_user, 'Paid', btrim(p_razorpay_order_id), btrim(p_razorpay_payment_id),
    btrim(v_profile.full_name), btrim(v_profile.phone), btrim(v_profile.address),
    btrim(v_profile.city), btrim(v_profile.state), btrim(v_profile.postal_code)
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_pending.items) ORDER BY value ->> 'car_id' LOOP
    IF v_item ->> 'quantity' IS NULL OR v_item ->> 'car_id' IS NULL THEN
      RAISE EXCEPTION 'Invalid item in pending checkout';
    END IF;
    v_quantity := (v_item ->> 'quantity')::integer;
    IF v_quantity < 1 OR v_quantity > 20 THEN
      RAISE EXCEPTION 'Quantity must be between 1 and 20';
    END IF;

    SELECT * INTO v_car FROM public.cars WHERE id = (v_item ->> 'car_id')::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A car in your cart is no longer available';
    END IF;
    IF v_car.stock = 'Sold out' OR v_car.quantity <= 0 THEN
      RAISE EXCEPTION '% is sold out', v_car.name;
    END IF;
    IF v_quantity > v_car.quantity THEN
      RAISE EXCEPTION 'Only % left for %', v_car.quantity, v_car.name;
    END IF;

    INSERT INTO public.order_items (order_id, car_id, car_name, image_url, unit_price, quantity)
    VALUES (v_order_id, v_car.id, v_car.name, v_car.image_url, v_car.price, v_quantity);
    v_total := v_total + (v_car.price * v_quantity);

    v_remaining := v_car.quantity - v_quantity;
    UPDATE public.cars
    SET quantity = v_remaining,
        stock = CASE WHEN v_remaining <= 0 THEN 'Sold out' ELSE stock END
    WHERE id = v_car.id;
  END LOOP;

  -- Flat shipping charge applies to every order (must match SHIPPING_CHARGE_INR in app code).
  v_total := v_total + v_shipping;

  IF round(v_total * 100) <> p_expected_paise THEN
    RAISE EXCEPTION 'Order total does not match paid amount';
  END IF;

  UPDATE public.orders SET total = v_total WHERE id = v_order_id;
  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.place_paid_order(jsonb, text, text, uuid, numeric) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_paid_order(jsonb, text, text, uuid, numeric) TO service_role;


-- ===== 0009 audit/concurrency/privacy (mirrors drizzle/migrations/0009_audit_concurrency_privacy.sql) =====
-- 0009: audit history, optimistic-concurrency timestamps, privacy locks,
--        integrity CHECKs, and pagination indexes.
--
-- Apply AFTER 0008_security_hardening.sql (see RELEASE_RUNBOOK.md).
-- Safe to run more than once (IF NOT EXISTS / DROP TRIGGER IF EXISTS guards).
-- After cleanup of any legacy rows that violate the new CHECKs, run:
--   ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_stock_valid;
--   ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_name_len;
--   ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_desc_len;
--   ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_quantity_max;
--   ALTER TABLE public.cars        VALIDATE CONSTRAINT cars_price_max;
--   ALTER TABLE public.categories  VALIDATE CONSTRAINT categories_name_len;

-- ---------------------------------------------------------------------------
-- 1. Actor/timestamp columns (cars/categories gain updated_at; all gain actors)
-- ---------------------------------------------------------------------------
ALTER TABLE public.cars
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- 2. updated_at / actor maintenance trigger
--    INSERT: stamp creator. UPDATE: stamp editor + updated_at, and restore
--    created_at/created_by so clients cannot rewrite history.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_row_actor_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, (SELECT auth.uid()));
    NEW.updated_by := COALESCE(NEW.updated_by, (SELECT auth.uid()));
    RETURN NEW;
  END IF;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.updated_at := now();
  NEW.updated_by := COALESCE((SELECT auth.uid()), OLD.updated_by);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_row_actor_timestamps() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_row_actor_timestamps() TO service_role;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cars', 'categories', 'orders', 'profiles', 'site_settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_set_actor_timestamps ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_set_actor_timestamps BEFORE INSERT OR UPDATE ON public.%I '
      || 'FOR EACH ROW EXECUTE FUNCTION public.set_row_actor_timestamps()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Audit log: who did what, when (admin-readable, service/trigger-writable)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_log FROM public, anon, authenticated;
GRANT ALL ON public.audit_log TO service_role;
GRANT SELECT ON public.audit_log TO authenticated;

DROP POLICY IF EXISTS "Admins read audit log" ON public.audit_log;
CREATE POLICY "Admins read audit log"
  ON public.audit_log FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.write_audit_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entity_id text;
  v_details jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_entity_id := OLD.id::text;
    v_details := jsonb_build_object('old', to_jsonb(OLD));
  ELSIF TG_OP = 'INSERT' THEN
    v_entity_id := NEW.id::text;
    v_details := jsonb_build_object('new', to_jsonb(NEW));
  ELSE
    v_entity_id := NEW.id::text;
    v_details := jsonb_build_object('old', to_jsonb(OLD), 'new', to_jsonb(NEW));
  END IF;

  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, details)
  VALUES ((SELECT auth.uid()), lower(TG_OP), TG_TABLE_NAME, v_entity_id, v_details);
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit_row() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.write_audit_row() TO service_role;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cars', 'categories', 'orders', 'site_settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_row ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_audit_row AFTER INSERT OR UPDATE OR DELETE ON public.%I '
      || 'FOR EACH ROW EXECUTE FUNCTION public.write_audit_row()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. has_role(): stop using it as an oracle for other users' admin status.
--    Authenticated callers may only ask about themselves; service_role
--    (auth.uid() IS NULL) keeps the trusted-parameter behaviour for RLS.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN (SELECT auth.uid()) IS NOT NULL
     AND _user_id IS DISTINCT FROM (SELECT auth.uid())
    THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id AND role = _role
    )
  END
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Privacy/integrity locks
-- ---------------------------------------------------------------------------
-- 5a. profiles.email always mirrors auth.users (INSERTs could previously
--     forge it; order emails are sent to profile.email).
CREATE OR REPLACE FUNCTION public.force_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = NEW.id;
  IF v_email IS NOT NULL THEN
    NEW.email := v_email;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.force_profile_email() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.force_profile_email() TO service_role;

DROP TRIGGER IF EXISTS trg_force_profile_email ON public.profiles;
CREATE TRIGGER trg_force_profile_email
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.force_profile_email();

-- 5b. orders money/payment columns can only change via service_role (the
--     place_paid_order RPC). Admin PostgREST updates may change status only;
--     this also covers direct-SQL accidents less, by restricting to the
--     'authenticated' JWT role the app actually uses.
CREATE OR REPLACE FUNCTION public.lock_order_money_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE((SELECT auth.role()), '') = 'authenticated' THEN
    NEW.total := OLD.total;
    NEW.payment_status := OLD.payment_status;
    NEW.payment_method := OLD.payment_method;
    NEW.user_id := OLD.user_id;
    NEW.order_number := OLD.order_number;
    NEW.razorpay_order_id := OLD.razorpay_order_id;
    NEW.razorpay_payment_id := OLD.razorpay_payment_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_order_money_fields() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_order_money_fields() TO service_role;

DROP TRIGGER IF EXISTS trg_lock_order_money_fields ON public.orders;
CREATE TRIGGER trg_lock_order_money_fields
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.lock_order_money_fields();

-- ---------------------------------------------------------------------------
-- 6. Integrity CHECKs (NOT VALID: enforced for new writes immediately;
--    validate after cleaning legacy rows — see header).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cars_stock_valid') THEN
    ALTER TABLE public.cars ADD CONSTRAINT cars_stock_valid
      CHECK (stock IN ('In stock', 'Few left', 'Pre-order', 'Sold out')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cars_name_len') THEN
    ALTER TABLE public.cars ADD CONSTRAINT cars_name_len
      CHECK (char_length(btrim(name)) BETWEEN 1 AND 120) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cars_desc_len') THEN
    ALTER TABLE public.cars ADD CONSTRAINT cars_desc_len
      CHECK (description IS NULL OR char_length(description) <= 1000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cars_quantity_max') THEN
    ALTER TABLE public.cars ADD CONSTRAINT cars_quantity_max
      CHECK (quantity <= 10000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cars_price_max') THEN
    ALTER TABLE public.cars ADD CONSTRAINT cars_price_max
      CHECK (price <= 10000000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'categories_name_len') THEN
    ALTER TABLE public.categories ADD CONSTRAINT categories_name_len
      CHECK (char_length(btrim(name)) BETWEEN 1 AND 60) NOT VALID;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Pagination/search indexes (stable created_at+id ordering everywhere;
--    status-filtered order pages; trigram text search; pending cleanup)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS profiles_created_id_idx
  ON public.profiles (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS orders_status_created_id_idx
  ON public.orders (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS orders_created_id_idx
  ON public.orders (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS cars_created_id_idx
  ON public.cars (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS categories_sort_name_id_idx
  ON public.categories (sort_order, name, id);
CREATE INDEX IF NOT EXISTS pending_checkouts_created_idx
  ON public.pending_checkouts (created_at);
CREATE INDEX IF NOT EXISTS audit_log_entity_created_idx
  ON public.audit_log (entity, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_created_idx
  ON public.audit_log (actor_id, created_at DESC);

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS cars_name_trgm_idx
  ON public.cars USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS cars_description_trgm_idx
  ON public.cars USING gin (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS profiles_full_name_trgm_idx
  ON public.profiles USING gin (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS orders_full_name_trgm_idx
  ON public.orders USING gin (full_name gin_trgm_ops);


-- ===== 0009b hotfix: site_settings created_at + guarded actor trigger (mirrors drizzle/migrations/0009b_fix_site_settings_trigger.sql) =====
-- 0009b HOTFIX (run in Supabase SQL Editor if you already applied 0009):
-- site_settings has no created_at column, so the 0009 actor trigger failed
-- on UPDATE ("record new has no field created_at") — which broke admin
-- homepage-video updates. This adds the column and replaces the function
-- with a guarded version. Idempotent; safe to run even on a fresh DB.
--
-- Fresh installs don't need this file: 0009_audit_concurrency_privacy.sql
-- already includes both fixes (setup.sql mirrors them plus this hotfix).

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_row_actor_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, (SELECT auth.uid()));
    NEW.updated_by := COALESCE(NEW.updated_by, (SELECT auth.uid()));
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME <> 'site_settings' THEN
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.created_by := OLD.created_by;
  NEW.updated_at := now();
  NEW.updated_by := COALESCE((SELECT auth.uid()), OLD.updated_by);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_row_actor_timestamps() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_row_actor_timestamps() TO service_role;
