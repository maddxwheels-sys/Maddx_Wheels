import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  categoriesQuery,
  deleteMediaByPath,
  deleteMediaByUrl,
  fetchCarsPage,
  settingsQuery,
  STOCK_OPTIONS,
  uploadMedia,
  uploadMediaWithPath,
  type Car,
} from "@/lib/shop";
import { formatDateIST, formatDateTimeIST, formatINR } from "@/lib/format";
import { SiteHeader } from "@/components/SiteHeader";
import { OrderBillModal } from "@/components/OrderBillModal";
import { ImageLightbox } from "@/components/ImageLightbox";
import { CarPhotoPicker } from "@/components/CarPhotoPicker";
import { Pagination } from "@/components/Pagination";
import { RowsSkeleton } from "@/components/Skeleton";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ADMIN_EMAIL,
  fetchOrderStatusCounts,
  fetchOrdersPage,
  fetchProfilesByIds,
  fetchProfilesPage,
  getOrderPriceBreakdown,
  isAdminEmail,
  isProfileComplete,
  ORDER_STATUSES,
  type OrderStatus,
} from "@/lib/commerce";

const ADMIN_TABS = ["cars", "orders", "customers", "categories", "video"] as const;
type AdminTab = (typeof ADMIN_TABS)[number];

export const Route = createFileRoute("/admin")({
  validateSearch: (search: Record<string, unknown>): { tab?: AdminTab } =>
    typeof search["tab"] === "string" && (ADMIN_TABS as readonly string[]).includes(search["tab"])
      ? { tab: search["tab"] as AdminTab }
      : {},
  head: () => ({
    meta: [
      { title: "Shop dashboard — Maddx Wheels" },
      {
        name: "description",
        content:
          "Manage Maddx Wheels cars, customer orders, registered customers and the homepage video.",
      },
      { property: "og:title", content: "Maddx Wheels shop dashboard" },
      {
        property: "og:description",
        content: "Private management area for the Maddx Wheels shop owner.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

const input =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary";
const btn =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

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

function useDebounced(value: string, delay = 300): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function AdminPage() {
  const qc = useQueryClient();
  const { tab } = Route.useSearch();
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
        toast.error("Could not sign out. Please try again.");
        return;
      }
      await qc.cancelQueries();
      qc.clear();
    } catch (error) {
      console.error(error);
      toast.error("Could not sign out. Please try again.");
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
    supabase.auth
      .getUser()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && error.name !== "AuthSessionMissingError") {
          console.error(error);
          setAuthLoadError(true);
          return;
        }
        setUser(data.user);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setAuthLoadError(true);
      })
      .finally(() => setReady(true));
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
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
    Promise.resolve(
      supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle(),
    )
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
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.email, roleRetry]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {!ready ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : !user && authLoadError ? (
          <div className="rounded-2xl border border-border p-6">
            <p role="alert">Could not load your session. Please retry.</p>
            <button className={`${btn} mt-4`} onClick={() => window.location.reload()}>
              Retry
            </button>
          </div>
        ) : !user ? (
          <AuthForm />
        ) : isAdmin === null ? (
          <p className="text-muted-foreground">Checking access…</p>
        ) : !isAdmin ? (
          <div className="rounded-2xl border border-border p-6">
            {roleError ? (
              <>
                <p>{roleError}</p>
                <button
                  className={`${btn} mt-4`}
                  onClick={() => {
                    setRoleError(null);
                    setIsAdmin(null);
                    setRoleRetry((c) => c + 1);
                  }}
                >
                  Retry
                </button>
              </>
            ) : (
              <p>This account ({user.email}) is not the shop owner account.</p>
            )}
            <button className={`${btn} mt-4`} onClick={signOutAll} disabled={signingOut}>
              Sign out
            </button>
          </div>
        ) : (
          <Dashboard
            email={user.email ?? ""}
            tab={tab ?? "cars"}
            onSignOut={signOutAll}
            signingOut={signingOut}
          />
        )}
      </div>
    </main>
  );
}

const otpSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^\d{6,8}$/, "Enter the 6-digit OTP sent to your email."),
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
        setMsg(
          "Supabase email rate limit reached (2 emails/hour on default SMTP). Wait a bit, use Custom SMTP in Supabase Settings, or enter your last OTP below.",
        );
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
      <form
        onSubmit={sendOtp}
        className="mx-auto mt-10 max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6"
      >
        <h1 className="font-display text-3xl">Shop dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Sign in with a one-time code sent to the owner account.
        </p>
        <input
          name="email"
          type="email"
          value={ADMIN_EMAIL}
          readOnly
          aria-label="Admin email"
          className={`${input} cursor-not-allowed opacity-80`}
        />
        {msg && (
          <p role="alert" className="text-sm text-destructive">
            {msg}
          </p>
        )}
        <button disabled={busy || cooldown > 0} className={`${btn} w-full`}>
          {busy ? "Sending OTP…" : cooldown > 0 ? `Wait ${cooldown}s` : "Send OTP"}
        </button>
        <button
          type="button"
          onClick={() => {
            setStep("verify");
            setMsg(null);
          }}
          className="min-h-11 w-full text-sm text-muted-foreground hover:text-primary"
        >
          Already have a code? Enter OTP
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={verifyOtp}
      className="mx-auto mt-10 max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6"
    >
      <h1 className="font-display text-3xl">Enter OTP</h1>
      <p className="text-sm text-muted-foreground">
        Enter the verification code sent to {ADMIN_EMAIL}.
      </p>
      <label className="block text-xs font-medium" htmlFor="admin-otp">
        One-time code
        <input
          id="admin-otp"
          name="otp"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="6-digit OTP"
          maxLength={8}
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          className={`${input} mt-1 text-center tracking-[0.3em]`}
          required
        />
      </label>
      {msg && (
        <p role="alert" className="text-sm text-destructive">
          {msg}
        </p>
      )}
      <button disabled={busy || lockRemainingSeconds > 0} className={`${btn} w-full`}>
        {busy
          ? "Verifying…"
          : lockRemainingSeconds > 0
            ? `Try again in ${lockRemainingSeconds}s`
            : "Verify & Sign in"}
      </button>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <button
          type="button"
          disabled={busy || cooldown > 0}
          onClick={() => sendOtp()}
          className="min-h-11 hover:text-primary disabled:opacity-50"
        >
          {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setStep("request");
            setOtp("");
            setMsg(null);
          }}
          className="min-h-11 hover:text-primary"
        >
          Back
        </button>
      </div>
    </form>
  );
}

