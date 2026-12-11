import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Profile = Tables<"profiles">;
export type Order = Tables<"orders">;
export type OrderItem = Tables<"order_items">;
export type OrderWithItems = Order & { items: OrderItem[] };

export const ADMIN_EMAIL = "maddxwheels@gmail.com";

export function isAdminEmail(email: string | null | undefined): boolean {
  return email?.toLowerCase() === ADMIN_EMAIL;
}

export const ORDER_STATUSES = ["Placed", "Confirmed", "Packed", "Out for delivery", "Delivered", "Cancelled"] as const;

export const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(100, "Name must be under 100 characters"),
  phone: z.string().trim().regex(/^[0-9+() -]{8,18}$/, "Enter a valid phone number").refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a valid phone number"),
  address: z.string().trim().min(10, "Enter your complete street address").max(500, "Address must be under 500 characters"),
  city: z.string().trim().min(2, "Enter your city").max(80),
  state: z.string().trim().min(2, "Enter your state").max(80),
  postal_code: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
});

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
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle();
  if (error) throw error;
  return !!data;
}

export const adminProfilesQuery = {
  queryKey: ["admin-profiles"],
  queryFn: async (): Promise<Profile[]> => {
    const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    return data ?? [];
  },
};

export async function fetchOrders(userId?: string): Promise<OrderWithItems[]> {
    let query = supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(200);
    if (userId) query = query.eq("user_id", userId);
    const { data: orders, error } = await query;
    if (error) throw error;
    if (!orders?.length) return [];
    const { data: items, error: itemsError } = await supabase
      .from("order_items")
      .select("*")
      .in("order_id", orders.map((order) => order.id));
    if (itemsError) throw itemsError;
    return orders.map((order) => ({ ...order, items: (items ?? []).filter((item) => item.order_id === order.id) }));
}
