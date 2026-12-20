import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { getOrderPriceBreakdown, type OrderWithItems } from "@/lib/commerce";
import { formatINR } from "@/lib/format";
import { ImageLightbox } from "@/components/ImageLightbox";
import { useModal } from "@/hooks/use-modal";

type OrderBillModalProps = {
  order: OrderWithItems;
  customerEmail?: string | undefined;
  onClose: () => void;
};

export function OrderBillModal({ order, customerEmail, onClose }: OrderBillModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);

  const totalItems = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const { subtotal, shipping, total } = getOrderPriceBreakdown(order);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(new Set());

  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`bill-title-${order.id}`}
      className="order-bill-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-xs sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="order-bill-sheet my-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-white text-neutral-900 shadow-2xl">
        {/* Top action bar (hidden when printing) */}
        <div className="print:hidden flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-4 py-3 sm:px-6">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Order Bill Preview
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 sm:text-sm"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bill"
              className="rounded-full border border-neutral-300 p-1.5 text-neutral-700 hover:bg-neutral-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Content */}
        <div className="max-h-[82vh] overflow-y-auto p-5 sm:p-8 print:max-h-none print:overflow-visible">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-200 pb-5">
            <div className="flex items-center gap-3">
              <img
                src="/favicon.png"
                alt="Maddx Wheels"
                className="h-12 w-12 rounded-full object-cover ring-2 ring-red-600"
              />
              <div>
                <h2
                  id={`bill-title-${order.id}`}
                  className="font-display text-2xl tracking-wide text-neutral-900 sm:text-3xl"
                >
                  MADDX<span className="text-red-600">WHEELS</span>
                </h2>
                <p className="text-xs text-neutral-500">
                  Chennai · Hot Wheels, Die-cast &amp; RC Cars
                </p>
                <p className="text-xs text-neutral-500">
                  WhatsApp: +91 75388 14239 · @maddx_wheels_chennai
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
                Invoice / Packing Slip
              </p>
              <p className="mt-1 font-display text-2xl text-neutral-900">
                Order #{order.order_number}
              </p>
              <p className="text-xs text-neutral-500">
                {new Date(order.created_at).toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* Customer & Order Meta */}
          <div className="mt-5 grid gap-4 rounded-xl bg-neutral-50 p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                Deliver To
              </p>
              <p className="mt-1 font-semibold text-neutral-900">{order.full_name}</p>
              <p className="text-neutral-700">{order.phone}</p>
              {customerEmail && (
                <p className="break-all text-xs text-neutral-500">{customerEmail}</p>
              )}
              <p className="mt-2 leading-5 text-neutral-700">
                {order.address}
                <br />
                {order.city}, {order.state} — {order.postal_code}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                Order Details
              </p>
              <p className="mt-1 text-neutral-700">
                Status: <strong className="text-neutral-900">{order.status}</strong>
              </p>
              <p className="text-neutral-700">
                Payment: <strong className="text-neutral-900">{order.payment_status}</strong> (
                {order.payment_method})
              </p>
              {order.razorpay_payment_id && (
                <p className="break-all text-xs text-neutral-600">
                  Payment ID:{" "}
                  <strong className="font-mono text-neutral-900">
                    {order.razorpay_payment_id}
                  </strong>
                </p>
              )}
              <p className="text-neutral-700">
                Total items: <strong className="text-neutral-900">{totalItems}</strong>
              </p>
            </div>
          </div>

          {/* Items with images */}
          <div className="mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              Ordered Cars
            </p>
            <div className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 sm:h-20 sm:w-20">
                    {item.image_url && !failedImages.has(item.id) ? (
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
                          onError={() =>
                            setFailedImages((prev) => {
                              const next = new Set(prev);
                              next.add(item.id);
                              return next;
                            })
                          }
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="grid h-full place-items-center text-[10px] text-neutral-400">
                        No photo
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug text-neutral-900 sm:text-base">
                      {item.car_name}
                    </p>
                    <p className="mt-1 text-xs text-neutral-500 sm:text-sm">
                      {formatINR(item.unit_price)} × {item.quantity}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-semibold text-neutral-900 sm:text-base">
                    {formatINR(item.unit_price * item.quantity)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="mt-6 space-y-2 border-t border-neutral-200 pt-4 text-sm">
            {shipping > 0 && (
              <>
                <div className="flex items-baseline justify-between gap-4 text-neutral-600">
                  <span>Subtotal</span>
                  <span className="shrink-0 tabular-nums">{formatINR(subtotal)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-4 text-neutral-600">
                  <span>Shipping</span>
                  <span className="shrink-0 tabular-nums">{formatINR(shipping)}</span>
                </div>
              </>
            )}
            <div className="flex items-baseline justify-between gap-4 border-t-2 border-neutral-900 pt-3">
              <span className="text-base font-semibold uppercase tracking-wide text-neutral-700">
                Grand Total
              </span>
              <strong className="shrink-0 font-display text-2xl text-red-600 tabular-nums sm:text-3xl">
                {formatINR(total)}
              </strong>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-neutral-500">
            Thank you for collecting with Maddx Wheels Chennai!
          </p>
        </div>
      </div>
      {previewImage && (
        <ImageLightbox
          url={previewImage.url}
          name={previewImage.name}
          onClose={() => setPreviewImage(null)}
        />
      )}
    </div>,
    document.body,
  );
}
