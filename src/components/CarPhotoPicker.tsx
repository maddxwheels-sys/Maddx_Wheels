import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Upload, X } from "lucide-react";
import { compressImageFile, formatFileSize } from "@/lib/image-compress";

type CarPhotoPickerProps = {
  value: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
};

export function CarPhotoPicker({ value, onChange, disabled = false }: CarPhotoPickerProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState<"camera" | "upload" | null>(null);
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [compressUpload, setCompressUpload] = useState(true);
  const [compressing, setCompressing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Reset internal UI state when parent clears value (e.g. after form submission).
  useEffect(() => {
    if (value === null) {
      setRawFile(null);
      setSource(null);
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    }
  }, [value]);

  useEffect(() => {
    if (!value) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(value);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  async function processSelection(file: File, pickedFrom: "camera" | "upload", shouldCompress: boolean) {
    setSource(pickedFrom);
    setRawFile(file);
    if (!shouldCompress) {
      onChange(file);
      return;
    }
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file);
      onChange(compressed);
    } catch {
      onChange(file);
    } finally {
      setCompressing(false);
    }
  }

  async function toggleCompressUpload(checked: boolean) {
    setCompressUpload(checked);
    if (source === "upload" && rawFile) {
      await processSelection(rawFile, "upload", checked);
    }
  }

  function clear() {
    setRawFile(null);
    setSource(null);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (uploadInputRef.current) uploadInputRef.current.value = "";
    onChange(null);
  }

  const savedBytes = rawFile && value ? rawFile.size - value.size : 0;
  const savedPercent = rawFile && rawFile.size > 0 && savedBytes > 0 ? Math.round((savedBytes / rawFile.size) * 100) : 0;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">Photo</span>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={compressUpload}
            disabled={disabled || compressing}
            onChange={(e) => void toggleCompressUpload(e.target.checked)}
            className="h-3.5 w-3.5 accent-primary"
          />
          Compress upload
        </label>
      </div>

      {/* Hidden inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled || compressing}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processSelection(f, "camera", true);
        }}
        className="sr-only"
        aria-label="Take photo with camera"
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        disabled={disabled || compressing}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processSelection(f, "upload", compressUpload);
        }}
        className="sr-only"
        aria-label="Upload photo from device"
      />

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => cameraInputRef.current?.click()}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-primary/60 bg-primary/10 px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
        >
          <Camera className="h-4 w-4 shrink-0" />
          <span>Take photo</span>
        </button>
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => uploadInputRef.current?.click()}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-secondary/70 px-3 py-2 text-xs font-semibold text-foreground transition hover:border-primary disabled:opacity-50"
        >
          <Upload className="h-4 w-4 shrink-0" />
          <span>Upload file</span>
        </button>
      </div>

      {compressing && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Compressing photo…</span>
        </div>
      )}

      {!compressing && value && previewUrl && (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 p-2.5">
          <img
            src={previewUrl}
            alt="Selected car preview"
            className="h-14 w-14 shrink-0 rounded-lg object-cover bg-secondary"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">{value.name}</p>
            <p className="mt-0.5 text-[11px] text-primary font-semibold">
              Size: {formatFileSize(value.size)}
              {savedPercent > 0 && rawFile ? (
                <span className="font-normal text-muted-foreground">
                  {" "}· was {formatFileSize(rawFile.size)} ({savedPercent}% smaller)
                </span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={clear}
            disabled={disabled}
            aria-label="Remove selected photo"
            className="rounded-full p-1 text-muted-foreground transition hover:bg-secondary hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
