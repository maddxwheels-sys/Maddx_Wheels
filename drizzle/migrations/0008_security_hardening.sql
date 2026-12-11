-- 0008_security_hardening.sql
-- Security hardening: remove the client-callable unpaid place_order RPC, move
-- order creation behind the service_role-only place_paid_order claimed against
-- a pending_checkouts row, stop deleting cars at zero quantity (mark them
-- 'Sold out' instead), tighten orders/profiles grants + constraints, and lock
-- down the media storage bucket settings.
--
-- COORDINATED DEPLOY: this migration must ship together with the app change
-- that (a) creates pending_checkouts rows via service_role at Razorpay
-- checkout-create time, (b) calls the new 5-arg place_paid_order via
-- service_role only (from the server verify/webhook routes), and
-- (c) no longer calls public.place_order(jsonb) from the client.
-- Applying this DB change alone will break client-side order placement
-- until that app code is live (which is intentional: unpaid orders must
-- no longer be creatable by authenticated clients directly).

-- 1. Drop the dangerous unpaid, client-callable order RPC.
--    (Verified: no app caller remains; CASCADE clears any dependent objects.)
DROP FUNCTION IF EXISTS public.place_order(jsonb) CASCADE;

-- 2. Razorpay identifiers on orders (idempotent vs 0007) + partial unique indexes.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS razorpay_order_id text,
  ADD COLUMN IF NOT EXISTS razorpay_payment_id text;

CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_payment_id_key
  ON public.orders (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_order_id_key
  ON public.orders (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;

-- 3. Pending checkouts: written via service_role at checkout-create time and
--    claimed (consumed) atomically by place_paid_order. RLS is enabled with
--    NO policies, so only service_role (which bypasses RLS, and is the only
--    role granted privileges below) can read or write this table.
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

-- 4. Replace place_paid_order (3-arg, authenticated-callable) with the
--    service_role-only 5-arg version.
--    NOTE: auth.uid() is NULL under service_role, so the p_user_id parameter
--    is REQUIRED for service_role callers; authenticated callers (now revoked
--    below, kept as defence-in-depth) must pass their own uid or NULL.
DROP FUNCTION IF EXISTS public.place_paid_order(jsonb, text, text);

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
  -- time. pending_checkouts is authoritative for items and amount; the
  -- `items` argument is kept only for signature compatibility, is not
  -- trusted, and is NOT required to equal v_pending.items.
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

  IF round(v_total * 100) <> p_expected_paise THEN
    RAISE EXCEPTION 'Order total does not match paid amount';
  END IF;

  UPDATE public.orders SET total = v_total WHERE id = v_order_id;
  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.place_paid_order(jsonb, text, text, uuid, numeric) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_paid_order(jsonb, text, text, uuid, numeric) TO service_role;

-- 5. Integrity: FK orders.user_id -> auth.users, non-negative car prices, and
--    no direct INSERT into orders/order_items for authenticated clients
--    (order creation now happens only inside place_paid_order).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'orders_user_id_fk'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    -- NOT VALID: enforce for new writes immediately; run VALIDATE after
    -- cleaning any pre-existing orphan rows so this cannot abort the deploy.
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_user_id_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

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

REVOKE INSERT ON public.orders FROM public, anon, authenticated;
REVOKE INSERT ON public.order_items FROM public, anon, authenticated;
DROP POLICY IF EXISTS "Customers place own orders" ON public.orders;
DROP POLICY IF EXISTS "Customers add cars to own orders" ON public.order_items;

-- 6. Profile hardening: format/length CHECKs (NOT VALID so pre-existing
--    dirty rows cannot abort the deploy; VALIDATE after cleanup) + a trigger
--    that locks email/created_at against tampering by non-admin authenticated users.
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

-- 7. assign_first_admin: only confirmed-email signups for the owner email.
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
END;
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

-- 8. Storage bucket settings for 'media'.
--    The bucket stays private (public = false); catalog/cart/uploaded image
--    URLs stored in the app are 10-year signed URLs, produced server-side via
--    the service key. The existing SELECT policy on storage.objects
--    ("Public read media", bucket_id = 'media' for anon/authenticated) is
--    intentionally KEPT (not dropped here): signed-URL reads are token-based
--    and bypass RLS, but some client reads may also rely on that SELECT
--    policy, so dropping it is a separate, deliberately-tested change. What
--    this hardens is the bucket posture itself: private bucket, a 50 MB
--    per-object size limit, and an allow-list of image/video MIME types.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'media') THEN
    UPDATE storage.buckets
    SET public = false,
        file_size_limit = 52428800,
        allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']
    WHERE id = 'media';
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
  WHEN undefined_column THEN NULL;
END $$;
