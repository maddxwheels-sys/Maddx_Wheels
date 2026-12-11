import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { supabase } from "@/integrations/supabase/client";
import { fetchIsAdmin, fetchOrders, isProfileComplete, profileSchema, sessionQuery } from "@/lib/commerce";
import { formatINR } from "@/lib/format";

export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { next?: "cart" } => search["next"] === "cart" ? { next: "cart" } : {},
  head: () => ({
    meta: [
      { title: "My account & orders — Maddx Wheels" },
      { name: "description", content: "Sign in with Google, save your delivery details and track your Maddx Wheels orders." },
      { property: "og:title", content: "My Maddx Wheels account" },
      { property: "og:description", content: "Manage delivery details and see your die-cast car orders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountPage,
});

const input = "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-hidden focus:border-primary";

function AccountPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  const profile = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
  const orders = useQuery({
    queryKey: ["my-orders", user?.id],
    queryFn: () => fetchOrders(user!.id),
    enabled: !!user,
  });
  const adminRole = useQuery({ queryKey: ["is-admin", user?.id], queryFn: () => fetchIsAdmin(user!.id), enabled: !!user });
  const [signOutError, setSignOutError] = useState<string | null>(null);

  async function signOut() {
    setSignOutError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSignOutError(error.message || "Could not sign out. Please try again.");
      return;
    }
    await qc.cancelQueries();
    qc.clear();
    await navigate({ to: "/account", search: {}, replace: true });
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {session.isLoading ? <p className="text-muted-foreground">Loading your account…</p> : session.isError ? (
          <section className="mx-auto max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8">
            <p role="alert" className="text-sm text-destructive">Could not load your session. Please retry.</p>
            <button onClick={() => session.refetch()} className="mt-4 rounded-full border border-border px-4 py-2 text-sm hover:border-primary">Retry</button>
          </section>
        ) : !user ? (
          <section className="mx-auto max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">Your Maddx garage</p>
            <h1 className="mt-2 font-display text-4xl">Sign in to order</h1>
            <p className="mb-6 mt-3 text-sm leading-6 text-muted-foreground">Use your Google account, then add your delivery details. You can track every order here.</p>
            <GoogleSignInButton next={next} />
          </section>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">My account</p>
                <h1 className="mt-1 font-display text-4xl sm:text-5xl">Your collector hub</h1>
                <p className="mt-2 truncate text-sm text-muted-foreground">{user.email}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {adminRole.data === true && (
                  <Link to="/admin" className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
                    Open Dashboard
                  </Link>
                )}
                <button onClick={signOut} className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary">Sign out</button>
              </div>
            </div>
            {signOutError && <p role="alert" className="mt-3 text-sm text-destructive">{signOutError}</p>}
            <div className="mt-8 grid items-start gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
              <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                <h2 className="font-display text-2xl">Delivery details</h2>
                <p className="mt-1 text-sm text-muted-foreground">Required before placing an order. Only you and the shop owner can see these.</p>
                {profile.isLoading ? <p className="mt-5 text-sm text-muted-foreground">Loading details…</p> : profile.isError ? (
                  <div className="mt-5 space-y-3">
                    <p role="alert" className="text-sm text-destructive">Could not load your delivery details{profile.error?.message ? `: ${profile.error.message}` : ""}. Please try again.</p>
                    <button type="button" onClick={() => profile.refetch()} className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary">Retry</button>
                  </div>
                ) : (
                  <ProfileForm key={user.id} userId={user.id} email={user.email ?? ""} profile={profile.data ?? null} onSaved={() => {
                    qc.invalidateQueries({ queryKey: ["profile", user.id] });
                  }} />
                )}
                {next === "cart" && isProfileComplete(profile.data) && (
                  <Link to="/cart" className="mt-4 block rounded-full bg-primary px-5 py-3 text-center text-sm font-semibold text-primary-foreground">Continue to checkout</Link>
                )}
              </section>
              <section className="min-w-0">
                <h2 className="font-display text-3xl">My orders</h2>
                {orders.isLoading ? <p className="mt-4 text-muted-foreground">Loading orders…</p> : orders.isError ? (
                  <div className="mt-4 space-y-3 rounded-2xl border border-dashed border-border p-8 text-center">
                    <p role="alert" className="text-sm text-destructive">Could not load your orders{orders.error?.message ? `: ${orders.error.message}` : ""}. Please try again.</p>
                    <button type="button" onClick={() => orders.refetch()} className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary">Retry</button>
                  </div>
                ) : !orders.data?.length ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-border p-8 text-center">
                    <p className="text-muted-foreground">No orders yet. Your next collectible is waiting.</p>
                    <Link to="/" hash="cars" search={{}} className="mt-4 inline-block rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground">Shop cars</Link>
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">{orders.data.map((order) => (
                    <article key={order.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div><h3 className="font-display text-2xl">Order #{order.order_number}</h3><p className="text-xs text-muted-foreground">{new Date(order.created_at).toLocaleString("en-IN")}</p></div>
                        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">{order.status}</span>
                      </div>
                      <ul className="mt-4 space-y-2">{order.items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-4 text-sm"><span>{item.car_name} × {item.quantity}</span><span className="shrink-0">{formatINR(item.unit_price * item.quantity)}</span></li>
                      ))}</ul>
                      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm"><span className="text-muted-foreground">Online payment · {order.payment_status}</span><strong>{formatINR(order.total)}</strong></div>
                    </article>
                  ))}</div>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function ProfileForm({ userId, email, profile, onSaved }: { userId: string; email: string; profile: import("@/lib/commerce").Profile | null; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const parsed = profileSchema.safeParse(Object.fromEntries(form.entries()));
    if (!parsed.success) { setMessage(parsed.error.issues[0]?.message ?? "Check your details"); return; }
    setBusy(true); setMessage(null);
    try {
      const { error } = await supabase.from("profiles").upsert({ id: userId, email, ...parsed.data, updated_at: new Date().toISOString() });
      if (error) { setMessage(error.message); return; }
      setMessage("Delivery details saved ✓");
      onSaved();
    } catch {
      setMessage("Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-5 space-y-3">
      <label className="block text-xs font-medium">Full name<input name="full_name" defaultValue={profile?.full_name ?? ""} autoComplete="name" className={`${input} mt-1`} required /></label>
      <label className="block text-xs font-medium">Phone number<input name="phone" type="tel" defaultValue={profile?.phone ?? ""} autoComplete="tel" placeholder="10-digit mobile number" className={`${input} mt-1`} required /></label>
      <label className="block text-xs font-medium">Street address<textarea name="address" defaultValue={profile?.address ?? ""} autoComplete="street-address" rows={3} placeholder="House/flat, street, area and landmark" className={`${input} mt-1 resize-none`} required /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium">City<input name="city" defaultValue={profile?.city ?? ""} autoComplete="address-level2" className={`${input} mt-1`} required /></label>
        <label className="block text-xs font-medium">State<input name="state" defaultValue={profile?.state ?? ""} autoComplete="address-level1" className={`${input} mt-1`} required /></label>
      </div>
      <label className="block text-xs font-medium">PIN code<input name="postal_code" inputMode="numeric" defaultValue={profile?.postal_code ?? ""} autoComplete="postal-code" maxLength={6} className={`${input} mt-1`} required /></label>
      {message && <p role="status" className="text-sm text-primary">{message}</p>}
      <button disabled={busy} className="w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Saving…" : "Save delivery details"}</button>
    </form>
  );
}
