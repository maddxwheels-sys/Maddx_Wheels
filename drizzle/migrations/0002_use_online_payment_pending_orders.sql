ALTER TABLE public.orders ALTER COLUMN payment_method SET DEFAULT 'Online payment';
ALTER TABLE public.orders DROP CONSTRAINT orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method = 'Online payment');
ALTER TABLE public.orders ADD COLUMN payment_status text NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded'));
COMMENT ON COLUMN public.orders.payment_status IS 'Online payments are not connected yet; new orders remain Pending until a payment integration is added.';