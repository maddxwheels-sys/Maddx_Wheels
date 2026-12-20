import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { useCart } from "@/components/CartProvider";
import { useConfirm } from "@/components/ConfirmDialog";
import { sessionQuery } from "@/lib/commerce";
import { supabase } from "@/integrations/supabase/client";
import { createCheckoutOrder, verifyCheckoutPayment } from "@/lib/razorpay.functions";
import { fetchCarsByIds } from "@/lib/shop";
import { formatINR } from "@/lib/format";

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: string, cb: (res: { error?: { description?: string } }) => void) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadRazorpayScript(): Promise<void> {
  if (typeof window !== "undefined" && window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script: HTMLScriptElement | null = null;
    let existing: HTMLScriptElement | null = null;
    const timeout = setTimeout(() => {
      (script ?? existing)?.remove();
      reject(new Error("Could not load Razorpay checkout."));
    }, 10000);
    existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      if (window.Razorpay) {
        clearTimeout(timeout);
        resolve();
        return;
      }
      existing.addEventListener(
        "load",
        () => {
          clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
      existing.addEventListener(
        "error",
        () => {
          clearTimeout(timeout);
          existing?.remove();
          reject(new Error("Could not load Razorpay checkout."));
        },
        { once: true },
      );
      return;
    }
    script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timeout);
      script?.remove();
      reject(new Error("Could not load Razorpay checkout."));
    };
    document.body.appendChild(script);
  });
}

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "Your cart — Maddx Wheels" },
      {
        name: "description",
        content: "Review your Maddx Wheels cars and place your online-payment order.",
      },
      { property: "og:title", content: "Your Maddx Wheels cart" },
      { property: "og:description", content: "Review your selected die-cast and RC cars." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CartPage,
});

