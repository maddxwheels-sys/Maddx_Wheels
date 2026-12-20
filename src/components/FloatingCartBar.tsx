import { Link, useLocation } from "@tanstack/react-router";
import { Check, ShoppingBag } from "lucide-react";
import { useCart } from "@/components/CartProvider";
import { formatINR } from "@/lib/format";

const HIDDEN_PATHS = new Set(["/cart", "/admin", "/account"]);

export function FloatingCartBar() {
  const cart = useCart();
  const { pathname } = useLocation();

  if (!cart.loaded || cart.count === 0 || HIDDEN_PATHS.has(pathname)) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-3 z-30 px-3 sm:bottom-5 sm:px-6"
    >
      <div
        className={`pointer-events-auto mx-auto flex max-w-xl items-center justify-between gap-3 rounded-2xl border bg-card/95 px-3.5 py-2.5 shadow-2xl backdrop-blur transition-all sm:px-5 sm:py-3 ${
          cart.lastAdded ? "border-primary ring-2 ring-primary/30" : "border-border"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground sm:h-10 sm:w-10">
            {cart.lastAdded ? <Check className="h-4 w-4 sm:h-5 sm:w-5" /> : <ShoppingBag className="h-4 w-4 sm:h-5 sm:w-5" />}
          </div>
          <div className="min-w-0" role="status" aria-live="polite">
            <p className="truncate text-xs font-semibold sm:text-sm">
              {cart.lastAdded ? `Added ${cart.lastAdded}` : `${cart.count} item${cart.count === 1 ? "" : "s"} in cart`}
            </p>
            <p className="text-[11px] leading-tight text-muted-foreground sm:text-xs">
              {cart.count} item{cart.count === 1 ? "" : "s"} · {formatINR(cart.total)}
              {cart.shipping > 0 && (
                <span className="hidden sm:inline">
                  {" "}
                  (incl. {formatINR(cart.shipping)} shipping)
                </span>
              )}
            </p>
          </div>
        </div>
        <Link
          to="/cart"
          className="shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 sm:px-5 sm:text-sm"
        >
          View cart →
        </Link>
      </div>
    </div>
  );
}
