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

/** Uploads a file to the media bucket and returns a long-lived link to it. */
export async function uploadMedia(file: File, folder: string): Promise<string> {
  if (!(UPLOAD_FOLDERS as readonly string[]).includes(folder)) {
    throw new Error("Invalid upload folder");
  }
  const isVideo = folder === "video";
  const dotIndex = file.name.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === file.name.length - 1) {
    throw new Error("Unsupported file type");
  }
  const ext = file.name.slice(dotIndex + 1).toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const contentTypeByExtension = isVideo ? VIDEO_CONTENT_TYPE_BY_EXTENSION : IMAGE_CONTENT_TYPE_BY_EXTENSION;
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
  const { error } = await supabase.storage.from("media").upload(path, file, { contentType, upsert: false });
  if (error) throw error;
  const { data, error: e2 } = await supabase.storage.from("media").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
  if (e2 || !data) throw e2 ?? new Error("Could not create link");
  return data.signedUrl;
}
