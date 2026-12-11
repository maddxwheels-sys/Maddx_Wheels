import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, ShoppingBag, UserRound } from "lucide-react";
import { useCart } from "@/components/CartProvider";
import { fetchIsAdmin, sessionQuery } from "@/lib/commerce";

export const IG = "https://www.instagram.com/maddx_wheels_chennai";

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const cart = useCart();
  const session = useQuery(sessionQuery);
  const user = session.data?.user;
  const adminRole = useQuery({ queryKey: ["is-admin", user?.id], queryFn: () => fetchIsAdmin(user!.id, user!.email), enabled: !!user });
  const isAdmin = adminRole.data === true;
  return (
    <header className={`${overlay ? "absolute" : "sticky bg-background/90 backdrop-blur border-b border-border"} inset-x-0 top-0 z-20`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6">
        <Link to="/" search={{}} className="flex min-w-0 items-center gap-2 sm:gap-3">
          <img src="/favicon.png" alt="Maddx Wheels Chennai logo" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-primary sm:h-12 sm:w-12" />
          <span className="truncate font-display text-lg tracking-wide sm:text-2xl">MADDX<span className="text-primary">WHEELS</span></span>
        </Link>
        <nav className="flex shrink-0 items-center gap-1.5 text-sm font-medium sm:gap-3">
          <Link to="/" hash="categories" search={{}} className="hidden hover:text-primary lg:inline">Categories</Link>
          <Link to="/cars" search={{}} className="rounded-full px-2.5 py-1.5 hover:text-primary">All cars</Link>
          <Link to="/cart" aria-label={`Cart with ${cart.count} item${cart.count === 1 ? "" : "s"}`} className="relative rounded-full border border-border p-2.5 hover:border-primary sm:px-4">
            <ShoppingBag className="h-5 w-5 sm:hidden" />
            <span className="hidden sm:inline">Cart</span>
            {cart.count > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground sm:-right-2">{cart.count}</span>}
          </Link>
          {session.isLoading || (user && adminRole.isLoading) ? (
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border text-muted-foreground">…</span>
          ) : (
            <>
              {isAdmin && (
                <Link to="/admin" aria-label="Dashboard" className="flex items-center gap-2 rounded-full bg-primary px-3 py-2.5 text-primary-foreground hover:opacity-90 sm:px-4">
                  <LayoutDashboard className="h-4 w-4" />
                  <span className="hidden sm:inline">Dashboard</span>
                </Link>
              )}
              <Link to="/account" search={{}} aria-label={user ? "My account" : "Sign in"} className="flex items-center gap-2 rounded-full bg-primary px-3 py-2.5 text-primary-foreground hover:opacity-90 sm:px-4">
                <UserRound className="h-4 w-4" />
                <span className="hidden sm:inline">{user ? "My account" : "Sign in"}</span>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
