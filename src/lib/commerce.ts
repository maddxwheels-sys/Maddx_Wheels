import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { escapeOrTerm, pageRange, totalPages } from "@/lib/pagination";

export type Profile = Tables<"profiles">;
export type Order = Tables<"orders">;
export type OrderItem = Tables<"order_items">;
export type OrderWithItems = Order & { items: OrderItem[] };

export const ADMIN_EMAIL = "maddxwheels@gmail.com";

export const SHIPPING_CHARGE_INR = 200;

export function calculateOrderTotals(
  subtotal: number,
  itemCount: number = subtotal > 0 ? 1 : 0,
): { subtotal: number; shipping: number; total: number } {
  const safeSubtotal = Number.isFinite(subtotal) && subtotal > 0 ? subtotal : 0;
  const shipping = itemCount > 0 ? SHIPPING_CHARGE_INR : 0;
  return {
    subtotal: safeSubtotal,
    shipping,
    total: safeSubtotal + shipping,
  };
}

/**
 * Derive subtotal, shipping, and grand total for a stored order.
 * Historical orders placed before flat shipping was introduced have
 * `order.total === itemsSubtotal` and therefore report ₹0 shipping.
 */
export function getOrderPriceBreakdown(order: {
  total: number | string;
  items: ReadonlyArray<{ unit_price: number | string; quantity: number }>;
}): { subtotal: number; shipping: number; total: number } {
  const subtotal = order.items.reduce(
    (sum, item) => sum + Number(item.unit_price) * item.quantity,
    0,
  );
  const total = Number(order.total);
  const rawShipping = total - subtotal;
  const shipping =
    Number.isFinite(rawShipping) && rawShipping > 0.009
      ? Math.round(rawShipping * 100) / 100
      : 0;
  return {
    subtotal,
    shipping,
    total: Number.isFinite(total) ? total : subtotal,
  };
}

export function isAdminEmail(email: string | null | undefined): boolean {
  return email?.toLowerCase() === ADMIN_EMAIL;
}

export const ORDER_STATUSES = [
  "Placed",
  "Confirmed",
  "Packed",
  "Out for delivery",
  "Delivered",
  "Cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const profileSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(100, "Name must be under 100 characters"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+() -]{8,18}$/, "Enter a valid phone number")
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a valid phone number"),
  address: z
    .string()
    .trim()
    .min(10, "Enter your complete street address")
    .max(500, "Address must be under 500 characters"),
  city: z.string().trim().min(2, "Enter your city").max(80),
  state: z.string().trim().min(2, "Enter your state").max(80),
  postal_code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
});

/** Per-field validation messages for the profile form (field → first message). */
export function profileFieldErrors(
  values: Record<string, unknown>,
): Partial<Record<keyof z.infer<typeof profileSchema>, string>> {
  const parsed = profileSchema.safeParse(values);
  if (parsed.success) return {};
  const out: Partial<Record<keyof z.infer<typeof profileSchema>, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in out)) {
      (out as Record<string, string>)[field] = issue.message;
    }
  }
  return out;
}

export function isProfileComplete(profile: Profile | null | undefined): boolean {
  if (!profile) return false;
  return profileSchema.safeParse(profile).success;
}

export const sessionQuery = {
  queryKey: ["auth-session"],
  queryFn: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  },
  staleTime: 30_000,
  refetchOnWindowFocus: true,
};

