import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { CAR_SORTS, categoriesQuery, fetchCarsPage, type CarSort } from "@/lib/shop";
import { SiteHeader, IG } from "@/components/SiteHeader";
import { CarCard } from "@/components/CarCard";
import { CarGridSkeleton } from "@/components/Skeleton";
import { Pagination } from "@/components/Pagination";

type CarsSearch = {
  cat?: string;
  q?: string;
  inStock?: "1";
  sort?: CarSort;
  page?: number;
};

const PAGE_SIZE = 24;

function validateSearch(search: Record<string, unknown>): CarsSearch {
  const out: CarsSearch = {};
  if (typeof search["cat"] === "string" && search["cat"]) out.cat = search["cat"];
  if (typeof search["q"] === "string" && search["q"]) out.q = search["q"];
  if (search["inStock"] === "1" || search["inStock"] === 1 || search["inStock"] === true)
    out.inStock = "1";
  if (
    typeof search["sort"] === "string" &&
    (CAR_SORTS as readonly string[]).includes(search["sort"])
  ) {
    out.sort = search["sort"] as CarSort;
  }
  const page = Number(search["page"]);
  if (Number.isInteger(page) && page > 1) out.page = page;
  return out;
}

export const Route = createFileRoute("/cars")({
  validateSearch,
  head: () => ({
    meta: [
      { title: "All Cars — Maddx Wheels Chennai" },
      {
        name: "description",
        content:
          "Browse all Hot Wheels, Hot Wheels Premium, Mini GT, Inno64 and RC cars in stock at Maddx Wheels Chennai.",
      },
      { property: "og:title", content: "All Cars — Maddx Wheels Chennai" },
      {
        property: "og:description",
        content: "Browse the full Maddx Wheels die-cast and RC car catalog.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CarsPage,
});

function CarsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const cats = useQuery(categoriesQuery);
  const [queryInput, setQueryInput] = useState(search.q ?? "");

  // Keep the input in sync when navigating back/forward to a shared link.
  useEffect(() => {
    setQueryInput(search.q ?? "");
  }, [search.q]);

  /** Build the next search object, dropping keys set to undefined (clears params). */
  const searchWith = (patch: {
    [K in keyof CarsSearch]?: CarsSearch[K] | undefined;
  }): CarsSearch => {
    const nextSearch: CarsSearch = { ...search };
    for (const [k, v] of Object.entries(patch) as [
      keyof CarsSearch,
      CarsSearch[keyof CarsSearch],
    ][]) {
      if (v === undefined) delete nextSearch[k];
      else (nextSearch as Record<string, unknown>)[k] = v;
    }
    return nextSearch;
  };

  // Debounced search → URL (page resets to 1 whenever the term changes).
  useEffect(() => {
    if (queryInput === (search.q ?? "")) return;
    const t = setTimeout(() => {
      void navigate({
        to: "/cars",
        search: searchWith({ q: queryInput.trim() || undefined, page: undefined }),
        replace: true,
      });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryInput]);

  const effectiveCat =
    search.cat && cats.isSuccess && cats.data.some((c) => c.id === search.cat)
      ? search.cat
      : undefined;
  const catsPending = !!search.cat && !cats.isSuccess && !cats.isError;
  const activeCat = cats.data?.find((c) => c.id === effectiveCat);
  const catName = (id: string | null) => cats.data?.find((c) => c.id === id)?.name;
  const page = search.page ?? 1;
  const sort: CarSort = search.sort ?? "newest";
  const hasFilters = !!(effectiveCat || search.q || search.inStock);

  const cars = useQuery({
    queryKey: [
      "cars-page",
      effectiveCat ?? "all",
      search.q ?? "",
      search.inStock ?? "",
      sort,
      page,
    ],
    queryFn: () =>
      fetchCarsPage({
        categoryId: effectiveCat,
        search: search.q,
        inStockOnly: search.inStock === "1",
        sort,
        page,
        pageSize: PAGE_SIZE,
      }),
    enabled: !catsPending,
  });

  const result = cars.data;
  const totalPages = result?.totalPages ?? 1;

  function goToPage(nextPage: number) {
    void navigate({
      to: "/cars",
      search: searchWith({ page: nextPage > 1 ? nextPage : undefined }),
    });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">
              Full garage
            </p>
            <h1 className="mt-1 font-display text-4xl sm:text-5xl lg:text-6xl">
              {activeCat ? activeCat.name : "All cars"}
            </h1>
          </div>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {result ? `${result.total} car${result.total === 1 ? "" : "s"}` : "…"}
          </span>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search cars…"
              aria-label="Search cars"
              className="min-h-11 w-full rounded-full border border-input bg-card py-2 pl-9 pr-4 text-sm outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={search.inStock === "1"}
                onChange={(e) =>
                  void navigate({
                    to: "/cars",
                    search: searchWith({
                      inStock: e.target.checked ? "1" : undefined,
                      page: undefined,
                    }),
                  })
                }
                className="h-5 w-5 accent-primary"
              />
              In stock only
            </label>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
              Sort
              <select
                value={sort}
                aria-label="Sort cars"
                onChange={(e) =>
                  void navigate({
                    to: "/cars",
                    search: searchWith({ sort: e.target.value as CarSort, page: undefined }),
                  })
                }
                className="min-h-11 rounded-full border border-input bg-card px-3 py-2 text-sm text-foreground outline-hidden focus:border-primary"
              >
                <option value="newest">Newest first</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
          </div>
        </div>

        <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible">
          <Link
            to="/cars"
            search={searchWith({ cat: undefined, page: undefined })}
            aria-current={!effectiveCat ? "true" : undefined}
            className={`shrink-0 rounded-full border px-4 py-2 text-sm ${
              !effectiveCat
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border hover:border-primary"
            }`}
          >
            All
          </Link>
          {(cats.data ?? []).map((c) => (
            <Link
              key={c.id}
              to="/cars"
              search={searchWith({ cat: c.id, page: undefined })}
              aria-current={effectiveCat === c.id ? "true" : undefined}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm ${
                effectiveCat === c.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:border-primary"
              }`}
            >
              {c.name}
            </Link>
          ))}
        </div>

        {cats.isError && (
          <p className="mt-3 text-sm text-muted-foreground">
            Couldn't load categories.{" "}
            <button
              type="button"
              disabled={cats.isFetching}
              onClick={() => cats.refetch()}
              className="font-semibold text-primary hover:underline disabled:opacity-50"
            >
              Retry
            </button>
          </p>
        )}

        {cars.isError ? (
          <div className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">Couldn't load cars. Please try again.</p>
            <button
              type="button"
              disabled={cars.isFetching}
              onClick={() => cars.refetch()}
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {cars.isFetching ? "Retrying…" : "Retry"}
            </button>
          </div>
        ) : cars.isLoading || catsPending ? (
          <CarGridSkeleton />
        ) : !result || result.cars.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">
              {hasFilters
                ? "No cars match these filters."
                : "No cars here yet — new drops are coming soon."}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQueryInput("");
                  void navigate({ to: "/cars", search: {} });
                }}
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-primary px-5 py-2 text-sm font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {result.cars.map((c) => (
                <CarCard key={c.id} car={c} category={catName(c.category_id)} />
              ))}
            </div>
            <Pagination
              page={Math.min(page, totalPages)}
              totalPages={totalPages}
              onPageChange={goToPage}
              label="cars"
            />
            <p className="mt-3 text-center text-xs text-muted-foreground" aria-live="polite">
              Page {Math.min(page, totalPages)} of {totalPages} · showing {result.cars.length} of{" "}
              {result.total} cars
            </p>
          </>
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
