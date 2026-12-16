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
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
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
  -- site_settings historically had no created_at; the guarded assignment
  -- keeps this trigger safe on any table in the loop.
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
