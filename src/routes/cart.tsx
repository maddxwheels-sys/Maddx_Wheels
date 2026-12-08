import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { useCart } from "@/components/CartProvider";
import { supabase } from "@/integrations/supabase/client";
import { isProfileComplete, sessionQuery } from "@/lib/commerce";
import { carsQuery } from "@/lib/shop";
import { formatINR } from "@/lib/format";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "Your cart — Maddx Wheels" },
      { name: "description", content: "Review your Maddx Wheels cars and place your online-payment order." },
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
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState(false);

  async function checkout() {
    if (!user) { await navigate({ to: "/account", search: { next: "cart" } }); return; }
    const { data: profile, error: profileError } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (profileError) { setError(profileError.message); return; }
    if (!isProfileComplete(profile)) { await navigate({ to: "/account", search: { next: "cart" } }); return; }
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("place_order", { items: cart.lines.map((line) => ({ car_id: line.car_id, quantity: line.quantity })) });
    setBusy(false);
    if (error) { setError(error.message); return; }
    cart.clear();
    setPlaced(true);
    qc.invalidateQueries({ queryKey: ["my-orders", user.id] });
    qc.invalidateQueries({ queryKey: carsQuery.queryKey });
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">Your selection</p>
        <h1 className="mt-1 font-display text-4xl sm:text-5xl">Shopping cart</h1>
        {placed ? (
          <section className="mt-8 rounded-3xl border border-primary bg-card p-6 text-center sm:p-10">
            <h2 className="font-display text-3xl">Order saved ✓</h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted-foreground">Your order is recorded with online payment pending. No money has been taken. You can track it in your account.</p>
            <Link to="/account" search={{}} className="mt-6 inline-block rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">View my order</Link>
          </section>
        ) : cart.lines.length === 0 ? (
          <section className="mt-8 rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">Your cart is empty.</p>
            <Link to="/" hash="cars" search={{}} className="mt-5 inline-block rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Explore cars</Link>
          </section>
        ) : (
          <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
            <ul className="space-y-3">{cart.lines.map((line) => (
              <li key={line.car_id} className="grid grid-cols-[80px_minmax(0,1fr)] gap-3 rounded-2xl border border-border bg-card p-3 sm:grid-cols-[104px_minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                <div className="aspect-square overflow-hidden rounded-xl bg-secondary">{line.image_url && <img src={line.image_url} alt={line.name} className="h-full w-full object-cover" />}</div>
                <div className="min-w-0"><h2 className="font-semibold leading-tight">{line.name}</h2><p className="mt-1 text-sm text-primary">{formatINR(line.price)}</p><p className="mt-1 text-xs text-muted-foreground">{line.stock}</p></div>
                <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end">
                  <div className="flex items-center rounded-full border border-border">
                    <button aria-label={`Reduce ${line.name} quantity`} onClick={() => cart.setQuantity(line.car_id, line.quantity - 1)} className="p-2.5"><Minus className="h-4 w-4" /></button>
                    <span className="w-7 text-center text-sm">{line.quantity}</span>
                    <button aria-label={`Increase ${line.name} quantity`} onClick={() => cart.setQuantity(line.car_id, line.quantity + 1)} className="p-2.5"><Plus className="h-4 w-4" /></button>
                  </div>
                  <button aria-label={`Remove ${line.name}`} onClick={() => cart.remove(line.car_id)} className="p-2 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}</ul>
            <aside className="rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-24">
              <h2 className="font-display text-2xl">Order summary</h2>
              <div className="mt-4 flex justify-between text-sm"><span className="text-muted-foreground">{cart.count} item{cart.count === 1 ? "" : "s"}</span><span>{formatINR(cart.total)}</span></div>
              <div className="mt-3 flex justify-between border-t border-border pt-3 text-lg font-semibold"><span>Total</span><span>{formatINR(cart.total)}</span></div>
              <p className="mt-4 rounded-xl bg-secondary p-3 text-xs leading-5 text-muted-foreground">Online payment only. Your order will be saved as <strong className="text-foreground">Payment pending</strong>; no money is taken now.</p>
              {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
              <button onClick={checkout} disabled={busy || session.isLoading} className="mt-5 w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Placing order…" : user ? "Place order — payment pending" : "Sign in to place order"}</button>
              <p className="mt-3 text-center text-xs text-muted-foreground">Delivery details are required before checkout.</p>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
