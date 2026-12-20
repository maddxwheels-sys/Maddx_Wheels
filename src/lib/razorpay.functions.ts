import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { calculateOrderTotals, isProfileComplete } from "@/lib/commerce";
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
// Sorted by car_id for a stable lock order (avoids DB deadlocks).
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
  return result.sort((a, b) => (a.car_id < b.car_id ? -1 : a.car_id > b.car_id ? 1 : 0));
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
  let subtotalInr = 0;

  for (const item of items) {
    const car = carMap.get(item.car_id);
    if (!car) throw new Error("A car in your cart is no longer available");
    if (car.stock === "Sold out" || car.quantity <= 0) {
      throw new Error(`${car.name} is sold out`);
    }
    if (item.quantity > car.quantity) {
      throw new Error(`Only ${car.quantity} left for ${car.name}`);
    }
    subtotalInr += Number(car.price) * item.quantity;
  }

  const { total } = calculateOrderTotals(subtotalInr, items.length);
  return Math.round(total * 100);
}

async function getAuthoritativeNowMs(): Promise<number> {
  const supabaseUrl = (
    process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"]
  )?.replace(/\/+$/, "");
  const supabaseKey =
    process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!supabaseUrl || !supabaseKey) return Date.now();
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
      method: "GET",
      headers: { apikey: supabaseKey },
      signal: AbortSignal.timeout(5000),
    });
    const dateHeader = res.headers.get("date");
    const parsed = dateHeader ? Date.parse(dateHeader) : NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  } catch {
    return Date.now();
  }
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
    let order: Awaited<ReturnType<typeof createRazorpayOrder>>;
    try {
      order = await createRazorpayOrder(
        amountPaise,
        `maddx_${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`,
      );
    } catch (error) {
      console.error("Failed to create Razorpay order:", error);
      if (error instanceof Error && error.message.includes("Missing RAZORPAY_")) {
        throw new Error("Razorpay keys are not configured on the server.");
      }
      throw new Error("Payment provider error");
    }

    // The order is only usable once its pending row (authoritative items/amount) exists.
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // Best-effort hygiene: drop consumed/expired pending rows so the table
      // doesn't grow forever (30-min expiry is enforced in the RPC/verify).
      try {
        const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        await supabaseAdmin.from("pending_checkouts").delete().not("consumed_at", "is", null);
        await supabaseAdmin.from("pending_checkouts").delete().lt("created_at", cutoff);
      } catch {
        // Cleanup failure must never block a checkout.
      }
      const { error: pendingError } = await supabaseAdmin.from("pending_checkouts").insert({
        razorpay_order_id: order.orderId,
        user_id: context.userId,
        items,
        amount_paise: amountPaise,
      });
      if (pendingError) {
        console.error("Failed to store pending checkout:", pendingError);
        if (pendingError.message.includes("pending_checkouts")) {
          throw new Error("Database migration 0008_security_hardening.sql has not been applied.");
        }
        throw new Error("Payment provider error");
      }
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === "Payment provider error" ||
          error.message.startsWith("Database migration"))
      )
        throw error;
      if (error instanceof Error && error.message.includes("SUPABASE_SERVICE_ROLE_KEY")) {
        throw new Error("Server is missing SUPABASE_SERVICE_ROLE_KEY.");
      }
      console.error("Failed to store pending checkout:", error);
      throw new Error("Payment provider error");
    }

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

    const { verifyRazorpaySignature, fetchRazorpayPaymentCaptured } =
      await import("./razorpay.server");
    let valid: boolean;
    try {
      valid = await verifyRazorpaySignature(
        data.razorpay_order_id,
        data.razorpay_payment_id,
        data.razorpay_signature,
      );
    } catch (error) {
      console.error("Failed to verify Razorpay signature:", error);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    if (!valid) {
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    // Profile must be complete before any Razorpay payment fetch/capture.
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

    // Load + validate the pending checkout BEFORE any amount recompute or
    // capture: the pending row (created server-side at checkout-create) is
    // authoritative for user/items/amount, and an already-consumed pending
    // returns its existing order without re-validating stock/prices.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const existingOrderForUser = async () => {
      const { data: existing } = await supabaseAdmin
        .from("orders")
        .select("id, order_number")
        .eq("razorpay_payment_id", data.razorpay_payment_id)
        .eq("user_id", context.userId)
        .maybeSingle();
      return existing;
    };

    const { data: pending, error: pendingError } = await supabaseAdmin
      .from("pending_checkouts")
      .select("*")
      .eq("razorpay_order_id", data.razorpay_order_id)
      .maybeSingle();

    if (pendingError) {
      console.error("Failed to load pending checkout:", pendingError);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    if (!pending) {
      // No pending row = no new order. Only this user's already-placed
      // order for this payment can be returned (idempotent retry).
      const existingOrder = await existingOrderForUser();
      if (existingOrder) {
        return {
          ok: true as const,
          orderId: existingOrder.id,
          orderNumber: existingOrder.order_number,
        };
      }
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    if (pending.user_id !== context.userId) {
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    // Already-consumed pending = this payment was placed (sequential retry
    // or the webhook beat us). Return the existing order; do not re-run
    // stock/price recomputation (the first order may have sold the car out).
    if (pending.consumed_at !== null) {
      const existingOrder = await existingOrderForUser();
      if (existingOrder) {
        return {
          ok: true as const,
          orderId: existingOrder.id,
          orderNumber: existingOrder.order_number,
        };
      }
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    const pendingCreatedAtMs = new Date(pending.created_at).getTime();
    if (!Number.isFinite(pendingCreatedAtMs)) {
      console.error("Pending checkout has invalid created_at:", {
        razorpay_order_id: data.razorpay_order_id,
      });
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }
    let pendingAgeMs = Date.now() - pendingCreatedAtMs;
    if (pendingAgeMs > 30 * 60 * 1000 || pendingAgeMs < -5 * 60 * 1000) {
      // Local clock skew can differ from Postgres now(); check Supabase's UTC Date header
      // before rejecting (place_paid_order also enforces the 30-min window atomically in DB).
      pendingAgeMs = (await getAuthoritativeNowMs()) - pendingCreatedAtMs;
    }
    if (!Number.isFinite(pendingAgeMs) || pendingAgeMs > 30 * 60 * 1000) {
      console.error("Pending checkout expired:", {
        razorpay_order_id: data.razorpay_order_id,
        pendingAgeMs,
      });
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    // Expected amount is bound to the pending row created at checkout-create,
    // not to client-supplied items. The RPC re-asserts the total under lock.
    const expectedPaise = Number(pending.amount_paise);

    let payment: RazorpayPayment;
    try {
      payment = await fetchRazorpayPaymentCaptured(
        data.razorpay_payment_id,
        expectedPaise,
        data.razorpay_order_id,
      );
    } catch (error) {
      console.error("Failed to fetch/capture Razorpay payment for verification:", error);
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

    // Authoritative items come from the pending row, not the client payload.
    const pendingItems = pending.items as unknown as CartItem[];
    if (
      !Array.isArray(pendingItems) ||
      pendingItems.length === 0 ||
      !pendingItems.every(
        (item) =>
          item &&
          typeof item === "object" &&
          typeof item.car_id === "string" &&
          Number.isInteger(item.quantity),
      )
    ) {
      console.error("Pending checkout has invalid items:", {
        razorpay_order_id: data.razorpay_order_id,
      });
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }
    let authoritativeItems: CartItem[];
    try {
      authoritativeItems = aggregateItems(pendingItems);
    } catch (error) {
      console.error("Pending checkout items failed validation:", error);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }

    const { data: orderId, error } = await supabaseAdmin.rpc("place_paid_order", {
      items: authoritativeItems,
      p_razorpay_order_id: data.razorpay_order_id,
      p_razorpay_payment_id: data.razorpay_payment_id,
      p_user_id: pending.user_id,
      p_expected_paise: pending.amount_paise,
    });

    if (error) {
      // Concurrent loser (webhook or parallel verify placed the order first):
      // return the existing order instead of stranding a paid customer.
      const existingOrder = await existingOrderForUser();
      if (existingOrder) {
        return {
          ok: true as const,
          orderId: existingOrder.id,
          orderNumber: existingOrder.order_number,
        };
      }
      console.error("place_paid_order failed:", error);
      throw new Error("Payment verification failed. Contact support if any amount was deducted.");
    }
    const { data: orderRow } = await supabaseAdmin
      .from("orders")
      .select(
        "order_number, created_at, total, payment_status, razorpay_payment_id, full_name, phone, address, city, state, postal_code",
      )
      .eq("id", orderId)
      .maybeSingle();

    if (orderRow) {
      try {
        const { data: orderItems } = await supabaseAdmin
          .from("order_items")
          .select("car_name, image_url, unit_price, quantity")
          .eq("order_id", orderId);

        const { sendOrderConfirmationEmails } = await import("./email.server");
        await sendOrderConfirmationEmails({
          orderNumber: orderRow.order_number,
          createdAt: orderRow.created_at,
          total: Number(orderRow.total),
          paymentStatus: orderRow.payment_status,
          razorpayPaymentId: orderRow.razorpay_payment_id ?? data.razorpay_payment_id,
          customerName: orderRow.full_name,
          customerEmail: profile.email ?? "",
          phone: orderRow.phone,
          address: orderRow.address,
          city: orderRow.city,
          state: orderRow.state,
          postalCode: orderRow.postal_code,
          items: (orderItems ?? []).map((item) => ({
            car_name: item.car_name,
            image_url: item.image_url,
            unit_price: Number(item.unit_price),
            quantity: item.quantity,
          })),
        });
      } catch (emailError) {
        console.error("Failed to send order confirmation emails:", emailError);
      }
    }

    return { ok: true as const, orderId, orderNumber: orderRow?.order_number ?? null };
  });
