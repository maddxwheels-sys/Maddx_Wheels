import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { carsQuery, categoriesQuery } from "@/lib/shop";
import { SiteHeader, IG } from "@/components/SiteHeader";
import { CarCard } from "@/components/CarCard";

export const Route = createFileRoute("/cars")({
  validateSearch: (search: Record<string, unknown>): { cat?: string } =>
    typeof search["cat"] === "string" ? { cat: search["cat"] } : {},
  head: () => ({
    meta: [
      { title: "All Cars — Maddx Wheels Chennai" },
      { name: "description", content: "Browse all Hot Wheels, Hot Wheels Premium, Mini GT, Inno64 and RC cars in stock at Maddx Wheels Chennai." },
      { property: "og:title", content: "All Cars — Maddx Wheels Chennai" },
      { property: "og:description", content: "Browse the full Maddx Wheels die-cast and RC car catalog." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CarsPage,
});

function CarsPage() {
  const { cat } = Route.useSearch();
  const [query, setQuery] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const cats = useQuery(categoriesQuery);
  const cars = useQuery(carsQuery);

  const effectiveCat =
    cat && cats.isSuccess && cats.data.some((c) => c.id === cat) ? cat : undefined;
  const activeCat = cats.data?.find((c) => c.id === effectiveCat);
  const catName = (id: string | null) => cats.data?.find((c) => c.id === id)?.name;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (cars.data ?? []).filter((c) => {
      if (effectiveCat && c.category_id !== effectiveCat) return false;
      if (onlyInStock && (c.stock === "Sold out" || c.quantity <= 0)) return false;
      if (q && !c.name.toLowerCase().includes(q) && !(c.description ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cars.data, effectiveCat, onlyInStock, query]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">Full garage</p>
            <h1 className="mt-1 font-display text-4xl sm:text-5xl lg:text-6xl">
              {activeCat ? activeCat.name : "All cars"}
            </h1>
          </div>
          <span className="text-sm text-muted-foreground">
            {list.length} car{list.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cars…"
              aria-label="Search cars"
              className="w-full rounded-full border border-input bg-card py-2 pl-9 pr-4 text-sm outline-hidden focus:border-primary"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 self-start text-sm text-muted-foreground sm:self-auto">
            <input
              type="checkbox"
              checked={onlyInStock}
              onChange={(e) => setOnlyInStock(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            In stock only
          </label>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible">
          <Link
            to="/cars"
            search={{}}
            className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${
              !effectiveCat ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary"
            }`}
          >
            All
          </Link>
          {(cats.data ?? []).map((c) => (
            <Link
              key={c.id}
              to="/cars"
              search={{ cat: c.id }}
              className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${
                effectiveCat === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary"
              }`}
            >
              {c.name}
            </Link>
          ))}
        </div>

        {cats.isError && (
          <p className="mt-3 text-sm text-muted-foreground">
            Couldn't load categories.{" "}
            <button type="button" onClick={() => cats.refetch()} className="font-semibold text-primary hover:underline">
              Retry
            </button>
          </p>
        )}

        {cars.isError ? (
          <div className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">Couldn't load cars. Please try again.</p>
            <button
              type="button"
              onClick={() => cars.refetch()}
              className="mt-4 inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Retry
            </button>
          </div>
        ) : cars.isLoading ? (
          <p className="mt-10 text-muted-foreground">Loading cars…</p>
        ) : list.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
            No matching cars found.
          </p>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {list.map((c) => (
              <CarCard key={c.id} car={c} category={catName(c.category_id)} />
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-border px-5 py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Maddx Wheels · Chennai ·{" "}
        <a href={IG} target="_blank" rel="noreferrer" className="hover:text-primary">
          @maddx_wheels_chennai
        </a>
      </footer>
    </div>
  );
}
