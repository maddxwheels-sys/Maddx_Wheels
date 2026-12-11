import "@tanstack/react-start/server-only";

function getRazorpayCredentials() {
  const keyId = process.env["RAZORPAY_KEY_ID"]?.trim();
  const keySecret = process.env["RAZORPAY_KEY_SECRET"]?.trim();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay is not configured. Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET.");
  }
  return { keyId, keySecret };
}

export async function createRazorpayOrder(amountPaise: number, receipt: string) {
  let keyId: string;
  let response: Response;
  try {
    const credentials = getRazorpayCredentials();
    keyId = credentials.keyId;
    const auth = btoa(`${credentials.keyId}:${credentials.keySecret}`);
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    console.error("Razorpay order creation request failed:", error);
    if (error instanceof Error && error.message.includes("Missing RAZORPAY_")) {
      throw error;
    }
    throw new Error("Payment provider error");
  }

  if (!response.ok) {
    const errText = await response.text();
    console.error(`Razorpay order creation failed (${response.status}): ${errText.slice(0, 500)}`);
    throw new Error("Payment provider error");
  }

  let order: { id: string; amount: number; currency: string };
  try {
    order = (await response.json()) as { id: string; amount: number; currency: string };
  } catch (error) {
    console.error("Razorpay order creation returned invalid JSON:", error);
    throw new Error("Payment provider error");
  }

  if (
    !order ||
    typeof order !== "object" ||
    typeof order.id !== "string" ||
    !order.id ||
    typeof order.amount !== "number" ||
    !Number.isFinite(order.amount) ||
    order.amount !== amountPaise ||
    typeof order.currency !== "string" ||
    order.currency !== "INR"
  ) {
    console.error("Razorpay order creation returned invalid fields:", {
      idType: typeof order?.id,
      amount: order?.amount,
      currency: order?.currency,
    });
    throw new Error("Payment provider error");
  }

  return {
    keyId,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
  };
}

export type RazorpayPayment = {
  amount: number | string;
  currency: string;
  status: string;
  order_id: string;
};

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  let response: Response;
  try {
    const { keyId, keySecret } = getRazorpayCredentials();
    const auth = btoa(`${keyId}:${keySecret}`);
    response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: "GET",
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch (error) {
    console.error("Razorpay payment fetch request failed:", error);
    throw new Error("Payment provider error");
  }

  if (!response.ok) {
    const errText = await response.text();
    console.error(`Razorpay payment fetch failed (${response.status}): ${errText.slice(0, 500)}`);
    throw new Error("Payment provider error");
  }

  let payment: RazorpayPayment;
  try {
    payment = (await response.json()) as RazorpayPayment;
  } catch (error) {
    console.error("Razorpay payment fetch returned invalid JSON:", error);
    throw new Error("Payment provider error");
  }

  const amountValid =
    (typeof payment?.amount === "number" && Number.isFinite(payment.amount)) ||
    (typeof payment?.amount === "string" && /^\d+$/.test(payment.amount));
  if (
    !payment ||
    typeof payment !== "object" ||
    !amountValid ||
    typeof payment.currency !== "string" ||
    !payment.currency ||
    typeof payment.status !== "string" ||
    !payment.status ||
    typeof payment.order_id !== "string" ||
    !payment.order_id
  ) {
    console.error("Razorpay payment fetch returned invalid fields:", {
      status: payment?.status,
      currency: payment?.currency,
      amountType: typeof payment?.amount,
    });
    throw new Error("Payment provider error");
  }

  return {
    amount: Number(payment.amount),
    currency: payment.currency,
    status: payment.status,
    order_id: payment.order_id,
  };
}

export async function captureRazorpayPayment(
  paymentId: string,
  amountPaise: number,
): Promise<RazorpayPayment> {
  let response: Response;
  try {
    const { keyId, keySecret } = getRazorpayCredentials();
    const auth = btoa(`${keyId}:${keySecret}`);
    response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/capture`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amountPaise, currency: "INR" }),
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch (error) {
    console.error("Razorpay payment capture request failed:", error);
    throw new Error("Payment provider error");
  }

  if (!response.ok) {
    const errText = await response.text();
    console.error(`Razorpay payment capture failed (${response.status}): ${errText.slice(0, 500)}`);
    throw new Error("Payment provider error");
  }

  let payment: RazorpayPayment;
  try {
    payment = (await response.json()) as RazorpayPayment;
  } catch (error) {
    console.error("Razorpay payment capture returned invalid JSON:", error);
    throw new Error("Payment provider error");
  }

  const amountValid =
    (typeof payment?.amount === "number" && Number.isFinite(payment.amount)) ||
    (typeof payment?.amount === "string" && /^\d+$/.test(payment.amount));
  if (
    !payment ||
    typeof payment !== "object" ||
    !amountValid ||
    typeof payment.currency !== "string" ||
    !payment.currency ||
    typeof payment.status !== "string" ||
    !payment.status ||
    typeof payment.order_id !== "string" ||
    !payment.order_id
  ) {
    console.error("Razorpay payment capture returned invalid fields:", {
      status: payment?.status,
      currency: payment?.currency,
      amountType: typeof payment?.amount,
    });
    throw new Error("Payment provider error");
  }

  return {
    amount: Number(payment.amount),
    currency: payment.currency,
    status: payment.status,
    order_id: payment.order_id,
  };
}

// Capture only after the authorized amount/order/currency match expectations,
// then poll until Razorpay reports the payment as captured.
export async function fetchRazorpayPaymentCaptured(
  paymentId: string,
  expectedPaise: number,
  expectedOrderId: string,
): Promise<RazorpayPayment> {
  let payment = await fetchRazorpayPayment(paymentId);

  if (payment.status === "authorized") {
    if (
      Number(payment.amount) !== expectedPaise ||
      payment.currency !== "INR" ||
      payment.order_id !== expectedOrderId
    ) {
      console.error("Authorized Razorpay payment mismatch, not capturing:", {
        expectedPaise,
        amount: payment.amount,
        currency: payment.currency,
        paymentOrderId: payment.order_id,
        expectedOrderId,
      });
      throw new Error("Payment provider error");
    }
    await captureRazorpayPayment(paymentId, Number(payment.amount));
  }

  let attempts = 0;
  while (payment.status !== "captured" && attempts < 3) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    payment = await fetchRazorpayPayment(paymentId);
    attempts += 1;
  }

  return payment;
}

export async function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
): Promise<boolean> {
  const { keySecret } = getRazorpayCredentials();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keySecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${orderId}|${paymentId}`));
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
