import { useRef } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "@tanstack/react-router";
import { Sparkles, UserCheck, X } from "lucide-react";
import { useModal } from "@/hooks/use-modal";
import type { LoginGreeting } from "@/lib/welcome";

type WelcomeModalProps = {
  greeting: LoginGreeting;
  onClose: () => void;
};

export function WelcomeModal({ greeting, onClose }: WelcomeModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname, searchStr } = useLocation();
  useModal(ref, onClose);

  if (typeof document === "undefined") return null;

  const isReturning = greeting.kind === "returning";
  const nextIsCart = new URLSearchParams(searchStr).get("next") === "cart";

  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-xs sm:items-center sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl ring-1 ring-primary/20 animate-in fade-in zoom-in-95 duration-200 sm:max-w-lg sm:rounded-3xl">
        <div className="max-h-[90dvh] overflow-y-auto p-5 sm:p-7 md:p-8">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/favicon.png"
                alt="Maddx Wheels"
                className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-primary sm:h-12 sm:w-12"
              />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                {isReturning ? (
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                )}
                {isReturning ? "Welcome back" : "New collector"}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close welcome popup"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition hover:border-primary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <h2
            id="welcome-modal-title"
            className="mt-5 font-display text-2xl leading-tight tracking-wide break-words sm:text-3xl md:text-4xl"
          >
            {greeting.title}
          </h2>
          <p className="mt-2.5 text-sm leading-6 text-muted-foreground sm:text-base">
            {greeting.subtitle}
          </p>

          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
            {nextIsCart && greeting.hasDeliveryDetails ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-11 w-full rounded-full border border-border px-5 py-2.5 text-sm font-medium transition hover:border-primary sm:w-auto"
                >
                  Stay on account
                </button>
                <Link
                  to="/cart"
                  onClick={onClose}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 sm:w-auto"
                >
                  Continue to checkout
                </Link>
              </>
            ) : isReturning ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-11 w-full rounded-full border border-border px-5 py-2.5 text-sm font-medium transition hover:border-primary sm:w-auto"
                >
                  Continue
                </button>
                <Link
                  to="/cars"
                  search={{}}
                  onClick={onClose}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 sm:w-auto"
                >
                  Explore cars
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/cars"
                  search={{}}
                  onClick={onClose}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border px-5 py-2.5 text-sm font-medium transition hover:border-primary sm:w-auto"
                >
                  Browse cars
                </Link>
                {pathname === "/account" ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-11 w-full rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 sm:w-auto"
                  >
                    Add delivery details
                  </button>
                ) : (
                  <Link
                    to="/account"
                    search={{ tab: "profile" }}
                    onClick={onClose}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 sm:w-auto"
                  >
                    Add delivery details
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
