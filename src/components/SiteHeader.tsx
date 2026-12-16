import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Car, ChevronDown, LayoutDashboard, LayoutGrid, Menu, Package, ShoppingBag, UserRound } from "lucide-react";
import { useCart } from "@/components/CartProvider";
import { fetchIsAdmin, sessionQuery } from "@/lib/commerce";

export const IG = "https://www.instagram.com/maddx_wheels_chennai";

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const cart = useCart();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  const adminRole = useQuery({
    queryKey: ["is-admin", user?.id],
    queryFn: () => fetchIsAdmin(user!.id, user!.email),
    enabled: !!user,
  });
  const isAdmin = adminRole.data === true;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const navMenuRef = useRef<HTMLDivElement>(null);
  const navMenuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!navMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
        setNavMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavMenuOpen(false);
        navMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [navMenuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);
  return (
    <header
      className={`${overlay ? "absolute" : "sticky bg-background/90 backdrop-blur border-b border-border"} inset-x-0 top-0 z-20`}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6">
        <Link to="/" search={{}} className="flex min-w-0 items-center gap-2 sm:gap-3">
          <img
            src="/favicon.png"
            alt="Maddx Wheels Chennai logo"
            className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-primary sm:h-12 sm:w-12"
          />
          <span className="truncate font-display text-lg tracking-wide sm:text-2xl">
            MADDX<span className="text-primary">WHEELS</span>
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-1.5 text-sm font-medium sm:gap-3">
          <div ref={navMenuRef} className="relative">
            <button
              ref={navMenuButtonRef}
              type="button"
              onClick={() => setNavMenuOpen((open) => !open)}
              aria-label="Browse menu"
              aria-expanded={navMenuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 rounded-full border border-border p-2.5 text-foreground transition hover:border-primary sm:px-4 sm:py-2"
            >
              <Menu className="h-4 w-4 sm:h-4 sm:w-4" />
              <span className="hidden sm:inline">Menu</span>
              <ChevronDown className={`hidden h-3.5 w-3.5 transition-transform sm:inline ${navMenuOpen ? "rotate-180" : ""}`} />
            </button>
            {navMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-44 overflow-hidden rounded-2xl border border-border bg-card p-1.5 shadow-2xl"
              >
                <Link
                  role="menuitem"
                  to="/"
                  hash="categories"
                  search={{}}
                  onClick={() => setNavMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-secondary"
                >
                  <LayoutGrid className="h-4 w-4 text-primary" />
                  Categories
                </Link>
                <Link
                  role="menuitem"
                  to="/cars"
                  search={{}}
                  onClick={() => setNavMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-secondary"
                >
                  <Car className="h-4 w-4 text-primary" />
                  All cars
                </Link>
              </div>
            )}
          </div>
          <Link
            to="/cart"
            aria-label={`Cart with ${cart.count} item${cart.count === 1 ? "" : "s"}`}
            className="relative rounded-full border border-border p-2.5 hover:border-primary sm:px-4"
          >
            <ShoppingBag className="h-5 w-5 sm:hidden" />
            <span className="hidden sm:inline">Cart</span>
            {cart.count > 0 && (
              <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground sm:-right-2">
                {cart.count}
              </span>
            )}
          </Link>
          {session.isLoading || (user && adminRole.isLoading) ? (
            <span
              aria-hidden="true"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border text-muted-foreground"
            >
              …
            </span>
          ) : isAdmin ? (
            <Link
              to="/admin"
              aria-label="Dashboard"
              className="flex items-center gap-2 rounded-full bg-primary px-3 py-2.5 text-primary-foreground hover:opacity-90 sm:px-4"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
          ) : user ? (
            <div ref={menuRef} className="relative">
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label="Profile menu"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-controls="profile-menu"
                className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90"
              >
                <UserRound className="h-5 w-5" />
              </button>
              {menuOpen && (
                <div
                  id="profile-menu"
                  role="menu"
                  className="absolute right-0 mt-2 w-52 overflow-hidden rounded-2xl border border-border bg-card p-1.5 shadow-2xl"
                >
                  {user.email && (
                    <p className="truncate border-b border-border px-3 py-2 text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  )}
                  <Link
                    role="menuitem"
                    to="/account"
                    search={{ tab: "profile" }}
                    onClick={() => setMenuOpen(false)}
                    className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-secondary"
                  >
                    <UserRound className="h-4 w-4 text-primary" />
                    Profile
                  </Link>
                  <Link
                    role="menuitem"
                    to="/account"
                    search={{ tab: "orders" }}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-secondary"
                  >
                    <Package className="h-4 w-4 text-primary" />
                    My orders
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/account"
              search={{}}
              aria-label="Sign in"
              className="flex items-center gap-2 rounded-full bg-primary px-3 py-2.5 text-primary-foreground hover:opacity-90 sm:px-4"
            >
              <UserRound className="h-4 w-4" />
              <span className="hidden sm:inline">Sign in</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
