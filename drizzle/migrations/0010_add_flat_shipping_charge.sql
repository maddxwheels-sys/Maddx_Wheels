-- 0010_add_flat_shipping_charge.sql
-- Add flat ₹200 shipping charge to every paid order placed via place_paid_order.
--
-- COORDINATED DEPLOY: apply this migration together with the app update that
-- adds SHIPPING_CHARGE_INR (₹200) to checkout totals in src/lib/razorpay.functions.ts
-- and src/routes/cart.tsx. Without this migration, place_paid_order rejects new
-- ₹200-shipping checkouts with "Order total does not match paid amount".
--
-- Keeps all 0008 security guarantees intact: service_role-only EXECUTE,
-- atomic pending_checkouts claim, 30-min expiry, row locks in car_id order,
-- and Sold out marking (no car deletion) at quantity 0.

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
