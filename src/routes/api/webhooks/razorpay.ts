import { createFileRoute } from "@tanstack/react-router";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function stringField(record: JsonRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// Mirrors verifyRazorpaySignature in src/lib/razorpay.server.ts.
async function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  signature: string,
): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}

export const Route = createFileRoute("/api/webhooks/razorpay")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const secret = process.env["RAZORPAY_WEBHOOK_SECRET"]?.trim();
          if (!secret) {
            console.error("Razorpay webhook secret is not configured");
            return Response.json({ error: "Webhook not configured" }, { status: 500 });
          }

          const rawBody = await request.text();
          const signature = request.headers.get("x-razorpay-signature") ?? "";
          const valid = await verifyWebhookSignature(secret, rawBody, signature);
          if (!valid) {
            return Response.json({ error: "Invalid signature" }, { status: 400 });
          }

          const body: unknown = JSON.parse(rawBody);
          if (!isRecord(body)) {
            return Response.json({ ok: true, ignored: true });
          }

          const event = stringField(body, "event");
          if (event !== "payment.captured" && event !== "order.paid") {
            return Response.json({ ok: true, ignored: true });
          }

          const payload = isRecord(body["payload"]) ? body["payload"] : {};
          const paymentEntity = payload["payment"];
          const payment =
            isRecord(paymentEntity) && isRecord(paymentEntity["entity"])
              ? paymentEntity["entity"]
              : undefined;
          const orderEntity = payload["order"];
          const order =
            isRecord(orderEntity) && isRecord(orderEntity["entity"])
              ? orderEntity["entity"]
              : undefined;

          const paymentId = payment ? stringField(payment, "id") : undefined;
          const razorpayOrderId =
            (payment ? stringField(payment, "order_id") : undefined) ??
            (order ? stringField(order, "id") : undefined);

          if (!payment || !paymentId || !razorpayOrderId) {
            console.error("Razorpay webhook missing payment entity:", {
              event,
              paymentId,
              razorpayOrderId,
            });
            return Response.json({ ok: true, ignored: true });
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

          const { data: pending, error: pendingError } = await supabaseAdmin
            .from("pending_checkouts")
            .select("razorpay_order_id, user_id, items, amount_paise, consumed_at")
            .eq("razorpay_order_id", razorpayOrderId)
            .maybeSingle();

          if (pendingError) {
            console.error("Failed to load pending checkout for Razorpay webhook:", pendingError);
            return Response.json({ error: "Internal error" }, { status: 500 });
          }

          if (!pending || pending.consumed_at) {
            return Response.json({ ok: true, ignored: true });
          }

          const amount = payment["amount"];
          const currency = stringField(payment, "currency");
          const status = stringField(payment, "status");
          if (amount !== pending.amount_paise || currency !== "INR" || status !== "captured") {
            console.error("Razorpay webhook payment mismatch:", {
              event,
              razorpay_payment_id: paymentId,
              razorpay_order_id: pending.razorpay_order_id,
              expectedPaise: pending.amount_paise,
              amount,
              currency,
              status,
            });
            return Response.json({ ok: true, ignored: true });
          }

          const { data: orderId, error: rpcError } = await supabaseAdmin.rpc("place_paid_order", {
            items: pending.items,
            p_razorpay_order_id: pending.razorpay_order_id,
            p_razorpay_payment_id: paymentId,
            p_user_id: pending.user_id,
            p_expected_paise: pending.amount_paise,
          });

          if (rpcError) {
            // Concurrent loser: if the order now exists, ack (200) instead of
            // provoking pointless Razorpay retries.
            const { data: existingOrder } = await supabaseAdmin
              .from("orders")
              .select("id")
              .eq("razorpay_payment_id", paymentId)
              .eq("user_id", pending.user_id)
              .maybeSingle();
            if (existingOrder) {
              return Response.json({ ok: true, orderId: existingOrder.id });
            }
            console.error("place_paid_order failed for Razorpay webhook:", rpcError);
            return Response.json({ error: "Internal error" }, { status: 500 });
          }

          return Response.json({ ok: true, orderId });
        } catch (error) {
          console.error("Razorpay webhook handler failed:", error);
          return Response.json({ error: "Internal error" }, { status: 500 });
        }
      },
    },
  },
});
