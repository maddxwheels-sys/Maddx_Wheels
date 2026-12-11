-- Store Razorpay IDs on orders and provide place_paid_order RPCh
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS razorpay_order_id text,
  ADD COLUMN IF NOT EXISTS razorpay_payment_id text;

CREATE OR REPLACE FUNCTION public.place_paid_order(
  items jsonb,
  p_razorpay_order_id text,
  p_razorpay_payment_id text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_car public.cars%ROWTYPE;
  v_quantity integer;
  v_total numeric := 0;
  v_remaining integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in to place an order';
  END IF;
  IF NULLIF(btrim(p_razorpay_order_id), '') IS NULL OR NULLIF(btrim(p_razorpay_payment_id), '') IS NULL THEN
    RAISE EXCEPTION 'Missing payment verification details';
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

  INSERT INTO public.orders (
    user_id, payment_status, razorpay_order_id, razorpay_payment_id,
    full_name, phone, address, city, state, postal_code
  )
  VALUES (
    auth.uid(), 'Paid', btrim(p_razorpay_order_id), btrim(p_razorpay_payment_id),
    btrim(v_profile.full_name), btrim(v_profile.phone), btrim(v_profile.address),
    btrim(v_profile.city), btrim(v_profile.state), btrim(v_profile.postal_code)
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(items) LOOP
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
    IF v_remaining <= 0 THEN
      DELETE FROM public.cars WHERE id = v_car.id;
    ELSE
      UPDATE public.cars SET quantity = v_remaining WHERE id = v_car.id;
    END IF;
  END LOOP;

  UPDATE public.orders SET total = v_total WHERE id = v_order_id;
  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.place_paid_order(jsonb, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.place_paid_order(jsonb, text, text) TO authenticated, service_role;
