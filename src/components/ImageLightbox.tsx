import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useModal } from "@/hooks/use-modal";

type ImageLightboxProps = {
  url: string;
  name: string;
  onClose: () => void;
};

export function ImageLightbox({ url, name, onClose }: ImageLightboxProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useModal(ref, onClose);

  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      className="print:hidden fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 p-4 backdrop-blur-xs outline-hidden"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image"
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
      >
        <X className="h-5 w-5" />
      </button>
      {!failed ? (
        <img
          src={url}
          alt={name}
          decoding="async"
          onError={() => setFailed(true)}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[82vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
        />
      ) : (
        <p className="max-w-[92vw] rounded-xl bg-white/10 px-6 py-10 text-center text-sm text-white">
          Photo unavailable for {name}
        </p>
      )}
      <p className="mt-3 max-w-[92vw] truncate text-center text-sm font-medium text-white">
        {name}
      </p>
    </div>,
    document.body,
  );
}
