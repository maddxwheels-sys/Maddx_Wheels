import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { categoriesQuery, fetchCarsPage, settingsQuery } from "@/lib/shop";
import { SiteHeader, IG } from "@/components/SiteHeader";
import { CarCard } from "@/components/CarCard";
import { CarGridSkeleton } from "@/components/Skeleton";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { cat?: string } =>
    typeof search["cat"] === "string" ? { cat: search["cat"] } : {},
  head: () => ({
    meta: [
      { title: "Maddx Wheels Chennai — Hot Wheels, Mini GT, Die-cast & RC Cars" },
      {
        name: "description",
        content:
          "Shop Hot Wheels, Hot Wheels Premium, Mini GT, Inno64 and RC cars online from Maddx Wheels, Chennai. New cars added daily.",
      },
      { property: "og:title", content: "Maddx Wheels Chennai" },
      {
        property: "og:description",
        content: "Collectible die-cast and RC cars, new drops every day. Order online.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { cat } = Route.useSearch();
  const settings = useQuery(settingsQuery);
  const cats = useQuery(categoriesQuery);
  const video = settings.data?.hero_video_url;
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    setVideoFailed(false);
  }, [video]);
  const effectiveCat =
    cat && cats.isSuccess && cats.data.some((c) => c.id === cat) ? cat : undefined;
  const catsPending = !!cat && !cats.isSuccess && !cats.isError;
  // Featured strip: server-paged (12) instead of downloading the whole catalog.
  const cars = useQuery({
    queryKey: ["home-cars", effectiveCat ?? "all"],
    queryFn: () => fetchCarsPage({ categoryId: effectiveCat, page: 1, pageSize: 12 }),
    enabled: !catsPending,
  });
  const list = cars.data?.cars ?? [];
  const activeCat = cats.data?.find((c) => c.id === effectiveCat);
  const catName = (id: string | null) => cats.data?.find((c) => c.id === id)?.name;

  return (
    <main className="bg-background text-foreground">
      <section className="relative h-[100svh] min-h-[520px] w-full overflow-hidden">
        {video && !videoFailed ? (
          <video
            key={video}
            src={video}
            autoPlay
            muted
            loop
            playsInline
            aria-hidden="true"
            tabIndex={-1}
            onError={() => setVideoFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--primary)_0%,transparent_65%)] opacity-40" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-background/30" />
        <SiteHeader overlay />
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-7xl px-5 pb-16 sm:px-8 sm:pb-24">
          {(!video || videoFailed) && (
            <img
              src="/favicon.png"
              alt=""
              className="mb-6 h-28 w-28 rounded-2xl object-cover shadow-2xl sm:h-36 sm:w-36"
            />
          )}
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-primary">
            Chennai · Die-cast & RC
          </p>
          <h1 className="mt-2 max-w-4xl font-display text-5xl leading-[0.95] sm:text-7xl lg:text-8xl">
            Collect the legends.
            <br />
            Drive the dream.
          </h1>
          <p className="mt-4 max-w-md text-sm text-muted-foreground sm:text-base">
            Hot Wheels, Mini GT, Inno64 and RC cars — new drops added every day.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="#cars"
              className="rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90"
            >
              Shop cars
            </a>
            <a
              href={IG}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-border bg-card/60 px-6 py-3 font-semibold backdrop-blur hover:border-primary"
            >
              Follow on Instagram
            </a>
          </div>
        </div>
      </section>

      <section id="categories" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-16 sm:px-8">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-display text-4xl sm:text-5xl">Categories</h2>
          <Link
            to="/"
            hash="cars"
            search={{}}
            className="text-xs font-semibold uppercase tracking-wider text-primary"
          >
            View all →
          </Link>
        </div>
        {cats.isError && (
          <p className="mt-4 text-sm text-muted-foreground">
            Couldn't load categories.{" "}
            <button
              type="button"
              onClick={() => cats.refetch()}
              className="font-semibold text-primary hover:underline"
            >
              Retry
            </button>
          </p>
        )}
        <div className="no-scrollbar -mx-5 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-3 lg:grid-cols-4">
          {(cats.data ?? []).map((c) => (
            <Link
              key={c.id}
              to="/"
              search={{ cat: c.id }}
              hash="cars"
              className={`group relative aspect-[16/10] w-[68%] shrink-0 snap-start overflow-hidden rounded-2xl border bg-card sm:w-auto ${effectiveCat === c.id ? "border-primary" : "border-border"}`}
            >
              {c.image_url && (
                <img
                  src={c.image_url}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              )}
              <div className="absolute inset-0 bg-background/55 transition group-hover:bg-background/40" />
              <span className="absolute inset-0 grid place-items-center p-3 text-center font-display text-2xl text-foreground drop-shadow-[0_2px_6px_var(--primary)] sm:text-4xl">
                {c.name}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section id="cars" className="mx-auto max-w-7xl scroll-mt-20 px-5 pb-20 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-display text-4xl sm:text-5xl">
            {activeCat ? activeCat.name : "All cars"}
          </h2>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {cars.data ? `${cars.data.total} car${cars.data.total === 1 ? "" : "s"}` : ""}
            </span>
            <Link
              to="/cars"
              search={effectiveCat ? { cat: effectiveCat } : {}}
              className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline"
            >
              Full page →
            </Link>
          </div>
        </div>
        <div className="no-scrollbar mt-5 flex gap-2 overflow-x-auto pb-2">
          <Link
            to="/"
            search={{}}
            hash="cars"
            className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${!effectiveCat ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
          >
            All
          </Link>
          {(cats.data ?? []).map((c) => (
            <Link
              key={c.id}
              to="/"
              search={{ cat: c.id }}
              hash="cars"
              className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${effectiveCat === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
            >
              {c.name}
            </Link>
          ))}
        </div>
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
          <CarGridSkeleton count={8} />
        ) : list.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
            No cars here yet — new drops are coming soon.
          </p>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
            {list.map((c) => (
              <CarCard key={c.id} car={c} category={catName(c.category_id)} />
            ))}
          </div>
        )}
        {cars.data && cars.data.total > list.length && (
          <p className="mt-8 text-center">
            <Link
              to="/cars"
              search={effectiveCat ? { cat: effectiveCat } : {}}
              className="inline-flex min-h-11 items-center rounded-full border border-primary px-6 py-2 text-sm font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
            >
              View all {cars.data.total} cars →
            </Link>
          </p>
        )}
      </section>

      <footer className="border-t border-border px-5 py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Maddx Wheels · Chennai ·{" "}
        <a href={IG} target="_blank" rel="noreferrer" className="hover:text-primary">
          @maddx_wheels_chennai
        </a>
      </footer>
    </main>
  );
}
