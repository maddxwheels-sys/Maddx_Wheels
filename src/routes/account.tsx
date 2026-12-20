import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchIsAdmin,
  fetchOrdersPage,
  getOrderPriceBreakdown,
  isProfileComplete,
  profileFieldErrors,
  sessionQuery,
} from "@/lib/commerce";
import { formatDateTimeIST, formatINR } from "@/lib/format";
import { OrderBillModal } from "@/components/OrderBillModal";
import { Pagination } from "@/components/Pagination";
import { RowsSkeleton } from "@/components/Skeleton";

const ORDERS_PAGE_SIZE = 10;

export const Route = createFileRoute("/account")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { next?: "cart"; tab?: "profile" | "orders"; page?: number } => ({
    ...(search["next"] === "cart" ? { next: "cart" as const } : {}),
    ...(search["tab"] === "orders" || search["tab"] === "profile" ? { tab: search["tab"] } : {}),
    ...(Number.isInteger(Number(search["page"])) && Number(search["page"]) > 1
      ? { page: Number(search["page"]) }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "My account & orders — Maddx Wheels" },
      {
        name: "description",
        content:
          "Sign in with Google, save your delivery details and track your Maddx Wheels orders.",
      },
      { property: "og:title", content: "My Maddx Wheels account" },
      {
        property: "og:description",
        content: "Manage delivery details and see your die-cast car orders.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountPage,
});

const input =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-hidden focus:border-primary";

function AccountPage() {
  const { next, tab, page } = Route.useSearch();
  const activeTab = tab === "orders" ? "orders" : "profile";
  const ordersPage = page ?? 1;
  const [billOrderId, setBillOrderId] = useState<string | null>(null);
  const [profileIncomplete, setProfileIncomplete] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  const profile = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
  const orders = useQuery({
    queryKey: ["my-orders-page", user?.id, ordersPage],
    queryFn: () =>
      fetchOrdersPage({ userId: user!.id, page: ordersPage, pageSize: ORDERS_PAGE_SIZE }),
    // Orders only download when the Orders tab is active (not wasted on Profile).
    enabled: !!user && activeTab === "orders",
  });
  const adminRole = useQuery({
    queryKey: ["is-admin", user?.id],
    queryFn: () => fetchIsAdmin(user!.id, user!.email),
    enabled: !!user,
  });
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const [paymentExpired, setPaymentExpired] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("maddx-payment-expired") === "1") {
        sessionStorage.removeItem("maddx-payment-expired");
        setPaymentExpired(true);
      }
      if (sessionStorage.getItem("maddx-profile-incomplete") === "1") {
        sessionStorage.removeItem("maddx-profile-incomplete");
        setProfileIncomplete(true);
      }
    } catch {
      // Storage may be unavailable; there is nothing to show in that case.
    }
  }, []);

  useEffect(() => {
    if (profile.error) console.error(profile.error);
  }, [profile.error]);

  useEffect(() => {
    if (orders.error) console.error(orders.error);
  }, [orders.error]);

  useEffect(() => {
    if (adminRole.data === true) {
      navigate({ to: "/admin", replace: true });
    }
  }, [adminRole.data, navigate]);

  async function signOut() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    setSignOutError(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error(error);
        setSignOutError("Could not sign out. Please try again.");
        return;
      }
      await qc.cancelQueries();
      qc.clear();
      await navigate({ to: "/account", search: {}, replace: true });
    } catch (error) {
      console.error(error);
      setSignOutError("Could not sign out. Please try again.");
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {paymentExpired && (
          <p
            role="alert"
            className="mb-6 rounded-2xl border border-destructive/40 bg-card p-4 text-sm text-destructive"
          >
            Your session expired during payment. Please sign in again and check your orders before
            trying to pay again.
          </p>
        )}
        {profileIncomplete && (
          <p role="alert" className="mb-6 rounded-2xl border border-primary/50 bg-card p-4 text-sm">
            Save your delivery details below first — checkout needs a complete address. After
            saving, use “Continue to checkout”.
          </p>
        )}
        {session.isLoading ? (
          <p className="text-muted-foreground">Loading your account…</p>
        ) : session.isError ? (
          <section className="mx-auto max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8">
            <p role="alert" className="text-sm text-destructive">
              Could not load your session. Please retry.
            </p>
            <button
              onClick={() => session.refetch()}
              className="mt-4 rounded-full border border-border px-4 py-2 text-sm hover:border-primary"
            >
              Retry
            </button>
          </section>
        ) : !user ? (
          <section className="mx-auto max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">
              Your Maddx garage
            </p>
            <h1 className="mt-2 font-display text-4xl">Sign in to order</h1>
            <p className="mb-6 mt-3 text-sm leading-6 text-muted-foreground">
              Use your Google account, then add your delivery details. You can track every order
              here.
            </p>
            <GoogleSignInButton next={next} />
          </section>
        ) : adminRole.data === true ? (
          <p className="text-muted-foreground">Opening dashboard…</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">
                  My account
                </p>
                <h1 className="mt-1 font-display text-4xl sm:text-5xl">Your collector hub</h1>
                <p className="mt-2 truncate text-sm text-muted-foreground">{user.email}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {adminRole.isError && (
                  <button
                    type="button"
                    onClick={() => adminRole.refetch()}
                    className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary"
                  >
                    Could not verify dashboard access — Retry
                  </button>
                )}
                <button
                  onClick={signOut}
                  disabled={signingOut}
                  aria-busy={signingOut}
                  className="min-h-11 rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50"
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </div>
            {signOutError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {signOutError}
              </p>
            )}
            <div className="mt-6 flex gap-2" role="tablist" aria-label="Account sections">
              <Link
                role="tab"
                aria-selected={activeTab === "profile"}
                to="/account"
                search={next ? { next, tab: "profile" } : { tab: "profile" }}
                className={`inline-flex min-h-11 items-center rounded-full border px-5 py-2 text-sm font-medium transition ${
                  activeTab === "profile"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:border-primary"
                }`}
              >
                Profile
              </Link>
              <Link
                role="tab"
                aria-selected={activeTab === "orders"}
                to="/account"
                search={next ? { next, tab: "orders" } : { tab: "orders" }}
                className={`inline-flex min-h-11 items-center rounded-full border px-5 py-2 text-sm font-medium transition ${
                  activeTab === "orders"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:border-primary"
                }`}
              >
                My orders
              </Link>
            </div>
            <div className="mt-6">
              {/* Profile stays mounted (hidden) on the Orders tab so unsaved edits survive tab switches. */}
              <section
                className={`max-w-lg rounded-2xl border border-border bg-card p-5 sm:p-6 ${activeTab === "orders" ? "hidden" : ""}`}
                aria-hidden={activeTab === "orders"}
              >
                <h2 className="font-display text-2xl">Delivery details</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Required before placing an order. Only you and the shop owner can see these.
                </p>
                {profile.isLoading ? (
                  <p className="mt-5 text-sm text-muted-foreground">Loading details…</p>
                ) : profile.isError ? (
                  <div className="mt-5 space-y-3">
                    <p role="alert" className="text-sm text-destructive">
                      Could not load your delivery details. Please try again.
                    </p>
                    <button
                      type="button"
                      onClick={() => profile.refetch()}
                      className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <ProfileForm
                    key={user.id}
                    userId={user.id}
                    email={user.email ?? ""}
                    profile={profile.data ?? null}
                    onSaved={() => {
                      qc.invalidateQueries({ queryKey: ["profile", user.id] });
                    }}
                  />
                )}
                {next === "cart" && isProfileComplete(profile.data) && (
                  <Link
                    to="/cart"
                    className="mt-4 block rounded-full bg-primary px-5 py-3 text-center text-sm font-semibold text-primary-foreground"
                  >
                    Continue to checkout
                  </Link>
                )}
              </section>
              {activeTab === "orders" && (
                <section className="min-w-0">
                  <h2 className="font-display text-3xl">My orders</h2>
                  {orders.isLoading ? (
                    <RowsSkeleton label="Loading orders…" />
                  ) : orders.isError ? (
                    <div className="mt-4 space-y-3 rounded-2xl border border-dashed border-border p-8 text-center">
                      <p role="alert" className="text-sm text-destructive">
                        Could not load your orders. Please try again.
                      </p>
                      <button
                        type="button"
                        onClick={() => orders.refetch()}
                        className="min-h-11 rounded-full border border-border px-4 py-2 text-sm hover:border-primary"
                      >
                        Retry
                      </button>
                    </div>
                  ) : !orders.data?.orders.length ? (
                    <div className="mt-4 rounded-2xl border border-dashed border-border p-8 text-center">
                      <p className="text-muted-foreground">
                        No orders yet. Your next collectible is waiting.
                      </p>
                      <Link
                        to="/"
                        hash="cars"
                        search={{}}
                        className="mt-4 inline-block rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
                      >
                        Shop cars
                      </Link>
                    </div>
                  ) : (
                    <>
                      <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
                        {orders.data.total} order{orders.data.total === 1 ? "" : "s"}
                      </p>
                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        {orders.data.orders.map((order) => {
                          const { subtotal, shipping, total } = getOrderPriceBreakdown(order);
                          return (
                            <article
                              key={order.id}
                              className="rounded-2xl border border-border bg-card p-4 sm:p-5"
                            >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <h3 className="font-display text-2xl">
                                  Order #{order.order_number}
                                </h3>
                                <p className="text-xs text-muted-foreground">
                                  {formatDateTimeIST(order.created_at)}
                                </p>
                              </div>
                              <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
                                {order.status}
                              </span>
                            </div>
                            <ul className="mt-4 space-y-2">
                              {order.items.map((item) => (
                                <li key={item.id} className="flex justify-between gap-4 text-sm">
                                  <span>
                                    {item.car_name} × {item.quantity}
                                  </span>
                                  <span className="shrink-0">
                                    {formatINR(item.unit_price * item.quantity)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            {shipping > 0 && (
                              <div className="mt-3 space-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                                <div className="flex justify-between gap-4">
                                  <span>Subtotal</span>
                                  <span className="shrink-0 tabular-nums">
                                    {formatINR(subtotal)}
                                  </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span>Shipping</span>
                                  <span className="shrink-0 tabular-nums">
                                    {formatINR(shipping)}
                                  </span>
                                </div>
                              </div>
                            )}
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
                              <span className="text-muted-foreground">
                                Online payment · {order.payment_status}
                              </span>
                              <strong className="tabular-nums">{formatINR(total)}</strong>
                            </div>
                            <button
                              type="button"
                              onClick={() => setBillOrderId(order.id)}
                              className="mt-3 min-h-11 rounded-full border border-primary px-4 py-2 text-sm font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                            >
                              View bill
                            </button>
                          </article>
                          );
                        })}
                      </div>
                      <Pagination
                        page={ordersPage}
                        totalPages={orders.data.totalPages}
                        label="orders"
                        onPageChange={(p) =>
                          void navigate({
                            to: "/account",
                            search: next
                              ? { next, tab: "orders", ...(p > 1 ? { page: p } : {}) }
                              : { tab: "orders", ...(p > 1 ? { page: p } : {}) },
                          })
                        }
                      />
                    </>
                  )}
                </section>
              )}
              {billOrderId &&
                orders.data &&
                (() => {
                  const billOrder = orders.data.orders.find((o) => o.id === billOrderId);
                  return billOrder ? (
                    <OrderBillModal
                      order={billOrder}
                      customerEmail={user.email ?? undefined}
                      onClose={() => setBillOrderId(null)}
                    />
                  ) : null;
                })()}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function ProfileForm({
  userId,
  email,
  profile,
  onSaved,
}: {
  userId: string;
  email: string;
  profile: import("@/lib/commerce").Profile | null;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});

  // Warn before refresh/close/tab-hide when there are unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    const values = Object.fromEntries(
      Object.entries(Object.fromEntries(new FormData(event.currentTarget).entries())).map(
        ([k, v]) => [k, typeof v === "string" ? v.trim() : v],
      ),
    );
    const errors = profileFieldErrors(values);
    setFieldErrors(errors);
    const firstBad = Object.keys(errors)[0];
    if (firstBad) {
      setMessage({ ok: false, text: "Please fix the highlighted fields." });
      document.getElementById(`profile-${firstBad}`)?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: userId, email, ...values, updated_at: new Date().toISOString() });
      if (error) {
        console.error(error);
        setMessage({ ok: false, text: "Could not save. Please try again." });
        return;
      }
      setDirty(false);
      setMessage({ ok: true, text: "Delivery details saved ✓" });
      onSaved();
    } catch (error) {
      console.error(error);
      setMessage({ ok: false, text: "Could not save. Please try again." });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const field = (name: string, label: string, props: Record<string, unknown> = {}) => (
    <label className="block text-xs font-medium" htmlFor={`profile-${name}`}>
      {label}
      <input
        id={`profile-${name}`}
        name={name}
        aria-invalid={!!fieldErrors[name] || undefined}
        aria-describedby={fieldErrors[name] ? `profile-${name}-error` : undefined}
        onChange={() => setDirty(true)}
        className={`${input} mt-1`}
        required
        {...props}
      />
      {fieldErrors[name] && (
        <span id={`profile-${name}-error`} role="alert" className="mt-1 block text-destructive">
          {fieldErrors[name]}
        </span>
      )}
    </label>
  );

  return (
    <form onSubmit={save} className="mt-5 space-y-3" noValidate>
      {field("full_name", "Full name", {
        defaultValue: profile?.full_name ?? "",
        autoComplete: "name",
      })}
      {field("phone", "Phone number", {
        type: "tel",
        defaultValue: profile?.phone ?? "",
        autoComplete: "tel",
        placeholder: "10-digit mobile number (or +91…)",
      })}
      <label className="block text-xs font-medium" htmlFor="profile-address">
        Street address
        <textarea
          id="profile-address"
          name="address"
          defaultValue={profile?.address ?? ""}
          autoComplete="street-address"
          rows={3}
          placeholder="House/flat, street, area and landmark"
          aria-invalid={!!fieldErrors["address"] || undefined}
          aria-describedby={fieldErrors["address"] ? "profile-address-error" : undefined}
          onChange={() => setDirty(true)}
          className={`${input} mt-1 resize-none`}
          required
        />
        {fieldErrors["address"] && (
          <span id="profile-address-error" role="alert" className="mt-1 block text-destructive">
            {fieldErrors["address"]}
          </span>
        )}
      </label>
      <div className="grid grid-cols-2 gap-3">
        {field("city", "City", {
          defaultValue: profile?.city ?? "",
          autoComplete: "address-level2",
        })}
        {field("state", "State", {
          defaultValue: profile?.state ?? "",
          autoComplete: "address-level1",
        })}
      </div>
      {field("postal_code", "PIN code", {
        inputMode: "numeric",
        defaultValue: profile?.postal_code ?? "",
        autoComplete: "postal-code",
        maxLength: 6,
        pattern: "[0-9]{6}",
        title: "Enter the 6-digit PIN code",
      })}
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-sm ${message.ok ? "text-primary" : "text-destructive"}`}
        >
          {message.text}
        </p>
      )}
      {dirty && <p className="text-xs text-muted-foreground">You have unsaved changes.</p>}
      <button
        disabled={busy}
        aria-busy={busy}
        className="min-h-11 w-full rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save delivery details"}
      </button>
    </form>
  );
}
