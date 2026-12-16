import { supabase } from "@/integrations/supabase/client";
import { escapeOrTerm, pageRange, totalPages } from "@/lib/pagination";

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
  /** Present once migration 0009 is applied; used for optimistic-concurrency checks. */
  updated_at?: string | null;
};

export const STOCK_OPTIONS = ["In stock", "Few left", "Pre-order", "Sold out"] as const;
export type StockOption = (typeof STOCK_OPTIONS)[number];

export const CAR_SORTS = ["newest", "price-asc", "price-desc", "name"] as const;
export type CarSort = (typeof CAR_SORTS)[number];

export const categoriesQuery = {
  queryKey: ["categories"],
  staleTime: 60_000,
  queryFn: async (): Promise<Category[]> => {
    const { data, error } = await supabase
      .from("categories")
      .select("id,name,image_url,sort_order")
      .order("sort_order")
      .order("name")
      .order("id");
    if (error) throw error;
    return data ?? [];
  },
};

/**
 * Legacy full-list query (kept for cache compatibility). Prefer
 * `fetchCarsPage` — this caps at 1000 rows and silently hides older cars.
 * Secondary `id` sort keeps ordering deterministic on tied timestamps.
 */
export const carsQuery = {
  queryKey: ["cars"],
  staleTime: 30_000,
  queryFn: async (): Promise<Car[]> => {
    const { data, error } = await supabase
      .from("cars")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return (data ?? []) as Car[];
  },
};

export type CarsPageParams = {
  page?: number | undefined;
  pageSize?: number | undefined;
  categoryId?: string | null | undefined;
  /** Literal text search over name + description (LIKE wildcards escaped). */
  search?: string | undefined;
  inStockOnly?: boolean | undefined;
  sort?: CarSort | undefined;
};

export type CarsPage = {
  cars: Car[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/** Server-side paginated/filtered/sorted car list with an exact total count. */
export async function fetchCarsPage(params: CarsPageParams = {}): Promise<CarsPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 24) || 24));
  const sort: CarSort = (CAR_SORTS as readonly string[]).includes(params.sort ?? "")
    ? (params.sort as CarSort)
    : "newest";
  const { from, to } = pageRange(page, pageSize);

  let query = supabase.from("cars").select("*", { count: "exact" });
  if (params.categoryId) query = query.eq("category_id", params.categoryId);
  if (params.inStockOnly) query = query.neq("stock", "Sold out").gt("quantity", 0);
  const term = escapeOrTerm((params.search ?? "").trim());
  if (term) query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);

  query =
    sort === "price-asc"
      ? query.order("price", { ascending: true }).order("id", { ascending: true })
      : sort === "price-desc"
        ? query.order("price", { ascending: false }).order("id", { ascending: false })
        : sort === "name"
          ? query.order("name", { ascending: true }).order("id", { ascending: true })
          : query.order("created_at", { ascending: false }).order("id", { ascending: false });

  const { data, count, error } = await query.range(from, to);
  if (error) throw error;
  const total = count ?? 0;
  return {
    cars: (data ?? []) as Car[],
    total,
    page,
    pageSize,
    totalPages: totalPages(total, pageSize),
  };
}

/** Fetch only the cars in `ids` (cart reconciliation — never the whole catalog). */
export async function fetchCarsByIds(ids: string[]): Promise<Car[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("cars").select("*").in("id", ids);
  if (error) throw error;
  return (data ?? []) as Car[];
}

export const settingsQuery = {
  queryKey: ["site_settings"],
  staleTime: 60_000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("site_settings")
      .select("hero_video_url")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return { hero_video_url: data?.hero_video_url ?? null };
  },
};

const UPLOAD_FOLDERS = ["cars", "categories", "video"] as const;
const IMAGE_CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
};
const VIDEO_CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
const IMAGE_MIME_TYPES = new Set(Object.values(IMAGE_CONTENT_TYPE_BY_EXTENSION));
const VIDEO_MIME_TYPES = new Set(Object.values(VIDEO_CONTENT_TYPE_BY_EXTENSION));
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024;

/** Validate + upload a file; returns both the long-lived signed URL and the storage path. */
export async function uploadMediaWithPath(
  file: File,
  folder: string,
): Promise<{ url: string; path: string }> {
  if (!(UPLOAD_FOLDERS as readonly string[]).includes(folder)) {
    throw new Error("Invalid upload folder");
  }
  const isVideo = folder === "video";
  const dotIndex = file.name.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === file.name.length - 1) {
    throw new Error("Unsupported file type");
  }
  const ext =
    file.name
      .slice(dotIndex + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "bin";
  const contentTypeByExtension = isVideo
    ? VIDEO_CONTENT_TYPE_BY_EXTENSION
    : IMAGE_CONTENT_TYPE_BY_EXTENSION;
  const allowedMimeTypes = isVideo ? VIDEO_MIME_TYPES : IMAGE_MIME_TYPES;
  const contentType = contentTypeByExtension[ext];
  if (!contentType) {
    throw new Error("Unsupported file type");
  }
  if (file.type && !allowedMimeTypes.has(file.type.toLowerCase())) {
    throw new Error("Unsupported file type");
  }
  if (file.size === 0) {
    throw new Error("File is empty");
  }
  const maxSizeBytes = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
  if (file.size > maxSizeBytes) {
    throw new Error(
      isVideo
        ? "File is too large. Videos must be 50MB or smaller."
        : "File is too large. Images must be 10MB or smaller.",
    );
  }
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from("media")
    .upload(path, file, { contentType, upsert: false });
  if (error) throw error;
  const { data, error: e2 } = await supabase.storage
    .from("media")
    .createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
  if (e2 || !data) throw e2 ?? new Error("Could not create link");
  return { url: data.signedUrl, path };
}

/** Uploads a file to the media bucket and returns a long-lived link to it. */
export async function uploadMedia(file: File, folder: string): Promise<string> {
  return (await uploadMediaWithPath(file, folder)).url;
}

/** Best-effort delete of a storage object by path. Never throws. */
export async function deleteMediaByPath(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try {
    await supabase.storage.from("media").remove([path]);
  } catch {
    // Cleanup is best-effort; orphans are swept by the release runbook.
  }
}

/**
 * Best-effort delete of the storage object behind a stored signed/public URL.
 * Parses `…/storage/v1/object/(sign|public)/media/<path>…`. Never throws.
 */
export async function deleteMediaByUrl(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const match = url.match(/\/media\/([^?#]+)/);
  if (!match?.[1]) return;
  let path: string;
  try {
    path = decodeURIComponent(match[1]);
  } catch {
    path = match[1];
  }
  await deleteMediaByPath(path);
}
