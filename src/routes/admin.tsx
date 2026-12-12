import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { z } from "zod";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { carsQuery, categoriesQuery, settingsQuery, uploadMedia, STOCK_OPTIONS } from "@/lib/shop";
import { formatINR } from "@/lib/format";
import { SiteHeader } from "@/components/SiteHeader";
import { OrderBillModal } from "@/components/OrderBillModal";
import { ImageLightbox } from "@/components/ImageLightbox";
import { ADMIN_EMAIL, adminProfilesQuery, fetchOrders, isAdminEmail, isProfileComplete, ORDER_STATUSES } from "@/lib/commerce";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [
    { title: "Shop dashboard — Maddx Wheels" },
    { name: "description", content: "Manage Maddx Wheels cars, customer orders, registered customers and the homepage video." },
    { property: "og:title", content: "Maddx Wheels shop dashboard" },
    { property: "og:description", content: "Private management area for the Maddx Wheels shop owner." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: AdminPage,
});

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-hidden focus:border-primary";
const btn = "rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

const UPLOAD_ERROR_MESSAGES = new Set([
  "Unsupported file type",
  "File is empty",
  "File is too large. Videos must be 50MB or smaller.",
  "File is too large. Images must be 10MB or smaller.",
  "Invalid upload folder",
  "Could not create link",
]);

function messageFromUnknownError(error: unknown): string {
  if (error instanceof Error && UPLOAD_ERROR_MESSAGES.has(error.message)) return error.message;
  return "Something went wrong. Please try again.";
}

function AdminPage() {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [roleRetry, setRoleRetry] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const [authLoadError, setAuthLoadError] = useState(false);

  async function signOutAll() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error(error);
        alert("Something went wrong. Please try again.");
        return;
      }
      await qc.cancelQueries();
      qc.clear();
    } catch (error) {
      console.error(error);
      alert("Something went wrong. Please try again.");
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (!cancelled) setUser(s?.user ?? null);
    });
    supabase.auth.getUser().then(({ data, error }) => {
      if (cancelled) return;
      if (error && error.name !== "AuthSessionMissingError") {
        console.error(error);
        setAuthLoadError(true);
        return;
      }
      setUser(data.user);
    }).catch((error) => { console.error(error); if (!cancelled) setAuthLoadError(true); }).finally(() => setReady(true));
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    setIsAdmin(null);
    setRoleError(null);
    if (!user) return;
    if (!isAdminEmail(user.email)) {
      setIsAdmin(false);
      return;
    }
    let cancelled = false;
    Promise.resolve(supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle())
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error(error);
          setRoleError("Could not check access. Please try again.");
          setIsAdmin(false);
          return;
        }
        setIsAdmin(!!data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setRoleError("Could not check access. Please try again.");
        setIsAdmin(false);
      });
    return () => { cancelled = true; };
  }, [user?.id, user?.email, roleRetry]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {!ready ? <p className="text-muted-foreground">Loading…</p>
          : !user && authLoadError ? (
            <div className="rounded-2xl border border-border p-6">
              <p role="alert">Could not load your session. Please retry.</p>
              <button className={`${btn} mt-4`} onClick={() => window.location.reload()}>Retry</button>
            </div>
          )
          : !user ? <AuthForm />
          : isAdmin === null ? <p className="text-muted-foreground">Checking access…</p>
          : !isAdmin ? (
            <div className="rounded-2xl border border-border p-6">
              {roleError ? (
                <>
                  <p>{roleError}</p>
                  <button className={`${btn} mt-4`} onClick={() => { setRoleError(null); setIsAdmin(null); setRoleRetry((c) => c + 1); }}>Retry</button>
                </>
              ) : <p>This account ({user.email}) is not the shop owner account.</p>}
              <button className={`${btn} mt-4`} onClick={signOutAll} disabled={signingOut}>Sign out</button>
            </div>
          ) : <Dashboard email={user.email ?? ""} onSignOut={signOutAll} signingOut={signingOut} />}
      </div>
    </main>
  );
}

const otpSchema = z.object({
  token: z.string().trim().regex(/^\d{6,8}$/, "Enter the 6-digit OTP sent to your email."),
});

