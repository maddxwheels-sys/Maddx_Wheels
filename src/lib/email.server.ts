import "@tanstack/react-start/server-only";
import { ADMIN_EMAIL, getOrderPriceBreakdown } from "@/lib/commerce";
import { formatINR } from "@/lib/format";

export type OrderEmailItem = {
  car_name: string;
  image_url: string | null;
  unit_price: number;
  quantity: number;
};

export type OrderEmailPayload = {
  orderNumber: number;
  createdAt: string;
  total: number;
  paymentStatus: string;
  razorpayPaymentId: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  items: OrderEmailItem[];
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildOrderEmailHtml(order: OrderEmailPayload, recipient: "customer" | "admin"): string {
  const isAdmin = recipient === "admin";
  const heading = isAdmin
    ? `New paid order #${order.orderNumber}`
    : `Order #${order.orderNumber} confirmed!`;
  const intro = isAdmin
    ? `${escapeHtml(order.customerName)} has placed and paid for a new order. Pack the items shown below.`
    : `Thank you for shopping with Maddx Wheels Chennai! Your payment has been verified and your order is confirmed.`;
  const ctaUrl = isAdmin ? "https://maddxwheels.in/admin" : "https://maddxwheels.in/account?tab=orders";
  const ctaLabel = isAdmin ? "Open Admin Dashboard" : "Track My Order";
  const dateStr = escapeHtml(new Date(order.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }));
  const { subtotal, shipping, total } = getOrderPriceBreakdown({
    total: order.total,
    items: order.items,
  });
  const shippingRowsHtml =
    shipping > 0
      ? `
                <tr>
                  <td colspan="2" style="padding:12px 0 4px;font-size:13px;color:#4b5563;">
                    Subtotal
                  </td>
                  <td style="padding:12px 0 4px;text-align:right;font-size:13px;color:#111827;white-space:nowrap;">
                    ${escapeHtml(formatINR(subtotal))}
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding:4px 0 8px;font-size:13px;color:#4b5563;">
                    Shipping
                  </td>
                  <td style="padding:4px 0 8px;text-align:right;font-size:13px;color:#111827;white-space:nowrap;">
                    ${escapeHtml(formatINR(shipping))}
                  </td>
                </tr>`
      : "";

  const itemsHtml = order.items
    .map((item) => {
      const safeName = escapeHtml(item.car_name);
      const lineTotal = formatINR(item.unit_price * item.quantity);
      const unitLine = `${formatINR(item.unit_price)} × ${item.quantity}`;
      const imgHtml =
        item.image_url && /^https?:\/\//i.test(item.image_url)
          ? `<img src="${escapeHtml(item.image_url)}" alt="${safeName}" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:8px;object-fit:cover;border:1px solid #e5e7eb;" />`
          : `<div style="width:64px;height:64px;border-radius:8px;background:#f3f4f6;color:#9ca3af;font-size:10px;line-height:64px;text-align:center;">No photo</div>`;

      return `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;width:72px;vertical-align:middle;">
            ${imgHtml}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #e5e7eb;vertical-align:middle;">
            <div style="font-size:14px;font-weight:600;color:#111827;line-height:1.3;">${safeName}</div>
            <div style="font-size:12px;color:#6b7280;margin-top:4px;">${escapeHtml(unitLine)}</div>
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;text-align:right;vertical-align:middle;font-size:14px;font-weight:600;color:#111827;white-space:nowrap;">
            ${escapeHtml(lineTotal)}
          </td>
        </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f4f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">
          <!-- Header -->
          <tr>
            <td style="background-color:#141210;padding:24px 20px;text-align:center;">
              <div style="font-size:24px;font-weight:800;letter-spacing:1px;color:#ffffff;">
                MADDX<span style="color:#e11d48;">WHEELS</span>
              </div>
              <div style="font-size:11px;letter-spacing:2px;color:#a8a29e;text-transform:uppercase;margin-top:4px;">
                Chennai · Hot Wheels, Die-cast &amp; RC Cars
              </div>
            </td>
          </tr>

          <!-- Intro -->
          <tr>
            <td style="padding:24px 20px 8px;">
              <h1 style="margin:0;font-size:22px;color:#111827;line-height:1.3;">${escapeHtml(heading)}</h1>
              <p style="margin:10px 0 0;font-size:14px;color:#4b5563;line-height:1.6;">${intro}</p>
            </td>
          </tr>

          <!-- Order Meta -->
          <tr>
            <td style="padding:16px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f9fafb;border-radius:12px;border:1px solid #e5e7eb;">
                <tr>
                  <td style="padding:14px 16px;font-size:13px;color:#374151;line-height:1.6;">
                    <div><strong>Order Number:</strong> #${order.orderNumber}</div>
                    <div><strong>Date:</strong> ${dateStr}</div>
                    <div><strong>Payment Status:</strong> ${escapeHtml(order.paymentStatus)} (Razorpay)</div>
                    <div style="word-break:break-all;"><strong>Payment ID:</strong> <span style="font-family:monospace;">${escapeHtml(order.razorpayPaymentId)}</span></div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Items -->
          <tr>
            <td style="padding:8px 20px;">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#6b7280;margin-bottom:4px;">
                Ordered Items
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                ${itemsHtml}
                ${shippingRowsHtml}
                <tr>
                  <td colspan="2" style="padding:12px 0 4px;border-top:2px solid #111827;font-size:15px;font-weight:700;color:#111827;">
                    Grand Total
                  </td>
                  <td style="padding:12px 0 4px;border-top:2px solid #111827;text-align:right;font-size:20px;font-weight:800;color:#e11d48;white-space:nowrap;">
                    ${escapeHtml(formatINR(total))}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Shipping Details -->
          <tr>
            <td style="padding:16px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f9fafb;border-radius:12px;border:1px solid #e5e7eb;">
                <tr>
                  <td style="padding:14px 16px;font-size:13px;color:#374151;line-height:1.6;">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#6b7280;margin-bottom:6px;">
                      Delivery Address
                    </div>
                    <div style="font-weight:600;color:#111827;">${escapeHtml(order.customerName)}</div>
                    <div>${escapeHtml(order.phone)} · ${escapeHtml(order.customerEmail)}</div>
                    <div style="margin-top:4px;">
                      ${escapeHtml(order.address)}<br />
                      ${escapeHtml(order.city)}, ${escapeHtml(order.state)} — ${escapeHtml(order.postalCode)}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CTA -->
          <tr>
            <td style="padding:12px 20px 28px;text-align:center;">
              <a href="${ctaUrl}" style="display:inline-block;background-color:#e11d48;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:999px;">
                ${ctaLabel}
              </a>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f9fafb;border-top:1px solid #e5e7eb;padding:16px 20px;text-align:center;font-size:12px;color:#6b7280;line-height:1.5;">
              Need help? WhatsApp us at <strong style="color:#111827;">+91 75388 14239</strong><br />
              © ${new Date().getFullYear()} Maddx Wheels Chennai · @maddx_wheels_chennai
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaZoho(
  apiKey: string,
  fromAddress: string,
  toAddress: string,
  toName: string,
  subject: string,
  htmlbody: string,
): Promise<void> {
  const token = apiKey.replace(/^Zoho-enczapikey\s+/i, "").trim();
  const response = await fetch("https://cpaas.zoho.in/v1.1/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Zoho-enczapikey ${token}`,
    },
    body: JSON.stringify({
      from: { address: fromAddress, name: "Maddx Wheels" },
      to: [{ email_address: { address: toAddress, name: toName } }],
      subject,
      htmlbody,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Zoho email failed (${response.status}): ${errText.slice(0, 300)}`);
  }
}

export async function sendOrderConfirmationEmails(order: OrderEmailPayload): Promise<void> {
  const apiKey = process.env["ZOHO_EMAIL_API_KEY"]?.trim();
  if (!apiKey) {
    console.warn("ZOHO_EMAIL_API_KEY is not configured; skipping order confirmation emails.");
    return;
  }

  const fromAddress = process.env["ORDER_EMAIL_FROM"]?.trim() || "updates@maddxwheels.in";
  const tasks: Promise<void>[] = [];

  if (order.customerEmail) {
    tasks.push(
      sendViaZoho(
        apiKey,
        fromAddress,
        order.customerEmail,
        order.customerName || "Customer",
        `Order #${order.orderNumber} Confirmed — Maddx Wheels`,
        buildOrderEmailHtml(order, "customer"),
      ),
    );
  }

  tasks.push(
    sendViaZoho(
      apiKey,
      fromAddress,
      ADMIN_EMAIL,
      "Maddx Wheels",
      `New Paid Order #${order.orderNumber} (${formatINR(order.total)}) — Maddx Wheels`,
      buildOrderEmailHtml(order, "admin"),
    ),
  );

  const results = await Promise.allSettled(tasks);
  for (const res of results) {
    if (res.status === "rejected") {
      console.error("Order email send error:", res.reason);
    }
  }
}
