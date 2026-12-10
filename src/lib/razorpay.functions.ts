import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isProfileComplete } from "@/lib/commerce";

const cartItemsSchema = z.object({
  items: z
    .array(
      z.object({
        car_id: z.string().uuid(),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(20),
});

const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
  items: cartItemsSchema.shape.items,
});

export const createCheckoutOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => cartItemsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);
    if (!profile || !isProfileComplete(profile)) {
      return { ok: false as const, code: "INCOMPLETE_PROFILE" as const };
    }

    const carIds = data.items.map((item) => item.car_id);
    const { data: cars, error: carsError } = await context.supabase
      .from("cars")
      .select("id, name, price, stock, quantity")
      .in("id", carIds);

    if (carsError) throw new Error(carsError.message);

    const carMap = new Map((cars ?? []).map((c) => [c.id, c]));
    let totalInr = 0;

    for (const item of data.items) {
      const car = carMap.get(item.car_id);
      if (!car) throw new Error("A car in your cart is no longer available");
      if (car.stock === "Sold out" || car.quantity <= 0) {
        throw new Error(`${car.name} is sold out`);
      }
      if (item.quantity > car.quantity) {
        throw new Error(`Only ${car.quantity} left for ${car.name}`);
      }
      totalInr += Number(car.price) * item.quantity;
    }

    const amountPaise = Math.round(totalInr * 100);
    if (amountPaise < 100) {
      throw new Error("Order total must be at least ₹1 to pay online.");
    }

    const { createRazorpayOrder } = await import("./razorpay.server");
    const order = await createRazorpayOrder(amountPaise, `maddx_${Date.now()}`);

    return {
      ok: true as const,
      ...order,
      prefill: {
        name: profile.full_name ?? "",
        email: profile.email ?? "",
        contact: profile.phone ?? "",
      },
    };
  });

export const verifyCheckoutPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => verifyPaymentSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { verifyRazorpaySignature } = await import("./razorpay.server");
    const valid = await verifyRazorpaySignature(
      data.razorpay_order_id,
      data.razorpay_payment_id,
      data.razorpay_signature,
    );

    if (!valid) {
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    const { data: orderId, error } = await context.supabase.rpc("place_paid_order", {
      items: data.items,
      p_razorpay_order_id: data.razorpay_order_id,
      p_razorpay_payment_id: data.razorpay_payment_id,
    });

    if (error) throw new Error(error.message);
    return { ok: true as const, orderId };
  });