function CartPage() {
  const cart = useCart();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  // Reconcile against ONLY the cars in the cart (not the whole catalog).
  const cartCarIds = cart.lines
    .map((l) => l.car_id)
    .sort()
    .join(",");
  const cars = useQuery({
    queryKey: ["cart-cars", cartCarIds],
    queryFn: () => fetchCarsByIds(cartCarIds ? cartCarIds.split(",") : []),
    enabled: cart.loaded,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const verifyBusyRef = useRef(false);
  const reconciledAtRef = useRef<number | null>(null);
  const carsById = new Map((cars.data ?? []).map((car) => [car.id, car] as const));

  useEffect(() => {
    if (!cart.loaded || !cars.data) return;
    if (reconciledAtRef.current === cars.dataUpdatedAt) return;
    reconciledAtRef.current = cars.dataUpdatedAt;
    cart.reconcile(cars.data);
  }, [cart.loaded, cars.data, cars.dataUpdatedAt, cart]);

  async function checkout() {
    if (busyRef.current) return;
    if (!user) {
      await navigate({ to: "/account", search: { next: "cart" } });
      return;
    }
    // Reconcile against fresh car data FIRST, then snapshot items from the result.
    const lines = cars.data ? cart.reconcile(cars.data) : cart.lines;
    if (lines.length === 0) {
      setError("Your cart is empty.");
      return;
    }
    const items = lines.map((line) => ({ car_id: line.car_id, quantity: line.quantity }));
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const finishBusy = () => {
      busyRef.current = false;
      setBusy(false);
    };
    try {
      let orderRes: Awaited<ReturnType<typeof createCheckoutOrder>>;
      try {
        orderRes = await createCheckoutOrder({ data: { items } });
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (!/unauthorized|invalid token/i.test(message)) throw err;
        // Refresh once in case the cached access token just expired or rotated.
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (!refreshed.session) throw err;
        qc.setQueryData(["auth-session"], refreshed.session);
        orderRes = await createCheckoutOrder({ data: { items } });
      }
      if (!orderRes.ok) {
        finishBusy();
        // Explain WHY (incomplete delivery profile) instead of a silent bounce.
        try {
          sessionStorage.setItem("maddx-profile-incomplete", "1");
        } catch {
          // Navigation below still lands on the profile form.
        }
        setError("Please save your delivery details first — then return to checkout.");
        await navigate({ to: "/account", search: { next: "cart", tab: "profile" } });
        return;
      }

      await loadRazorpayScript();
      if (!window.Razorpay) throw new Error("Razorpay checkout failed to initialize.");

      const rzp = new window.Razorpay({
        key: orderRes.keyId,
        amount: orderRes.amount,
        currency: orderRes.currency,
        order_id: orderRes.orderId,
        name: "Maddx Wheels",
        description: "Hot Wheels, Die-cast & RC Cars (incl. ₹200 shipping)",
        prefill: orderRes.prefill,
        theme: { color: "#e11d48" },
        modal: {
          ondismiss: () => {
            if (!verifyBusyRef.current) finishBusy();
          },
        },
        handler: async (payment: RazorpayResponse) => {
          if (verifyBusyRef.current) return;
          verifyBusyRef.current = true;
          try {
            const verifyRes = await Promise.race([
              verifyCheckoutPayment({ data: { ...payment, items } }),
              new Promise<never>((_, reject) =>
                setTimeout(
                  () =>
                    reject(
                      new Error(
                        "Payment verification is taking too long. If money was deducted, keep your payment ID and contact support — your order will be confirmed from the payment record.",
                      ),
                    ),
                  45000,
                ),
              ),
            ]);
            if (verifyRes?.ok === true) {
              const displayOrder = verifyRes.orderNumber ?? verifyRes.orderId;
              if (displayOrder != null) setPlacedOrderId(String(displayOrder));
              cart.clear();
              setPlaced(true);
              qc.invalidateQueries({ queryKey: ["my-orders", user.id] });
              qc.invalidateQueries({ queryKey: ["cars-page"] });
              qc.invalidateQueries({ queryKey: ["home-cars"] });
            } else {
              setError("Payment verification failed. Contact support if any amount was deducted.");
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : "";
            if (/unauthorized|invalid token/i.test(message)) {
              setError(
                "Your session expired after payment — please sign in again and contact support if the amount was deducted.",
              );
              try {
                sessionStorage.setItem("maddx-payment-expired", "1");
              } catch {
                // Ignore storage errors; navigation below still carries the user to sign-in.
              }
              await navigate({ to: "/account", search: { next: "cart" } });
              return;
            }
            setError(err instanceof Error ? err.message : "Payment verification failed.");
          } finally {
            verifyBusyRef.current = false;
            finishBusy();
          }
        },
      });

      rzp.on("payment.failed", (evt) => {
        setError(evt.error?.description || "Payment failed. Please try again.");
        finishBusy();
      });

      rzp.open();
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      finishBusy();
      if (/unauthorized|invalid token/i.test(message)) {
        const { data: currentSession } = await supabase.auth.getSession();
        if (!currentSession.session?.user) {
          await qc.invalidateQueries({ queryKey: ["auth-session"] });
          await navigate({ to: "/account", search: { next: "cart" } });
          return;
        }
        setError(
          "Your session could not be verified. Please sign out and sign in again, or check your device clock.",
        );
        return;
      }
      setError(err instanceof Error ? err.message : "Could not start payment.");
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">
          Your selection
        </p>
        <h1 className="mt-1 font-display text-4xl sm:text-5xl">Shopping cart</h1>
        {placed ? (
          <section className="mt-8 rounded-3xl border border-primary bg-card p-6 text-center sm:p-10">
            <h2 className="font-display text-3xl">Order confirmed ✓</h2>
            {placedOrderId && (
              <p className="mt-2 text-sm font-semibold text-primary">Order #{placedOrderId}</p>
            )}
            <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted-foreground">
              Your payment is verified and your order is confirmed. You can track it in your
              account.
            </p>
            <Link
              to="/account"
              search={{}}
              className="mt-6 inline-block rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
            >
              View my order
            </Link>
          </section>
        ) : cart.lines.length === 0 ? (
          <section className="mt-8 rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">Your cart is empty.</p>
            <Link
              to="/"
              hash="cars"
              search={{}}
              className="mt-5 inline-block rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
            >
              Explore cars
            </Link>
          </section>
        ) : (
          <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <ul className="space-y-3">
              {cart.lines.map((line) => {
                const rawStockCap = carsById.get(line.car_id)?.quantity;
                const stockCap =
                  typeof rawStockCap === "number" && Number.isFinite(rawStockCap)
                    ? Math.floor(rawStockCap)
                    : 20;
                return (
                  <li
                    key={line.car_id}
                    className="grid grid-cols-[80px_minmax(0,1fr)] gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-[104px_minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                  >
                    <div className="aspect-square overflow-hidden rounded-xl bg-secondary">
                      {line.image_url && (
                        <img
                          src={line.image_url}
                          alt={line.name}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-semibold leading-tight">{line.name}</h2>
                      <p className="mt-1 text-sm text-primary">{formatINR(line.price)}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{line.stock}</p>
                    </div>
                    <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end">
                      <div className="flex items-center rounded-full border border-border">
                        <button
                          aria-label={`Reduce ${line.name} quantity`}
                          disabled={busy}
                          onClick={async () => {
                            if (line.quantity <= 1) {
                              const ok = await confirm({
                                title: "Remove item?",
                                description: `Remove ${line.name} from your cart?`,
                                confirmLabel: "Remove",
                                cancelLabel: "Cancel",
                                destructive: true,
                              });
                              if (!ok) return;
                            }
                            cart.setQuantity(line.car_id, line.quantity - 1);
                          }}
                          className="grid min-h-11 w-11 place-items-center disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span
                          aria-live="polite"
                          aria-label={`Quantity ${line.quantity}`}
                          className="w-7 text-center text-sm"
                        >
                          {line.quantity}
                        </span>
                        <button
                          aria-label={`Increase ${line.name} quantity`}
                          disabled={busy || line.quantity >= Math.min(20, stockCap)}
                          onClick={() => cart.setQuantity(line.car_id, line.quantity + 1, stockCap)}
                          className="grid min-h-11 w-11 place-items-center disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <button
                        aria-label={`Remove ${line.name}`}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await confirm({
                            title: "Remove item?",
                            description: `Remove ${line.name} from your cart?`,
                            confirmLabel: "Remove",
                            cancelLabel: "Cancel",
                            destructive: true,
                          });
                          if (ok) cart.remove(line.car_id);
                        }}
                        className="grid min-h-11 w-11 place-items-center text-muted-foreground hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <aside className="rounded-2xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-24">
              {cars.isError && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                >
                  <p>Could not load the latest car details. Prices and stock may be out of date.</p>
                  <button
                    type="button"
                    onClick={() => void cars.refetch()}
                    className="mt-2 rounded-full border border-destructive/40 px-3 py-1 text-xs font-semibold hover:bg-destructive/10"
                  >
                    Retry
                  </button>
                </div>
              )}
              <h2 className="font-display text-2xl">Order summary</h2>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">
                    Subtotal ({cart.count} item{cart.count === 1 ? "" : "s"})
                  </dt>
                  <dd className="shrink-0 tabular-nums">{formatINR(cart.subtotal)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Shipping</dt>
                  <dd className="shrink-0 tabular-nums">{formatINR(cart.shipping)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-base font-semibold sm:text-lg">
                  <dt>Total</dt>
                  <dd className="shrink-0 tabular-nums">{formatINR(cart.total)}</dd>
                </div>
              </dl>
              <p className="mt-4 rounded-xl bg-secondary p-3 text-xs leading-5 text-muted-foreground">
                Secure online payment via <strong className="text-foreground">Razorpay</strong>{" "}
                (UPI, Cards, NetBanking &amp; Wallets).
              </p>
              {error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {error}
                </p>
              )}
              {session.isError && (
                <p className="mt-3 text-sm text-destructive">
                  Your session could not be loaded. Please refresh the page or sign in again.
                </p>
              )}
              <button
                onClick={checkout}
                disabled={
                  busy || session.isLoading || session.isError || cars.isLoading || cars.isError
                }
                className="mt-5 min-h-11 w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {busy ? "Processing…" : user ? "Pay & place order" : "Sign in to place order"}
              </button>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Delivery details are required before checkout.
              </p>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
