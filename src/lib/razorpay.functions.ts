import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { isProfileComplete } from "@/lib/commerce";
import type { RazorpayPayment } from "./razorpay.server";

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

type CartItem = { car_id: string; quantity: number };

// Merge duplicate car_id entries so stock/total checks see the real quantity.
function aggregateItems(items: CartItem[]): CartItem[] {
  const merged = new Map<string, number>();
  for (const item of items) {
    merged.set(item.car_id, (merged.get(item.car_id) ?? 0) + item.quantity);
  }
  const result = [...merged.entries()].map(([car_id, quantity]) => ({ car_id, quantity }));
  for (const item of result) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
      throw new Error("Invalid quantity for an item in your cart.");
    }
  }
  return result;
}

// Recompute the expected total (in paise) from current DB car rows.
async function computeExpectedTotalPaise(
  supabase: SupabaseClient<Database>,
  items: CartItem[],
): Promise<number> {
  const carIds = items.map((item) => item.car_id);
  const { data: cars, error: carsError } = await supabase
    .from("cars")
    .select("id, name, price, stock, quantity")
    .in("id", carIds);

  if (carsError) {
    console.error("Failed to load cars for checkout:", carsError);
    throw new Error("Could not verify your cart. Please try again.");
  }

  const carMap = new Map((cars ?? []).map((c) => [c.id, c]));
  let totalInr = 0;

  for (const item of items) {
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

  return Math.round(totalInr * 100);
}

export const createCheckoutOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => cartItemsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const items = aggregateItems(data.items);

    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load profile for checkout:", profileError);
      throw new Error("Could not load your profile. Please try again.");
    }
    if (!profile || !isProfileComplete(profile)) {
      return { ok: false as const, code: "INCOMPLETE_PROFILE" as const };
    }

    const amountPaise = await computeExpectedTotalPaise(context.supabase, items);
    if (amountPaise < 100) {
      throw new Error("Order total must be at least ₹1 to pay online.");
    }

    const { createRazorpayOrder } = await import("./razorpay.server");
    const order = await createRazorpayOrder(amountPaise, `maddx_${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`);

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
    const items = aggregateItems(data.items);

    const { verifyRazorpaySignature, fetchRazorpayPayment, captureRazorpayPayment } =
      await import("./razorpay.server");
    const valid = await verifyRazorpaySignature(
      data.razorpay_order_id,
      data.razorpay_payment_id,
      data.razorpay_signature,
    );

    if (!valid) {
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    // Never trust client-supplied items/prices: recompute from DB, then
    // confirm Razorpay actually captured the expected amount for this order.
    const expectedPaise = await computeExpectedTotalPaise(context.supabase, items);

    let payment: RazorpayPayment;
    try {
      payment = await fetchRazorpayPayment(data.razorpay_payment_id);
      // Some flows are only authorized at handler time (auto-capture delayed):
      // capture the exact expected amount, then re-fetch and require captured.
      if (payment.status === "authorized" && payment.order_id === data.razorpay_order_id) {
        await captureRazorpayPayment(data.razorpay_payment_id, expectedPaise);
        payment = await fetchRazorpayPayment(data.razorpay_payment_id);
      }
    } catch (error) {
      console.error("Failed to fetch Razorpay payment for verification:", error);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    if (
      Number(payment.amount) !== expectedPaise ||
      payment.currency !== "INR" ||
      payment.status !== "captured" ||
      payment.order_id !== data.razorpay_order_id
    ) {
      console.error("Razorpay payment mismatch:", {
        expectedPaise,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        paymentOrderId: payment.order_id,
        razorpay_order_id: data.razorpay_order_id,
        razorpay_payment_id: data.razorpay_payment_id,
      });
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    const { data: profile, error: profileError } = await context.supabase
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load profile for payment verification:", profileError);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }
    if (!profile || !isProfileComplete(profile)) {
      throw new Error("Complete your profile before placing this order.");
    }

    const { data: orderId, error } = await context.supabase.rpc("place_paid_order", {
      items,
      p_razorpay_order_id: data.razorpay_order_id,
      p_razorpay_payment_id: data.razorpay_payment_id,
    });

    if (error) {
      console.error("place_paid_order failed:", error);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }
    return { ok: true as const, orderId };
  });