function AuthForm() {
  const [step, setStep] = useState<"request" | "verify">("request");
  const [otp, setOtp] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const lockRemainingSeconds = Math.max(0, Math.ceil((lockedUntil - now) / 1000));

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (lockedUntil <= 0) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [lockedUntil]);

  async function sendOtp(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (cooldown > 0) return;
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: ADMIN_EMAIL,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/admin`,
      },
    });
    setBusy(false);
    if (error) {
      const lower = error.message.toLowerCase();
      if (lower.includes("rate limit")) {
        setMsg("Supabase email rate limit reached (2 emails/hour on default SMTP). Wait a bit, use Custom SMTP in Supabase Settings, or enter your last OTP below.");
      } else {
        console.error(error);
        setMsg("Something went wrong. Please try again.");
      }
      return;
    }
    setCooldown(60);
    setStep("verify");
    setMsg(`OTP sent to ${ADMIN_EMAIL}. Check your inbox.`);
  }

  async function verifyOtp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lockRemainingSeconds > 0) return;
    const parsed = otpSchema.safeParse({ token: otp });
    if (!parsed.success) {
      setMsg(parsed.error.issues[0]?.message ?? "Enter a valid OTP.");
      return;
    }
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.auth.verifyOtp({
      email: ADMIN_EMAIL,
      token: parsed.data.token,
      type: "email",
    });
    setBusy(false);
    if (error) {
      console.error(error);
      const attempts = failedAttempts + 1;
      setFailedAttempts(attempts);
      if (attempts >= 5) {
        setFailedAttempts(0);
        setLockedUntil(Date.now() + 60000);
        setMsg("Too many failed attempts. Try again in 60 seconds.");
      } else {
        setMsg("Something went wrong. Please try again.");
      }
      return;
    }
    setFailedAttempts(0);
    setLockedUntil(0);
  }

  if (step === "request") {
    return (
      <form onSubmit={sendOtp} className="mx-auto mt-10 max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6">
        <h1 className="font-display text-3xl">Shop dashboard</h1>
        <p className="text-sm text-muted-foreground">Sign in with a one-time code sent to the owner account.</p>
        <input
          name="email"
          type="email"
          value={ADMIN_EMAIL}
          readOnly
          aria-label="Admin email"
          className={`${input} cursor-not-allowed opacity-80`}
        />
        {msg && <p className="text-sm text-primary">{msg}</p>}
        <button disabled={busy || cooldown > 0} className={`${btn} w-full`}>
          {busy ? "Sending OTP…" : cooldown > 0 ? `Wait ${cooldown}s` : "Send OTP"}
        </button>
        <button
          type="button"
          onClick={() => { setStep("verify"); setMsg(null); }}
          className="w-full text-sm text-muted-foreground hover:text-primary"
        >
          Already have a code? Enter OTP
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={verifyOtp} className="mx-auto mt-10 max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6">
      <h1 className="font-display text-3xl">Enter OTP</h1>
      <p className="text-sm text-muted-foreground">Enter the verification code sent to {ADMIN_EMAIL}.</p>
      <input
        name="otp"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="6-digit OTP"
        maxLength={8}
        value={otp}
        onChange={(e) => setOtp(e.target.value)}
        className={`${input} text-center tracking-[0.3em]`}
        required
      />
      {msg && <p className="text-sm text-primary">{msg}</p>}
      <button disabled={busy || lockRemainingSeconds > 0} className={`${btn} w-full`}>{busy ? "Verifying…" : lockRemainingSeconds > 0 ? `Try again in ${lockRemainingSeconds}s` : "Verify & Sign in"}</button>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <button type="button" disabled={busy || cooldown > 0} onClick={() => sendOtp()} className="hover:text-primary disabled:opacity-50">
          {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
        </button>
        <button type="button" disabled={busy} onClick={() => { setStep("request"); setOtp(""); setMsg(null); }} className="hover:text-primary">
          Back
        </button>
      </div>
    </form>
  );
}

function Dashboard({ email, onSignOut, signingOut }: { email: string; onSignOut: () => void | Promise<void>; signingOut?: boolean }) {
  const [tab, setTab] = useState<"cars" | "orders" | "customers" | "categories" | "video">("cars");
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl">Shop dashboard</h1>
          <p className="truncate text-sm text-muted-foreground">{email}</p>
        </div>
        <button className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50" onClick={onSignOut} disabled={signingOut}>Sign out</button>
      </div>
      <div className="mt-6 flex gap-2 overflow-x-auto">
        {(["cars", "orders", "customers", "categories", "video"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`shrink-0 rounded-full border px-4 py-1.5 text-sm capitalize ${tab === t ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>
            {t === "video" ? "Homepage video" : t}
          </button>
        ))}
      </div>
      <div className="mt-6">
        {tab === "cars" ? <CarsAdmin /> : tab === "orders" ? <OrdersAdmin /> : tab === "customers" ? <CustomersAdmin /> : tab === "categories" ? <CategoriesAdmin /> : <VideoAdmin />}
      </div>
    </div>
  );
}

const carSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  category_id: z.string().uuid("Pick a category"),
  price: z.coerce.number().min(0, "Price must be 0 or more").max(10000000),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(10000),
  description: z.string().trim().max(1000).optional(),
  stock: z.enum(STOCK_OPTIONS),
});

function CarsAdmin() {
  const qc = useQueryClient();
  const cats = useQuery(categoriesQuery);
  const cars = useQuery(carsQuery);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");

  function markPending(id: string, on: boolean) {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    if (busy) return;
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const p = carSchema.safeParse({
      name: f.get("name"), category_id: f.get("category_id"), price: f.get("price"),
      quantity: f.get("quantity"), description: f.get("description") || undefined, stock: f.get("stock"),
    });
    if (!p.success) { setMsg(p.error.issues[0]?.message ?? "Check the form"); return; }
    setBusy(true); setMsg(null);
    try {
      const file = f.get("image");
      const image_url = file instanceof File && file.size > 0 ? await uploadMedia(file, "cars") : null;
      const { data, error } = await supabase.from("cars").insert({ ...p.data, description: p.data.description ?? null, image_url }).select("id");
      if (error) throw error;
      if (!data?.length) { setMsg("Car not found or no permission — refresh"); return; }
      form.reset();
      setMsg("Car added ✓");
      qc.invalidateQueries({ queryKey: carsQuery.queryKey });
    } catch (err) {
      console.error(err);
      setMsg(messageFromUnknownError(err));
    } finally { setBusy(false); }
  }

  async function update(id: string, patch: { stock?: string; price?: number; quantity?: number }) {
    markPending(id, true);
    try {
      const { data, error } = await supabase.from("cars").update(patch).eq("id", id).select("id");
      if (error) { console.error(error); alert("Something went wrong. Please try again."); }
      else if (!data?.length) setMsg("Car not found or no permission — refresh");
    } finally {
      markPending(id, false);
      qc.invalidateQueries({ queryKey: carsQuery.queryKey });
    }
  }
  async function remove(id: string) {
    if (!confirm("Delete this car?")) return;
    markPending(id, true);
    try {
      const { data, error } = await supabase.from("cars").delete().eq("id", id).select("id");
      if (error) { console.error(error); alert("Something went wrong. Please try again."); }
      else if (!data?.length) setMsg("Car not found or no permission — refresh");
    } finally {
      markPending(id, false);
      qc.invalidateQueries({ queryKey: carsQuery.queryKey });
    }
  }
  function onPriceClick(id: string, price: number) {
    const v = prompt("New price (₹)", String(price));
    if (v === null) return;
    if (!v.trim()) { alert("Enter a valid price"); return; }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 10000000) { alert("Enter a valid price"); return; }
    update(id, { price: n });
  }
  function onQtyClick(id: string, quantity: number) {
    const v = prompt("New quantity (0 deletes the car)", String(quantity));
    if (v === null) return;
    if (!v.trim()) { alert("Enter a valid quantity"); return; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 10000) { alert("Enter a valid quantity"); return; }
    if (n === 0) remove(id);
    else update(id, { quantity: n });
  }

  const list = (cars.data ?? []).filter((c) => !filter || c.category_id === filter);

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form onSubmit={add} className="space-y-3 rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-24 lg:self-start">
        <h2 className="font-display text-2xl">Add a car</h2>
        <input name="name" placeholder="Car name" className={input} required disabled={cats.isError} />
        <select name="category_id" className={input} required defaultValue="" disabled={cats.isError}>
          <option value="" disabled>Category</option>
          {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="grid grid-cols-3 gap-3">
          <input name="price" type="number" min="0" step="1" placeholder="Price (₹)" className={input} required disabled={cats.isError} />
          <input name="quantity" type="number" min="1" step="1" placeholder="Qty" defaultValue="1" className={input} required disabled={cats.isError} />
          <select name="stock" className={input} defaultValue="In stock" disabled={cats.isError}>
            {STOCK_OPTIONS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <textarea name="description" rows={3} placeholder="Short description (optional)" className={input} disabled={cats.isError} />
        <label className="block text-sm text-muted-foreground">Photo
          <input name="image" type="file" accept="image/*" className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-foreground" disabled={cats.isError} />
        </label>
        {msg && <p className="text-sm text-primary">{msg}</p>}
        <button disabled={busy || cats.isError} className={`${btn} w-full`}>{busy ? "Uploading…" : "Add car"}</button>
      </form>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl">Your cars ({list.length})</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className={`${input} w-auto`}>
            <option value="">All categories</option>
            {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {(cars.isError || cats.isError) && (
          <div className="mt-4 rounded-xl border border-destructive/40 p-4 text-sm">
            <p>Could not load cars.</p>
            <button onClick={() => { void cars.refetch(); void cats.refetch(); }} className={`${btn} mt-3`}>Retry</button>
          </div>
        )}
        <ul className="mt-4 space-y-3">
          {list.map((c) => (
            <li key={c.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 rounded-xl border border-border bg-card p-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:items-center">
              <div className="h-16 w-16 overflow-hidden rounded-lg bg-secondary">{c.image_url && <img src={c.image_url} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0">
                <p className="truncate font-semibold">{c.name}</p>
                <p className="text-xs text-muted-foreground">{cats.data?.find((x) => x.id === c.category_id)?.name ?? "No category"} · {formatINR(c.price)} · Qty: {c.quantity}</p>
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                <select value={c.stock} disabled={pendingIds.has(c.id)} onChange={(e) => update(c.id, { stock: e.target.value })} className={`${input} w-auto py-1`}>
                  {STOCK_OPTIONS.map((s) => <option key={s}>{s}</option>)}
                </select>
                <button disabled={pendingIds.has(c.id)} onClick={() => onPriceClick(c.id, c.price)} className="rounded-full border border-border px-3 py-1 text-xs hover:border-primary disabled:opacity-50">Price</button>
                <button disabled={pendingIds.has(c.id)} onClick={() => onQtyClick(c.id, c.quantity)} className="rounded-full border border-border px-3 py-1 text-xs hover:border-primary disabled:opacity-50">Qty</button>
                <button disabled={pendingIds.has(c.id)} onClick={() => remove(c.id)} className="rounded-full border border-border px-3 py-1 text-xs text-destructive hover:border-destructive disabled:opacity-50">Delete</button>
              </div>
            </li>
          ))}
          {cars.isSuccess && !cars.isError && !cats.isError && list.length === 0 && <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No cars yet. Add your first one.</li>}
        </ul>
      </div>
    </div>
  );
}

function CategoriesAdmin() {
  const qc = useQueryClient();
  const cats = useQuery(categoriesQuery);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const refresh = () => qc.invalidateQueries({ queryKey: categoriesQuery.queryKey });

  function markPending(id: string, on: boolean) {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    if (busy) return;
    e.preventDefault();
    if (cats.isError) { setMsg("Could not load categories — retry loading first"); return; }
    const form = e.currentTarget;
    const f = new FormData(form);
    const name = z.string().trim().min(1).max(60).safeParse(f.get("name"));
    if (!name.success) { setMsg("Enter a category name"); return; }
    setBusy(true); setMsg(null);
    try {
      const file = f.get("image");
      const image_url = file instanceof File && file.size > 0 ? await uploadMedia(file, "categories") : null;
      const { data, error } = await supabase.from("categories").insert({ name: name.data, image_url, sort_order: (cats.data?.length ?? 0) + 1 }).select("id");
      if (error) throw error;
      if (!data?.length) { setMsg("Category not found or no permission — refresh"); return; }
      form.reset(); refresh(); setMsg("Category added ✓");
    } catch (err) { console.error(err); setMsg(messageFromUnknownError(err)); } finally { setBusy(false); }
  }
  async function setImage(id: string, file: File) {
    if (pendingIds.has(id)) return;
    markPending(id, true);
    try {
      const image_url = await uploadMedia(file, "categories");
      const { data, error } = await supabase.from("categories").update({ image_url }).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) { setMsg("Category not found or no permission — refresh"); refresh(); return; }
      refresh();
    } catch (err) { console.error(err); alert("Something went wrong. Please try again."); } finally { markPending(id, false); }
  }
  async function remove(id: string) {
    if (pendingIds.has(id)) return;
    if (!confirm("Delete this category? Cars in it will stay but lose their category.")) return;
    markPending(id, true);
    try {
      const { data, error } = await supabase.from("categories").delete().eq("id", id).select("id");
      if (error) { console.error(error); alert("Something went wrong. Please try again."); }
      else if (!data?.length) setMsg("Category not found or no permission — refresh");
    } finally {
      markPending(id, false);
      refresh(); qc.invalidateQueries({ queryKey: carsQuery.queryKey });
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form onSubmit={add} className="space-y-3 rounded-2xl border border-border bg-card p-5 lg:self-start">
        <h2 className="font-display text-2xl">Add a category</h2>
        <input name="name" placeholder="e.g. Majorette" className={input} required disabled={cats.isError} />
        <label className="block text-sm text-muted-foreground">Cover photo
          <input name="image" type="file" accept="image/*" disabled={cats.isError} className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-foreground" />
        </label>
        {msg && <p className="text-sm text-primary">{msg}</p>}
        <button disabled={busy || cats.isError} className={`${btn} w-full`}>{busy ? "Saving…" : "Add category"}</button>
      </form>
      <div className="min-w-0">
        {cats.isError && (
          <div className="mb-4 rounded-xl border border-destructive/40 p-4 text-sm">
            <p>Could not load categories.</p>
            <button onClick={() => { void cats.refetch(); }} className={`${btn} mt-3`}>Retry</button>
          </div>
        )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {(cats.data ?? []).map((c) => (
          <li key={c.id} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="relative aspect-[16/9] bg-secondary">
              {c.image_url && <img src={c.image_url} alt="" className="h-full w-full object-cover" />}
              <span className="absolute inset-0 grid place-items-center bg-background/40 font-display text-2xl">{c.name}</span>
            </div>
            <div className="flex items-center justify-between gap-2 p-3">
              <label className={`rounded-full border border-border px-3 py-1 text-xs hover:border-primary ${pendingIds.has(c.id) ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
                {c.image_url ? "Change photo" : "Add photo"}
                <input type="file" accept="image/*" className="hidden" disabled={pendingIds.has(c.id)} onChange={(e) => { const f = e.target.files?.[0]; if (f) setImage(c.id, f); e.target.value = ""; }} />
              </label>
              <button onClick={() => remove(c.id)} disabled={pendingIds.has(c.id)} className="rounded-full border border-border px-3 py-1 text-xs text-destructive hover:border-destructive disabled:opacity-50">Delete</button>
            </div>
          </li>
        ))}
        {cats.isSuccess && !cats.isError && !cats.data?.length && <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:col-span-2">No categories yet. Add your first one.</li>}
      </ul>
      </div>
    </div>
  );
}

function VideoAdmin() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQuery);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function upload(file: File) {
    if (busy) return;
    if (file.size > 50 * 1024 * 1024) { setMsg("Video must be under 50 MB"); return; }
    setBusy(true); setMsg(null);
    try {
      const url = await uploadMedia(file, "video");
      const { data, error } = await supabase.from("site_settings").update({ hero_video_url: url, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
      if (error) throw error;
      if (!data?.length) { setMsg("Video not found or no permission — refresh"); return; }
      qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
      setMsg("Homepage video updated ✓");
    } catch (err) { console.error(err); setMsg(messageFromUnknownError(err)); } finally { setBusy(false); }
  }
  async function clear() {
    if (!confirm("Remove homepage video?")) return;
    setBusy(true); setMsg(null);
    try {
      const { data, error } = await supabase.from("site_settings").update({ hero_video_url: null }).eq("id", 1).select("id");
      if (error) { console.error(error); setMsg("Something went wrong. Please try again."); return; }
      if (!data?.length) { setMsg("Video not found or no permission — refresh"); return; }
      qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
      setMsg("Video removed");
    } catch (err) { console.error(err); setMsg(messageFromUnknownError(err)); } finally { setBusy(false); }
  }

  const url = settings.data?.hero_video_url;
  return (
    <div className="max-w-2xl space-y-4 rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-2xl">Homepage video</h2>
      <p className="text-sm text-muted-foreground">This plays silently on a loop at the top of the homepage. Use an MP4 under 50 MB; a short 10–30 second clip works best.</p>
      {settings.isError ? (
        <div className="rounded-xl border border-destructive/40 p-4 text-sm" role="alert">
          <p>Could not load the current video. Please try again.</p>
          <button onClick={() => { void settings.refetch(); }} className={`${btn} mt-3`}>Retry</button>
        </div>
      ) : url ? <video src={url} controls muted className="aspect-video w-full rounded-xl bg-background object-cover" /> : <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No video yet</p>}
      <div className="flex flex-wrap gap-3">
        <label className={`${btn} cursor-pointer`}>
          {busy ? "Uploading…" : url ? "Replace video" : "Upload video"}
          <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" disabled={busy || settings.isError} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
        </label>
        {url && <button onClick={clear} disabled={busy || settings.isError} className="rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50">Remove</button>}
      </div>
      {msg && <p className="text-sm text-primary">{msg}</p>}
    </div>
  );
}

function OrdersAdmin() {
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: ["admin-orders"], queryFn: () => fetchOrders() });
  const profiles = useQuery(adminProfilesQuery);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [billOrderId, setBillOrderId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"All" | (typeof ORDER_STATUSES)[number]>("All");

  const allOrders = orders.data ?? [];
  const filteredOrders = statusFilter === "All"
    ? allOrders
    : allOrders.filter((order) => order.status === statusFilter);
  const countFor = (status: "All" | (typeof ORDER_STATUSES)[number]) =>
    status === "All" ? allOrders.length : allOrders.filter((order) => order.status === status).length;

  async function updateStatus(id: string, status: string) {
    if (!(ORDER_STATUSES as readonly string[]).includes(status)) { alert("Invalid order status"); return; }
    setPendingId(id);
    try {
      const { data, error } = await supabase.from("orders").update({ status, updated_at: new Date().toISOString() }).eq("id", id).select("id");
      if (error) { console.error(error); alert("Something went wrong. Please try again."); return; }
      if (!data?.length) { alert("Order not found or no permission — refresh"); return; }
    } finally {
      setPendingId(null);
      qc.invalidateQueries({ queryKey: ["admin-orders"] });
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="font-display text-3xl">Customer orders</h2><p className="mt-1 text-sm text-muted-foreground">Contact customers and update each order as it moves towards delivery.</p></div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm">{filteredOrders.length} order{filteredOrders.length === 1 ? "" : "s"}</span>
      </div>
      <div className="mt-5 flex gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible">
        {(["All", ...ORDER_STATUSES] as const).map((status) => {
          const active = statusFilter === status;
          const count = countFor(status);
          return (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm transition ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:border-primary"
              }`}
            >
              <span>{status}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                  active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
      {(orders.isError || profiles.isError) ? (
        <div className="mt-6 rounded-2xl border border-destructive/40 p-6 text-sm">
          <p>Could not load orders.</p>
          <button onClick={() => { void orders.refetch(); void profiles.refetch(); }} className={`${btn} mt-3`}>Retry</button>
        </div>
      ) : orders.isLoading ? <p className="mt-6 text-muted-foreground">Loading orders…</p> : !filteredOrders.length ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {statusFilter === "All" ? "No customer orders yet." : `No ${statusFilter} orders right now.`}
        </p>
      ) : (
        <div className="mt-6 space-y-4">{filteredOrders.map((order) => {
          const email = profiles.data?.find((profile) => profile.id === order.user_id)?.email;
          return (
            <article key={order.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="font-display text-2xl">Order #{order.order_number}</h3><p className="mt-1 text-xs text-muted-foreground">{new Date(order.created_at).toLocaleString("en-IN")}</p></div>
                <strong className="font-display text-2xl text-primary">{formatINR(order.total)}</strong>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-secondary p-4 text-sm">
                  <p className="font-semibold">{order.full_name}</p>
                  <a href={`tel:${order.phone.replace(/[^+\d]/g,"")}`} className="mt-1 block text-primary">{order.phone}</a>
                  {email && <p className="mt-1 break-all text-xs text-muted-foreground">{email}</p>}
                  <p className="mt-3 leading-6 text-muted-foreground">{order.address}<br />{order.city}, {order.state} — {order.postal_code}</p>
                </div>
                <div>
                  <ul className="space-y-3 text-sm">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/40 p-2.5">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-secondary sm:h-16 sm:w-16">
                          {item.image_url ? (
                            <button
                              type="button"
                              onClick={() => setPreviewImage({ url: item.image_url!, name: item.car_name })}
                              aria-label={`View full photo of ${item.car_name}`}
                              className="block h-full w-full cursor-zoom-in"
                            >
                              <img src={item.image_url} alt={item.car_name} loading="lazy" className="h-full w-full object-cover transition hover:scale-105" />
                            </button>
                          ) : (
                            <div className="grid h-full place-items-center text-[10px] text-muted-foreground">No photo</div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{item.car_name}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{formatINR(item.unit_price)} × {item.quantity}</p>
                        </div>
                        <span className="shrink-0 font-semibold">{formatINR(item.unit_price * item.quantity)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-muted-foreground">Online payment: <strong className="text-foreground">{order.payment_status}</strong></p>
                  {order.razorpay_payment_id && (
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      Payment ID: <strong className="select-all font-mono text-foreground">{order.razorpay_payment_id}</strong>
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <label className="flex flex-wrap items-center gap-3 text-sm">Order status
                  <select value={order.status} disabled={pendingId === order.id} onChange={(event) => updateStatus(order.id, event.target.value)} className={`${input} w-auto`}>
                    {ORDER_STATUSES.map((status) => <option key={status}>{status}</option>)}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setBillOrderId(order.id)}
                  className="inline-flex items-center gap-2 rounded-full border border-primary px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-primary hover:text-primary-foreground sm:text-sm"
                >
                  <FileText className="h-4 w-4" />
                  View bill
                </button>
              </div>
            </article>
          );
        })}</div>
      )}
      {(() => {
        const activeOrder = billOrderId ? orders.data?.find((o) => o.id === billOrderId) : undefined;
        if (!activeOrder) return null;
        const email = profiles.data?.find((profile) => profile.id === activeOrder.user_id)?.email;
        return <OrderBillModal order={activeOrder} customerEmail={email} onClose={() => setBillOrderId(null)} />;
      })()}
      {previewImage && (
        <ImageLightbox
          url={previewImage.url}
          name={previewImage.name}
          onClose={() => setPreviewImage(null)}
        />
      )}
    </section>
  );
}

function CustomersAdmin() {
  const profiles = useQuery(adminProfilesQuery);
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="font-display text-3xl">Registered customers</h2><p className="mt-1 text-sm text-muted-foreground">Everyone who has signed in, including customers who have not ordered yet.</p></div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm">{profiles.data?.length ?? 0} customers</span>
      </div>
      {profiles.isError ? (
        <div className="mt-6 rounded-2xl border border-destructive/40 p-6 text-sm">
          <p>Could not load customers.</p>
          <button onClick={() => { void profiles.refetch(); }} className={`${btn} mt-3`}>Retry</button>
        </div>
      ) : profiles.isLoading ? <p className="mt-6 text-muted-foreground">Loading customers…</p> : !profiles.data?.length ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">No registered customers yet.</p>
      ) : (
        <div className="mt-6 grid gap-3 md:grid-cols-2">{profiles.data.map((profile) => {
          const complete = isProfileComplete(profile);
          return (
          <article key={profile.id} className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><h3 className="truncate font-semibold">{profile.full_name || "Details not completed"}</h3><p className="truncate text-xs text-muted-foreground">{profile.email}</p></div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${complete ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{complete ? "Details saved" : "Signed in"}</span>
            </div>
            <div className="mt-3 text-sm">
              {profile.phone ? <a href={`tel:${profile.phone.replace(/[^+\d]/g,"")}`} className="text-primary">{profile.phone}</a> : <p className="text-muted-foreground">No phone saved</p>}
              <p className="mt-2 leading-6 text-muted-foreground">{profile.address ? <>{profile.address}<br />{profile.city}, {profile.state} — {profile.postal_code}</> : "No delivery address saved"}</p>
              <p className="mt-3 text-xs text-muted-foreground">Joined {new Date(profile.created_at).toLocaleDateString("en-IN")}</p>
            </div>
          </article>
          );
        })}</div>
      )}
    </section>
  );
}