// Admin requires BOTH the owner email and an 'admin' user_roles row; the
// admin page also enforces email+role before rendering the dashboard.
// Fail-closed: missing/null/wrong email returns false without querying.
export async function fetchIsAdmin(userId: string, email?: string | null): Promise<boolean> {
  if (!isAdminEmail(email)) return false;
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

/** @deprecated Prefer `fetchProfilesPage` (server-paginated). Kept for compatibility. */
export const adminProfilesQuery = {
  queryKey: ["admin-profiles"],
  staleTime: 30_000,
  queryFn: async (): Promise<Profile[]> => {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(500);
    if (error) throw error;
    return data ?? [];
  },
};

export type ProfilesPageParams = {
  page?: number | undefined;
  pageSize?: number | undefined;
  search?: string | undefined;
};
export type ProfilesPage = {
  profiles: Profile[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/** Server-side paginated customer list (admin). Search covers name/email/phone. */
export async function fetchProfilesPage(params: ProfilesPageParams = {}): Promise<ProfilesPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 50) || 50));
  const { from, to } = pageRange(page, pageSize);
  let query = supabase.from("profiles").select("*", { count: "exact" });
  const term = escapeOrTerm((params.search ?? "").trim());
  if (term)
    query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
  if (error) throw error;
  const total = count ?? 0;
  return { profiles: data ?? [], total, page, pageSize, totalPages: totalPages(total, pageSize) };
}

/** Fetch profiles for an explicit id set (admin order cards need buyer emails). */
export async function fetchProfilesByIds(ids: string[]): Promise<Profile[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("profiles").select("*").in("id", ids);
  if (error) throw error;
  return data ?? [];
}

export type OrdersPageParams = {
  userId?: string | undefined;
  status?: OrderStatus | "All" | undefined;
  /** Search by customer name/phone, or exact order number when numeric. */
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
};
export type OrdersPage = {
  orders: OrderWithItems[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/**
 * Server-side paginated orders with items for just the current page.
 * Replaces the old fixed 200-row fetch that silently hid older orders.
 */
export async function fetchOrdersPage(params: OrdersPageParams = {}): Promise<OrdersPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20) || 20));
  const { from, to } = pageRange(page, pageSize);

  let query = supabase.from("orders").select("*", { count: "exact" });
  if (params.userId) query = query.eq("user_id", params.userId);
  if (params.status && params.status !== "All") query = query.eq("status", params.status);
  const rawTerm = (params.search ?? "").trim();
  const term = escapeOrTerm(rawTerm);
  if (term) {
    query = /^\d+$/.test(rawTerm)
      ? query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,order_number.eq.${rawTerm}`)
      : query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`);
  }

  const {
    data: orders,
    count,
    error,
  } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
  if (error) throw error;

  if (!orders?.length) {
    const total = count ?? 0;
    return { orders: [], total, page, pageSize, totalPages: totalPages(total, pageSize) };
  }
  const { data: items, error: itemsError } = await supabase
    .from("order_items")
    .select("*")
    .in(
      "order_id",
      orders.map((order) => order.id),
    );
  if (itemsError) throw itemsError;
  const byOrder = new Map<string, OrderItem[]>();
  for (const item of items ?? []) {
    const list = byOrder.get(item.order_id) ?? [];
    list.push(item);
    byOrder.set(item.order_id, list);
  }
  const total = count ?? 0;
  return {
    orders: orders.map((order) => ({ ...order, items: byOrder.get(order.id) ?? [] })),
    total,
    page,
    pageSize,
    totalPages: totalPages(total, pageSize),
  };
}

/** Exact per-status order counts (six head-count queries in parallel). */
export async function fetchOrderStatusCounts(): Promise<Record<"All" | OrderStatus, number>> {
  const statuses = ["All", ...ORDER_STATUSES] as const;
  const counts = await Promise.all(
    statuses.map(async (status) => {
      let query = supabase.from("orders").select("id", { count: "exact", head: true });
      if (status !== "All") query = query.eq("status", status);
      const { count, error } = await query;
      if (error) throw error;
      return [status, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(counts) as Record<"All" | OrderStatus, number>;
}

/**
 * @deprecated Prefer `fetchOrdersPage`. Kept for compatibility; still capped
 * at the newest 200 orders so nothing beyond that is reachable through it.
 */
export async function fetchOrders(userId?: string): Promise<OrderWithItems[]> {
  const { orders } = await fetchOrdersPage({ userId, page: 1, pageSize: 200 });
  return orders;
}