function DashboardTotals() {
  const counts = useQuery({
    queryKey: ["order-status-counts"],
    queryFn: fetchOrderStatusCounts,
    staleTime: 30_000,
  });
  const cars = useQuery({
    queryKey: ["dash-cars-total"],
    queryFn: () => fetchCarsPage({ page: 1, pageSize: 1 }),
    staleTime: 30_000,
  });
  const customers = useQuery({
    queryKey: ["dash-customers-total"],
    queryFn: () => fetchProfilesPage({ page: 1, pageSize: 1 }),
    staleTime: 30_000,
  });
  const cards = [
    { label: "Cars in garage", value: cars.data?.total },
    { label: "Total orders", value: counts.data?.All },
    { label: "New (Placed)", value: counts.data?.Placed },
    { label: "Delivered", value: counts.data?.Delivered },
    { label: "Customers", value: customers.data?.total },
  ];
  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-live="polite">
      {cards.map((c) => (
        <div key={c.label} className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{c.label}</p>
          <p className="mt-1 font-display text-3xl">{c.value ?? "—"}</p>
        </div>
      ))}
    </div>
  );
}

function Dashboard({
  email,
  tab,
  onSignOut,
  signingOut,
}: {
  email: string;
  tab: AdminTab;
  onSignOut: () => void | Promise<void>;
  signingOut?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl">Shop dashboard</h1>
          <p className="truncate text-sm text-muted-foreground">{email}</p>
        </div>
        <button
          className="min-h-11 rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50"
          onClick={onSignOut}
          disabled={signingOut}
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
      <DashboardTotals />
      <div
        className="mt-6 flex gap-2 overflow-x-auto"
        role="tablist"
        aria-label="Dashboard sections"
      >
        {ADMIN_TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => void navigate({ to: "/admin", search: { tab: t } })}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 py-1.5 text-sm capitalize ${tab === t ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
          >
            {t === "video" ? "Homepage video" : t}
          </button>
        ))}
      </div>
      <div className="mt-6">
        {tab === "cars" ? (
          <CarsAdmin />
        ) : tab === "orders" ? (
          <OrdersAdmin />
        ) : tab === "customers" ? (
          <CustomersAdmin />
        ) : tab === "categories" ? (
          <CategoriesAdmin />
        ) : (
          <VideoAdmin />
        )}
      </div>
    </div>
  );
}

const carSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  category_id: z.string().uuid("Pick a category"),
  price: z.coerce.number().min(0, "Price must be 0 or more").max(10000000),
  quantity: z.coerce.number().int().min(0, "Quantity must be 0 or more").max(10000),
  description: z.string().trim().max(1000).optional(),
  stock: z.enum(STOCK_OPTIONS),
});

const CARS_PAGE_SIZE = 20;

