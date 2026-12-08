import { supabase } from "@/integrations/supabase/client";

export type Category = { id: string; name: string; image_url: string | null; sort_order: number };
export type Car = {
  id: string;
  name: string;
  category_id: string | null;
  price: number;
  description: string | null;
  image_url: string | null;
  stock: string;
  quantity: number;
  created_at: string;
};

export const STOCK_OPTIONS = ["In stock", "Few left", "Pre-order", "Sold out"] as const;

export const categoriesQuery = {
  queryKey: ["categories"],
  queryFn: async (): Promise<Category[]> => {
    const { data, error } = await supabase.from("categories").select("id,name,image_url,sort_order").order("sort_order").order("name");
    if (error) throw error;
    return data ?? [];
  },
};

export const carsQuery = {
  queryKey: ["cars"],
  queryFn: async (): Promise<Car[]> => {
    const { data, error } = await supabase.from("cars").select("*").order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    return (data ?? []) as Car[];
  },
};

export const settingsQuery = {
  queryKey: ["site_settings"],
  queryFn: async () => {
    const { data, error } = await supabase.from("site_settings").select("hero_video_url").eq("id", 1).maybeSingle();
    if (error) throw error;
    return { hero_video_url: data?.hero_video_url ?? null };
  },
};

/** Uploads a file to the media bucket and returns a long-lived link to it. */
export async function uploadMedia(file: File, folder: string): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  const { data, error: e2 } = await supabase.storage.from("media").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
  if (e2 || !data) throw e2 ?? new Error("Could not create link");
  return data.signedUrl;
}
