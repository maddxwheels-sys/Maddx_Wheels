CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  phone text,
  address text,
  city text,
  state text,
  postal_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customers and admins read profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Customers create own profile" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (select auth.uid()));
CREATE POLICY "Customers and admins update profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK (id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE INDEX profiles_updated_at_idx ON public.profiles (updated_at DESC);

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
REVOKE ALL ON FUNCTION public.handle_new_user_profile() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user_profile() TO service_role;
CREATE TRIGGER on_auth_user_created_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_profile();
INSERT INTO public.profiles (id, email, full_name)
SELECT id, COALESCE(email, ''), NULLIF(raw_user_meta_data ->> 'full_name', '') FROM auth.users
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'Placed' CHECK (status IN ('Placed', 'Confirmed', 'Packed', 'Out for delivery', 'Delivered', 'Cancelled')),
  payment_method text NOT NULL DEFAULT 'Cash on delivery' CHECK (payment_method = 'Cash on delivery'),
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
GRANT SELECT, INSERT, UPDATE ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customers and admins read orders" ON public.orders
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Customers place own orders" ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Admins update orders" ON public.orders
  FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE INDEX orders_user_created_idx ON public.orders (user_id, created_at DESC);
CREATE INDEX orders_created_idx ON public.orders (created_at DESC);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  car_id uuid REFERENCES public.cars(id) ON DELETE SET NULL,
  car_name text NOT NULL,
  image_url text,
  unit_price numeric NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 20),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.order_items TO authenticated;
GRANT ALL ON public.order_items TO service_role;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customers and admins read ordered cars" ON public.order_items
  FOR SELECT TO authenticated
  USING (order_id IN (SELECT id FROM public.orders WHERE user_id = (select auth.uid())) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Customers add cars to own orders" ON public.order_items
  FOR INSERT TO authenticated
  WITH CHECK (order_id IN (SELECT id FROM public.orders WHERE user_id = (select auth.uid())));
CREATE INDEX order_items_order_id_idx ON public.order_items (order_id);
CREATE INDEX order_items_car_id_idx ON public.order_items (car_id);

CREATE OR REPLACE FUNCTION public.place_order(items jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_car public.cars%ROWTYPE;
  v_quantity integer;
  v_total numeric := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in to place an order';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR NULLIF(btrim(v_profile.full_name), '') IS NULL
    OR NULLIF(btrim(v_profile.phone), '') IS NULL
    OR NULLIF(btrim(v_profile.address), '') IS NULL
    OR NULLIF(btrim(v_profile.city), '') IS NULL
    OR NULLIF(btrim(v_profile.state), '') IS NULL
    OR NULLIF(btrim(v_profile.postal_code), '') IS NULL THEN
    RAISE EXCEPTION 'Please complete your delivery details before ordering';
  END IF;
  IF jsonb_typeof(items) IS DISTINCT FROM 'array'
    OR jsonb_array_length(items) = 0
    OR jsonb_array_length(items) > 20 THEN
    RAISE EXCEPTION 'Your cart must contain between 1 and 20 cars';
  END IF;

  INSERT INTO public.orders (user_id, full_name, phone, address, city, state, postal_code)
  VALUES (auth.uid(), btrim(v_profile.full_name), btrim(v_profile.phone), btrim(v_profile.address), btrim(v_profile.city), btrim(v_profile.state), btrim(v_profile.postal_code))
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(items) LOOP
    v_quantity := (v_item ->> 'quantity')::integer;
    IF v_quantity < 1 OR v_quantity > 20 THEN
      RAISE EXCEPTION 'Quantity must be between 1 and 20';
    END IF;
    SELECT * INTO v_car FROM public.cars WHERE id = (v_item ->> 'car_id')::uuid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A car in your cart is no longer available';
    END IF;
    IF v_car.stock = 'Sold out' THEN
      RAISE EXCEPTION '% is sold out', v_car.name;
    END IF;
    INSERT INTO public.order_items (order_id, car_id, car_name, image_url, unit_price, quantity)
    VALUES (v_order_id, v_car.id, v_car.name, v_car.image_url, v_car.price, v_quantity);
    v_total := v_total + (v_car.price * v_quantity);
  END LOOP;

  UPDATE public.orders SET total = v_total WHERE id = v_order_id;
  RETURN v_order_id;
END;
$$;
REVOKE ALL ON FUNCTION public.place_order(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.place_order(jsonb) TO authenticated, service_role;