function CarsAdmin() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cats = useQuery(categoriesQuery);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput);
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);

  const cars = useQuery({
    queryKey: ["admin-cars", filter || "all", search, page],
    queryFn: () =>
      fetchCarsPage({ categoryId: filter || undefined, search, page, pageSize: CARS_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });
  const list = cars.data?.cars ?? [];
  const total = cars.data?.total ?? 0;

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  function markPending(id: string, on: boolean) {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin-cars"] });
    qc.invalidateQueries({ queryKey: ["dash-cars-total"] });
    qc.invalidateQueries({ queryKey: ["cars-page"] });
    qc.invalidateQueries({ queryKey: ["home-cars"] });
  };

  async function add(e: FormEvent<HTMLFormElement>) {
    if (busy) return;
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const p = carSchema.safeParse({
      name: f.get("name"),
      category_id: f.get("category_id"),
      price: f.get("price"),
      quantity: f.get("quantity"),
      description: f.get("description") || undefined,
      stock: f.get("stock"),
    });
    if (!p.success) {
      setMsg(p.error.issues[0]?.message ?? "Check the form");
      return;
    }
    setBusy(true);
    setMsg(null);
    let uploadedPath: string | null = null;
    try {
      const file = selectedPhoto ?? f.get("image");
      let image_url: string | null = null;
      if (file instanceof File && file.size > 0) {
        const uploaded = await uploadMediaWithPath(file, "cars");
        image_url = uploaded.url;
        uploadedPath = uploaded.path;
      }
      const stock = p.data.quantity === 0 ? "Sold out" : p.data.stock;
      const { data, error } = await supabase
        .from("cars")
        .insert({ ...p.data, stock, description: p.data.description ?? null, image_url })
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        await deleteMediaByPath(uploadedPath);
        toast.error("Car not found or no permission — refresh");
        return;
      }
      uploadedPath = null;
      form.reset();
      setSelectedPhoto(null);
      setMsg("Car added ✓");
      toast.success("Car added ✓");
      invalidate();
    } catch (err) {
      console.error(err);
      await deleteMediaByPath(uploadedPath);
      setMsg(messageFromUnknownError(err));
      toast.error(messageFromUnknownError(err));
    } finally {
      setBusy(false);
    }
  }

  /** Update a car; when `expectedUpdatedAt` is known, refuse to overwrite a newer edit. */
  async function updateCar(
    car: Car,
    patch: {
      stock?: string;
      price?: number;
      quantity?: number;
      name?: string;
      category_id?: string;
      description?: string | null;
      image_url?: string | null;
    },
  ): Promise<boolean> {
    markPending(car.id, true);
    try {
      let query = supabase.from("cars").update(patch).eq("id", car.id);
      if (car.updated_at) query = query.eq("updated_at", car.updated_at);
      const { data, error } = await query.select("id");
      if (error) {
        console.error(error);
        toast.error("Something went wrong. Please try again.");
        return false;
      }
      if (!data?.length) {
        toast.error("This car was changed by someone else — refreshed.");
        invalidate();
        return false;
      }
      return true;
    } finally {
      markPending(car.id, false);
      invalidate();
    }
  }

  async function remove(car: Car) {
    const ok = await confirm({
      title: "Delete car?",
      description: `Delete “${car.name}”? This cannot be undone. Past orders keep their snapshot.`,
      confirmLabel: "Delete car",
      cancelLabel: "Cancel",
      destructive: true,
    });
    if (!ok) return;
    markPending(car.id, true);
    try {
      const { data, error } = await supabase.from("cars").delete().eq("id", car.id).select("id");
      if (error) {
        console.error(error);
        toast.error("Something went wrong. Please try again.");
        return;
      }
      if (!data?.length) {
        toast.error("Car not found or no permission — refresh");
        return;
      }
      await deleteMediaByUrl(car.image_url);
      toast.success("Car deleted");
    } finally {
      markPending(car.id, false);
      invalidate();
    }
  }

  async function saveMini(car: Car, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const price = Number(f.get("price"));
    const quantity = Number(f.get("quantity"));
    if (!Number.isFinite(price) || price < 0 || price > 10000000) {
      toast.error("Enter a valid price");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 10000) {
      toast.error("Enter a valid quantity");
      return;
    }
    if (quantity === 0 && car.quantity !== 0) {
      const ok = await confirm({
        title: "Mark as Sold out?",
        description: "Set quantity to 0? The car will be marked Sold out (not deleted).",
        confirmLabel: "Set to 0",
        cancelLabel: "Cancel",
      });
      if (!ok) return;
      if (await updateCar(car, { price, quantity: 0, stock: "Sold out" }))
        toast.success("Saved — marked Sold out");
      return;
    }
    if (await updateCar(car, { price, quantity })) toast.success("Saved ✓");
  }

  async function saveEdit(car: Car, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const p = carSchema.safeParse({
      name: f.get("name"),
      category_id: f.get("category_id"),
      price: f.get("price"),
      quantity: f.get("quantity"),
      description: f.get("description") || undefined,
      stock: f.get("stock"),
    });
    if (!p.success) {
      toast.error(p.error.issues[0]?.message ?? "Check the form");
      return;
    }
    let uploadedPath: string | null = null;
    let newUrl: string | null = null;
    try {
      const file = f.get("image");
      if (file instanceof File && file.size > 0) {
        const uploaded = await uploadMediaWithPath(file, "cars");
        newUrl = uploaded.url;
        uploadedPath = uploaded.path;
      }
      const patch: {
        stock?: string;
        price?: number;
        quantity?: number;
        name?: string;
        category_id?: string;
        description?: string | null;
        image_url?: string | null;
      } = {
        ...p.data,
        description: p.data.description ?? null,
      };
      if (p.data.quantity === 0) patch.stock = "Sold out";
      if (newUrl) patch.image_url = newUrl;
      const ok = await updateCar(car, patch);
      if (!ok) {
        await deleteMediaByPath(uploadedPath);
        return;
      }
      if (newUrl) await deleteMediaByUrl(car.image_url);
      setEditingId(null);
      toast.success("Car updated ✓");
    } catch (err) {
      console.error(err);
      await deleteMediaByPath(uploadedPath);
      toast.error(messageFromUnknownError(err));
    }
  }

  const hasFilters = !!filter || !!search;

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form
        onSubmit={add}
        className="space-y-3 rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-24 lg:self-start"
      >
        <h2 className="font-display text-2xl">Add a car</h2>
        <label className="block text-xs font-medium" htmlFor="car-name">
          Car name
          <input
            id="car-name"
            name="name"
            placeholder="Car name"
            className={`${input} mt-1`}
            required
            disabled={cats.isError}
          />
        </label>
        <label className="block text-xs font-medium" htmlFor="car-category">
          Category
          <select
            id="car-category"
            name="category_id"
            className={`${input} mt-1`}
            required
            defaultValue=""
            disabled={cats.isError}
          >
            <option value="" disabled>
              Category
            </option>
            {(cats.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className="block text-xs font-medium" htmlFor="car-price">
            Price (₹)
            <input
              id="car-price"
              name="price"
              type="number"
              min="0"
              step="1"
              className={`${input} mt-1`}
              required
              disabled={cats.isError}
            />
          </label>
          <label className="block text-xs font-medium" htmlFor="car-qty">
            Qty
            <input
              id="car-qty"
              name="quantity"
              type="number"
              min="0"
              step="1"
              defaultValue="1"
              className={`${input} mt-1`}
              required
              disabled={cats.isError}
            />
          </label>
          <label className="block text-xs font-medium" htmlFor="car-stock">
            Stock
            <select
              id="car-stock"
              name="stock"
              className={`${input} mt-1`}
              defaultValue="In stock"
              disabled={cats.isError}
            >
              {STOCK_OPTIONS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-xs font-medium" htmlFor="car-desc">
          Description (optional)
          <textarea
            id="car-desc"
            name="description"
            rows={3}
            className={`${input} mt-1`}
            disabled={cats.isError}
          />
        </label>
        <CarPhotoPicker
          value={selectedPhoto}
          onChange={setSelectedPhoto}
          disabled={busy || cats.isError}
        />
        {msg && (
          <p role="status" className="text-sm text-primary">
            {msg}
          </p>
        )}
        <button disabled={busy || cats.isError} aria-busy={busy} className={`${btn} w-full`}>
          {busy ? "Uploading…" : "Add car"}
        </button>
      </form>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl">
            Your cars <span aria-live="polite">({total})</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search cars…"
              aria-label="Search cars"
              className={`${input} min-h-11 w-44`}
            />
            <label className="sr-only" htmlFor="admin-car-filter">
              Filter by category
            </label>
            <select
              id="admin-car-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className={`${input} min-h-11 w-auto`}
            >
              <option value="">All categories</option>
              {(cats.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {(cars.isError || cats.isError) && (
          <div className="mt-4 rounded-xl border border-destructive/40 p-4 text-sm" role="alert">
            <p>Could not load cars.</p>
            <button
              onClick={() => {
                void cars.refetch();
                void cats.refetch();
              }}
              className={`${btn} mt-3`}
            >
              Retry
            </button>
          </div>
        )}
        {cars.isLoading ? <RowsSkeleton rows={4} label="Loading cars…" /> : null}
        <ul className="mt-4 space-y-3">
          {list.map((c) => (
            <li key={c.id} className="rounded-xl border border-border bg-card p-3">
              <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:items-center">
                <div className="h-16 w-16 overflow-hidden rounded-lg bg-secondary">
                  {c.image_url && (
                    <img
                      src={c.image_url}
                      alt={c.name}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {cats.data?.find((x) => x.id === c.category_id)?.name ?? "No category"} ·{" "}
                    {formatINR(c.price)} · Qty: {c.quantity}
                    {c.updated_at ? ` · Updated ${formatDateTimeIST(c.updated_at)}` : ""}
                  </p>
                </div>
                <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                  <label className="sr-only" htmlFor={`stock-${c.id}`}>
                    Stock for {c.name}
                  </label>
                  <select
                    id={`stock-${c.id}`}
                    value={c.stock}
                    disabled={pendingIds.has(c.id)}
                    onChange={(e) => void updateCar(c, { stock: e.target.value })}
                    className={`${input} min-h-11 w-auto py-1`}
                  >
                    {STOCK_OPTIONS.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  <button
                    disabled={pendingIds.has(c.id)}
                    onClick={() => setEditingId(editingId === c.id ? null : c.id)}
                    aria-expanded={editingId === c.id}
                    className="inline-flex min-h-11 items-center rounded-full border border-border px-3 py-1 text-xs hover:border-primary disabled:opacity-50"
                  >
                    Edit details
                  </button>
                  <button
                    disabled={pendingIds.has(c.id)}
                    onClick={() => void remove(c)}
                    className="inline-flex min-h-11 items-center rounded-full border border-border px-3 py-1 text-xs text-destructive hover:border-destructive disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
              {editingId === c.id ? (
                <form
                  key={`${c.id}-${c.updated_at ?? ""}`}
                  onSubmit={(e) => void saveEdit(c, e)}
                  className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2"
                >
                  <label className="block text-xs font-medium" htmlFor={`edit-name-${c.id}`}>
                    Name
                    <input
                      id={`edit-name-${c.id}`}
                      name="name"
                      defaultValue={c.name}
                      className={`${input} mt-1`}
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium" htmlFor={`edit-cat-${c.id}`}>
                    Category
                    <select
                      id={`edit-cat-${c.id}`}
                      name="category_id"
                      defaultValue={c.category_id ?? ""}
                      className={`${input} mt-1`}
                      required
                    >
                      <option value="" disabled>
                        Category
                      </option>
                      {(cats.data ?? []).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-medium" htmlFor={`edit-price-${c.id}`}>
                    Price (₹)
                    <input
                      id={`edit-price-${c.id}`}
                      name="price"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={c.price}
                      className={`${input} mt-1`}
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium" htmlFor={`edit-qty-${c.id}`}>
                    Quantity (0 = Sold out)
                    <input
                      id={`edit-qty-${c.id}`}
                      name="quantity"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={c.quantity}
                      className={`${input} mt-1`}
                      required
                    />
                  </label>
                  <label
                    className="block text-xs font-medium sm:col-span-2"
                    htmlFor={`edit-desc-${c.id}`}
                  >
                    Description
                    <textarea
                      id={`edit-desc-${c.id}`}
                      name="description"
                      rows={2}
                      defaultValue={c.description ?? ""}
                      className={`${input} mt-1`}
                    />
                  </label>
                  <label className="block text-sm text-muted-foreground sm:col-span-2">
                    Replace photo (optional)
                    <input
                      name="image"
                      type="file"
                      accept="image/*"
                      className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-foreground"
                    />
                  </label>
                  <div className="flex gap-2 sm:col-span-2">
                    <button disabled={pendingIds.has(c.id)} className={btn}>
                      Save changes
                    </button>
                    <button
                      type="button"
                      disabled={pendingIds.has(c.id)}
                      onClick={() => setEditingId(null)}
                      className="inline-flex min-h-11 items-center rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  key={`mini-${c.id}-${c.updated_at ?? ""}`}
                  onSubmit={(e) => void saveMini(c, e)}
                  className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3"
                >
                  <label className="block text-xs font-medium" htmlFor={`price-${c.id}`}>
                    Price (₹)
                    <input
                      id={`price-${c.id}`}
                      name="price"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={c.price}
                      className={`${input} mt-1 w-28`}
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium" htmlFor={`qty-${c.id}`}>
                    Qty
                    <input
                      id={`qty-${c.id}`}
                      name="quantity"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={c.quantity}
                      className={`${input} mt-1 w-24`}
                      required
                    />
                  </label>
                  <button
                    disabled={pendingIds.has(c.id)}
                    className="inline-flex min-h-11 items-center rounded-full border border-primary px-4 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                  >
                    Save price/qty
                  </button>
                </form>
              )}
            </li>
          ))}
          {cars.isSuccess && !cars.isError && list.length === 0 && (
            <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {hasFilters
                ? "No cars match this search/filter."
                : "No cars yet. Add your first one."}
              {hasFilters && (
                <span className="mt-3 block">
                  <button
                    onClick={() => {
                      setFilter("");
                      setSearchInput("");
                    }}
                    className="inline-flex min-h-11 items-center rounded-full border border-primary px-4 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                  >
                    Clear filters
                  </button>
                </span>
              )}
            </li>
          )}
        </ul>
        <Pagination
          page={page}
          totalPages={cars.data?.totalPages ?? 1}
          onPageChange={setPage}
          label="cars"
          disabled={cars.isFetching}
        />
      </div>
    </div>
  );
}

function CategoriesAdmin() {
  const qc = useQueryClient();
  const confirm = useConfirm();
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
    if (cats.isError) {
      setMsg("Could not load categories — retry loading first");
      return;
    }
    const form = e.currentTarget;
    const f = new FormData(form);
    const name = z.string().trim().min(1).max(60).safeParse(f.get("name"));
    if (!name.success) {
      setMsg("Enter a category name");
      return;
    }
    setBusy(true);
    setMsg(null);
    let uploadedPath: string | null = null;
    try {
      const file = f.get("image");
      let image_url: string | null = null;
      if (file instanceof File && file.size > 0) {
        const uploaded = await uploadMediaWithPath(file, "categories");
        image_url = uploaded.url;
        uploadedPath = uploaded.path;
      }
      const nextOrder =
        (cats.data ?? []).reduce((max, c) => Math.max(max, c.sort_order ?? 0), 0) + 1;
      const { data, error } = await supabase
        .from("categories")
        .insert({ name: name.data, image_url, sort_order: nextOrder })
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        await deleteMediaByPath(uploadedPath);
        setMsg("Category not found or no permission — refresh");
        return;
      }
      uploadedPath = null;
      form.reset();
      refresh();
      setMsg("Category added ✓");
      toast.success("Category added ✓");
    } catch (err) {
      console.error(err);
      await deleteMediaByPath(uploadedPath);
      setMsg(messageFromUnknownError(err));
    } finally {
      setBusy(false);
    }
  }
  async function setImage(id: string, file: File, oldUrl: string | null) {
    if (pendingIds.has(id)) return;
    markPending(id, true);
    let uploadedPath: string | null = null;
    try {
      const uploaded = await uploadMediaWithPath(file, "categories");
      uploadedPath = uploaded.path;
      const { data, error } = await supabase
        .from("categories")
        .update({ image_url: uploaded.url })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        await deleteMediaByPath(uploadedPath);
        setMsg("Category not found or no permission — refresh");
        refresh();
        return;
      }
      uploadedPath = null;
      await deleteMediaByUrl(oldUrl);
      refresh();
      toast.success("Category photo updated ✓");
    } catch (err) {
      console.error(err);
      await deleteMediaByPath(uploadedPath);
      toast.error(messageFromUnknownError(err));
    } finally {
      markPending(id, false);
    }
  }
  async function rename(id: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = z
      .string()
      .trim()
      .min(1)
      .max(60)
      .safeParse(new FormData(e.currentTarget).get("name"));
    if (!name.success) {
      toast.error("Enter a category name (max 60 chars)");
      return;
    }
    markPending(id, true);
    try {
      const { data, error } = await supabase
        .from("categories")
        .update({ name: name.data })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        toast.error("Category not found or no permission — refresh");
        return;
      }
      refresh();
      toast.success("Category renamed ✓");
    } catch (err) {
      console.error(err);
      toast.error("Something went wrong. Please try again.");
    } finally {
      markPending(id, false);
    }
  }
  async function remove(id: string, name: string, imageUrl: string | null) {
    if (pendingIds.has(id)) return;
    const ok = await confirm({
      title: "Delete category?",
      description: `Delete category “${name}”? Cars in it will stay but lose their category.`,
      confirmLabel: "Delete category",
      cancelLabel: "Cancel",
      destructive: true,
    });
    if (!ok) return;
    markPending(id, true);
    try {
      const { data, error } = await supabase.from("categories").delete().eq("id", id).select("id");
      if (error) {
        console.error(error);
        toast.error("Something went wrong. Please try again.");
      } else if (!data?.length) setMsg("Category not found or no permission — refresh");
      else {
        await deleteMediaByUrl(imageUrl);
        toast.success("Category deleted");
      }
    } finally {
      markPending(id, false);
      refresh();
      qc.invalidateQueries({ queryKey: ["admin-cars"] });
      qc.invalidateQueries({ queryKey: ["cars-page"] });
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form
        onSubmit={add}
        className="space-y-3 rounded-2xl border border-border bg-card p-5 lg:self-start"
      >
        <h2 className="font-display text-2xl">Add a category</h2>
        <label className="block text-xs font-medium" htmlFor="cat-name">
          Category name
          <input
            id="cat-name"
            name="name"
            placeholder="e.g. Majorette"
            className={`${input} mt-1`}
            required
            disabled={cats.isError}
          />
        </label>
        <label className="block text-sm text-muted-foreground">
          Cover photo
          <input
            name="image"
            type="file"
            accept="image/*"
            disabled={cats.isError}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-foreground"
          />
        </label>
        {msg && (
          <p role="status" className="text-sm text-primary">
            {msg}
          </p>
        )}
        <button disabled={busy || cats.isError} aria-busy={busy} className={`${btn} w-full`}>
          {busy ? "Saving…" : "Add category"}
        </button>
      </form>
      <div className="min-w-0">
        {cats.isError && (
          <div className="mb-4 rounded-xl border border-destructive/40 p-4 text-sm" role="alert">
            <p>Could not load categories.</p>
            <button
              onClick={() => {
                void cats.refetch();
              }}
              className={`${btn} mt-3`}
            >
              Retry
            </button>
          </div>
        )}
        {cats.isLoading ? <RowsSkeleton rows={3} label="Loading categories…" /> : null}
        <ul className="grid gap-3 sm:grid-cols-2">
          {(cats.data ?? []).map((c) => (
            <li key={c.id} className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="relative aspect-[16/9] bg-secondary">
                {c.image_url && (
                  <img
                    src={c.image_url}
                    alt={c.name}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute inset-0 grid place-items-center bg-background/40 font-display text-2xl">
                  {c.name}
                </span>
              </div>
              <form
                onSubmit={(e) => void rename(c.id, e)}
                className="flex items-center gap-2 p-3 pb-0"
              >
                <label className="sr-only" htmlFor={`cat-rename-${c.id}`}>
                  Rename {c.name}
                </label>
                <input
                  id={`cat-rename-${c.id}`}
                  name="name"
                  defaultValue={c.name}
                  className={`${input} min-h-11 flex-1`}
                  disabled={pendingIds.has(c.id)}
                  required
                />
                <button
                  disabled={pendingIds.has(c.id)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border px-3 py-1 text-xs hover:border-primary disabled:opacity-50"
                >
                  Rename
                </button>
              </form>
              <div className="flex items-center justify-between gap-2 p-3">
                <label
                  className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-3 py-1 text-xs hover:border-primary ${pendingIds.has(c.id) ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  {c.image_url ? "Change photo" : "Add photo"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={pendingIds.has(c.id)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void setImage(c.id, f, c.image_url);
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  onClick={() => void remove(c.id, c.name, c.image_url)}
                  disabled={pendingIds.has(c.id)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border px-3 py-1 text-xs text-destructive hover:border-destructive disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
          {cats.isSuccess && !cats.isError && !cats.data?.length && (
            <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground sm:col-span-2">
              No categories yet. Add your first one.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

function VideoAdmin() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const settings = useQuery(settingsQuery);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function upload(file: File) {
    if (busy) return;
    if (file.size > 50 * 1024 * 1024) {
      setMsg("Video must be under 50 MB");
      return;
    }
    setBusy(true);
    setMsg(null);
    const oldUrl = settings.data?.hero_video_url ?? null;
    let uploadedPath: string | null = null;
    try {
      const uploaded = await uploadMediaWithPath(file, "video");
      uploadedPath = uploaded.path;
      const { data, error } = await supabase
        .from("site_settings")
        .update({ hero_video_url: uploaded.url, updated_at: new Date().toISOString() })
        .eq("id", 1)
        .select("id");
      if (error) throw error;
      if (!data?.length) {
        await deleteMediaByPath(uploadedPath);
        setMsg("Video not found or no permission — refresh");
        return;
      }
      uploadedPath = null;
      await deleteMediaByUrl(oldUrl);
      qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
      setMsg("Homepage video updated ✓");
      toast.success("Homepage video updated ✓");
    } catch (err) {
      console.error(err);
      await deleteMediaByPath(uploadedPath);
      setMsg(messageFromUnknownError(err));
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    const ok = await confirm({
      title: "Remove homepage video?",
      description: "Remove homepage video? You can upload a new video anytime.",
      confirmLabel: "Remove video",
      cancelLabel: "Cancel",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    const oldUrl = settings.data?.hero_video_url ?? null;
    try {
      const { data, error } = await supabase
        .from("site_settings")
        .update({ hero_video_url: null, updated_at: new Date().toISOString() })
        .eq("id", 1)
        .select("id");
      if (error) {
        console.error(error);
        setMsg("Something went wrong. Please try again.");
        return;
      }
      if (!data?.length) {
        setMsg("Video not found or no permission — refresh");
        return;
      }
      await deleteMediaByUrl(oldUrl);
      qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
      setMsg("Video removed");
      toast.success("Video removed");
    } catch (err) {
      console.error(err);
      setMsg(messageFromUnknownError(err));
    } finally {
      setBusy(false);
    }
  }

  const url = settings.data?.hero_video_url;
  return (
    <div className="max-w-2xl space-y-4 rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-2xl">Homepage video</h2>
      <p className="text-sm text-muted-foreground">
        This plays silently on a loop at the top of the homepage. Use an MP4 under 50 MB; a short
        10–30 second clip works best.
      </p>
      {settings.isError ? (
        <div className="rounded-xl border border-destructive/40 p-4 text-sm" role="alert">
          <p>Could not load the current video. Please try again.</p>
          <button
            onClick={() => {
              void settings.refetch();
            }}
            className={`${btn} mt-3`}
          >
            Retry
          </button>
        </div>
      ) : settings.isLoading ? (
        <RowsSkeleton rows={1} label="Loading current video…" />
      ) : url ? (
        <video
          src={url}
          controls
          muted
          className="aspect-video w-full rounded-xl bg-background object-cover"
        />
      ) : (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No video yet
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <label className={`${btn} cursor-pointer`}>
          {busy ? "Uploading…" : url ? "Replace video" : "Upload video"}
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            disabled={busy || settings.isError}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
        </label>
        {url && (
          <button
            onClick={() => void clear()}
            disabled={busy || settings.isError}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-50"
          >
            Remove
          </button>
        )}
      </div>
      {msg && (
        <p role="status" className="text-sm text-primary">
          {msg}
        </p>
      )}
    </div>
  );
}

const ORDERS_PAGE_SIZE = 10;

function OrdersAdmin() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [billOrderId, setBillOrderId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"All" | OrderStatus>("All");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  const counts = useQuery({
    queryKey: ["order-status-counts"],
    queryFn: fetchOrderStatusCounts,
    staleTime: 30_000,
  });
  const orders = useQuery({
    queryKey: ["admin-orders-page", statusFilter, search, page],
    queryFn: () =>
      fetchOrdersPage({ status: statusFilter, search, page, pageSize: ORDERS_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });
  const userIds = useMemo(
    () => [...new Set((orders.data?.orders ?? []).map((o) => o.user_id))].sort(),
    [orders.data],
  );
  const profiles = useQuery({
    queryKey: ["admin-order-profiles", userIds.join(",")],
    queryFn: () => fetchProfilesByIds(userIds),
    enabled: userIds.length > 0,
  });
  const emailByUser = useMemo(
    () => new Map((profiles.data ?? []).map((p) => [p.id, p.email] as const)),
    [profiles.data],
  );

  const allCount = counts.data?.All ?? orders.data?.total ?? 0;
  const countFor = (status: "All" | OrderStatus) =>
    counts.data?.[status] ?? (status === "All" ? allCount : 0);

  async function updateStatus(
    id: string,
    status: string,
    expectedUpdatedAt: string,
    currentStatus: string,
  ) {
    if (!(ORDER_STATUSES as readonly string[]).includes(status)) {
      toast.error("Invalid order status");
      return;
    }
    if (status === "Cancelled" && currentStatus !== "Cancelled") {
      const ok = await confirm({
        title: "Cancel this order?",
        description:
          "Cancel this order? The customer will see it as Cancelled. This does not refund the online payment automatically — contact the customer if needed.",
        confirmLabel: "Cancel order",
        cancelLabel: "Keep order",
        destructive: true,
      });
      if (!ok) return;
    }
    setPendingId(id);
    try {
      const { data, error } = await supabase
        .from("orders")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("updated_at", expectedUpdatedAt)
        .select("id");
      if (error) {
        console.error(error);
        toast.error("Something went wrong. Please try again.");
        return;
      }
      if (!data?.length) {
        toast.error("This order was changed by someone else — refreshed.");
        return;
      }
      toast.success("Order status updated ✓");
    } finally {
      setPendingId(null);
      qc.invalidateQueries({ queryKey: ["admin-orders-page"] });
      qc.invalidateQueries({ queryKey: ["order-status-counts"] });
    }
  }

  const filteredOrders = orders.data?.orders ?? [];
  const hasFilters = statusFilter !== "All" || !!search;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl">Customer orders</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Contact customers and update each order as it moves towards delivery.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm" aria-live="polite">
          {orders.data?.total ?? 0} order{(orders.data?.total ?? 0) === 1 ? "" : "s"}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search name, phone, or order #…"
          aria-label="Search orders by customer name, phone, or order number"
          className={`${input} min-h-11 w-64`}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setStatusFilter("All");
              setSearchInput("");
            }}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-4 py-1.5 text-sm hover:border-primary"
          >
            Clear search &amp; filter
          </button>
        )}
      </div>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible">
        {(["All", ...ORDER_STATUSES] as const).map((status) => {
          const active = statusFilter === status;
          const count = countFor(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={active}
              onClick={() => setStatusFilter(status)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm transition ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:border-primary"
              }`}
            >
              <span>{status}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                  active
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-secondary text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
      {orders.isError || profiles.isError ? (
        <div className="mt-6 rounded-2xl border border-destructive/40 p-6 text-sm" role="alert">
          <p>Could not load orders.</p>
          <button
            onClick={() => {
              void orders.refetch();
              void profiles.refetch();
            }}
            className={`${btn} mt-3`}
          >
            Retry
          </button>
        </div>
      ) : orders.isLoading ? (
        <RowsSkeleton label="Loading orders…" />
      ) : !filteredOrders.length ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {orders.data && orders.data.total === 0 && !hasFilters
            ? "No customer orders yet."
            : search
              ? `No orders match “${search}”.`
              : `No ${statusFilter} orders right now.`}
        </p>
      ) : (
        <>
          <div className="mt-6 space-y-4">
            {filteredOrders.map((order) => {
              const email = emailByUser.get(order.user_id);
              const { subtotal, shipping } = getOrderPriceBreakdown(order);
              return (
                <article
                  key={order.id}
                  className="rounded-2xl border border-border bg-card p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-2xl">Order #{order.order_number}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTimeIST(order.created_at)}
                      </p>
                    </div>
                    <strong className="font-display text-2xl text-primary">
                      {formatINR(order.total)}
                    </strong>
                  </div>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl bg-secondary p-4 text-sm">
                      <p className="font-semibold">{order.full_name}</p>
                      <a
                        href={`tel:${order.phone.replace(/[^+\d]/g, "")}`}
                        className="mt-1 block min-h-11 text-primary"
                      >
                        {order.phone}
                      </a>
                      {email && (
                        <p className="mt-1 break-all text-xs text-muted-foreground">{email}</p>
                      )}
                      <p className="mt-3 leading-6 text-muted-foreground">
                        {order.address}
                        <br />
                        {order.city}, {order.state} — {order.postal_code}
                      </p>
                    </div>
                    <div>
                      <ul className="space-y-3 text-sm">
                        {order.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/40 p-2.5"
                          >
                            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-secondary sm:h-16 sm:w-16">
                              {item.image_url ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({ url: item.image_url!, name: item.car_name })
                                  }
                                  aria-label={`View full photo of ${item.car_name}`}
                                  className="block h-full w-full cursor-zoom-in"
                                >
                                  <img
                                    src={item.image_url}
                                    alt={item.car_name}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-full w-full object-cover transition hover:scale-105"
                                  />
                                </button>
                              ) : (
                                <div className="grid h-full place-items-center text-[10px] text-muted-foreground">
                                  No photo
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold">{item.car_name}</p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {formatINR(item.unit_price)} × {item.quantity}
                              </p>
                            </div>
                            <span className="shrink-0 font-semibold">
                              {formatINR(item.unit_price * item.quantity)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {shipping > 0 && (
                        <div className="mt-3 space-y-1 border-t border-border/60 pt-2.5 text-xs text-muted-foreground">
                          <div className="flex justify-between gap-4">
                            <span>Subtotal</span>
                            <span className="shrink-0 tabular-nums">{formatINR(subtotal)}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span>Shipping</span>
                            <span className="shrink-0 tabular-nums">{formatINR(shipping)}</span>
                          </div>
                        </div>
                      )}
                      <p className="mt-3 text-xs text-muted-foreground">
                        Online payment:{" "}
                        <strong className="text-foreground">{order.payment_status}</strong>
                      </p>
                      {order.razorpay_payment_id && (
                        <p className="mt-1 break-all text-xs text-muted-foreground">
                          Payment ID:{" "}
                          <strong className="select-all font-mono text-foreground">
                            {order.razorpay_payment_id}
                          </strong>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <label
                      className="flex flex-wrap items-center gap-3 text-sm"
                      htmlFor={`order-status-${order.id}`}
                    >
                      Order status
                      <select
                        id={`order-status-${order.id}`}
                        value={order.status}
                        disabled={pendingId === order.id}
                        onChange={(event) =>
                          void updateStatus(
                            order.id,
                            event.target.value,
                            order.updated_at,
                            order.status,
                          )
                        }
                        className={`${input} min-h-11 w-auto`}
                      >
                        {ORDER_STATUSES.map((status) => (
                          <option key={status}>{status}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => setBillOrderId(order.id)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-primary hover:text-primary-foreground sm:text-sm"
                    >
                      <FileText className="h-4 w-4" />
                      View bill
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination
            page={page}
            totalPages={orders.data?.totalPages ?? 1}
            onPageChange={setPage}
            label="orders"
            disabled={orders.isFetching}
          />
        </>
      )}
      {(() => {
        const activeOrder = billOrderId
          ? filteredOrders.find((o) => o.id === billOrderId)
          : undefined;
        if (!activeOrder) return null;
        const email = emailByUser.get(activeOrder.user_id);
        return (
          <OrderBillModal
            order={activeOrder}
            customerEmail={email}
            onClose={() => setBillOrderId(null)}
          />
        );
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

function maskEmail(email: string | null | undefined): string {
  if (!email) return "—";
  const [local, domain] = email.split("@");
  if (!domain) return "•••";
  return `${local?.[0] ?? "•"}•••@${domain}`;
}

function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "No phone saved";
  return `••• •••• ${phone.replace(/\D/g, "").slice(-4)}`;
}

const CUSTOMERS_PAGE_SIZE = 50;

function CustomersAdmin() {
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput);
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [search]);
  const result = useQuery({
    queryKey: ["admin-profiles-page", search, page],
    queryFn: () => fetchProfilesPage({ search, page, pageSize: CUSTOMERS_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });
  const profiles = result.data?.profiles ?? [];

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl">Registered customers</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Everyone who has signed in, including customers who have not ordered yet. Contact
            details are masked here — full details appear on their orders.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm" aria-live="polite">
          {result.data?.total ?? 0} customers
        </span>
      </div>
      <div className="mt-4">
        <input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search name, email, or phone…"
          aria-label="Search customers"
          className={`${input} min-h-11 w-72 max-w-full`}
        />
      </div>
      {result.isError ? (
        <div className="mt-6 rounded-2xl border border-destructive/40 p-6 text-sm" role="alert">
          <p>Could not load customers.</p>
          <button
            onClick={() => {
              void result.refetch();
            }}
            className={`${btn} mt-3`}
          >
            Retry
          </button>
        </div>
      ) : result.isLoading ? (
        <RowsSkeleton label="Loading customers…" />
      ) : !profiles.length ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {search ? `No customers match “${search}”.` : "No registered customers yet."}
        </p>
      ) : (
        <>
          <div className="mt-6 grid gap-3 md:grid-cols-2">
            {profiles.map((profile) => {
              const complete = isProfileComplete(profile);
              return (
                <article key={profile.id} className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">
                        {profile.full_name || "Details not completed"}
                      </h3>
                      <p className="truncate text-xs text-muted-foreground">
                        {maskEmail(profile.email)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${complete ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}
                    >
                      {complete ? "Details saved" : "Signed in"}
                    </span>
                  </div>
                  <div className="mt-3 text-sm">
                    <p className="text-muted-foreground">{maskPhone(profile.phone)}</p>
                    <p className="mt-2 leading-6 text-muted-foreground">
                      {profile.address ? (
                        <>
                          {profile.city}, {profile.state} — {profile.postal_code}
                        </>
                      ) : (
                        "No delivery address saved"
                      )}
                    </p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Joined {formatDateIST(profile.created_at)}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination
            page={page}
            totalPages={result.data?.totalPages ?? 1}
            onPageChange={setPage}
            label="customers"
            disabled={result.isFetching}
          />
        </>
      )}
    </section>
  );
}
