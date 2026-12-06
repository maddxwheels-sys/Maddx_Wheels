import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { carsQuery, categoriesQuery, settingsQuery, type Car } from "@/lib/shop";
import { formatINR } from "@/lib/format";
import { SiteHeader, IG } from "@/components/SiteHeader";
import { useCart } from "@/components/CartProvider";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { cat?: string } =>
    typeof search["cat"] === "string" ? { cat: search["cat"] } : {},
  head: () => ({
    meta: [
      { title: "Maddx Wheels Chennai — Hot Wheels, Mini GT, Die-cast & RC Cars" },
      { name: "description", content: "Shop Hot Wheels, Hot Wheels Premium, Mini GT, Inno64 and RC cars online from Maddx Wheels, Chennai. New cars added daily." },
      { property: "og:title", content: "Maddx Wheels Chennai" },
      { property: "og:description", content: "Collectible die-cast and RC cars, new drops every day. Order online." },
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
  const cars = useQuery(carsQuery);
  const video = settings.data?.hero_video_url;
  const list = (cars.data ?? []).filter((c) => !cat || c.category_id === cat);
  const activeCat = cats.data?.find((c) => c.id === cat);
  const catName = (id: string | null) => cats.data?.find((c) => c.id === id)?.name;

  return (
    <main className="bg-background text-foreground">
      <section className="relative h-[100svh] min-h-[520px] w-full overflow-hidden">
        {video ? (
          <video key={video} src={video} autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--primary)_0%,transparent_65%)] opacity-40" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-background/30" />
        <SiteHeader overlay />
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-7xl px-5 pb-16 sm:px-8 sm:pb-24">
          {!video && <img src="/favicon.png" alt="" className="mb-6 h-28 w-28 rounded-2xl object-cover shadow-2xl sm:h-36 sm:w-36" />}
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-primary">Chennai · Die-cast & RC</p>
          <h1 className="mt-2 max-w-4xl font-display text-5xl leading-[0.95] sm:text-7xl lg:text-8xl">
            Collect the legends.<br />Drive the dream.
          </h1>
          <p className="mt-4 max-w-md text-sm text-muted-foreground sm:text-base">Hot Wheels, Mini GT, Inno64 and RC cars — new drops added every day.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="#cars" className="rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90">Shop cars</a>
            <a href={IG} target="_blank" rel="noreferrer" className="rounded-full border border-border bg-card/60 px-6 py-3 font-semibold backdrop-blur hover:border-primary">Follow on Instagram</a>
          </div>
        </div>
      </section>

      <section id="categories" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-16 sm:px-8">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-display text-4xl sm:text-5xl">Categories</h2>
          <Link to="/" hash="cars" search={{}} className="text-xs font-semibold uppercase tracking-wider text-primary">View all →</Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {(cats.data ?? []).map((c) => (
            <Link
              key={c.id}
              to="/"
              search={{ cat: c.id }}
              hash="cars"
              className={`group relative aspect-[16/10] overflow-hidden rounded-2xl border bg-card ${cat === c.id ? "border-primary" : "border-border"}`}
            >
              {c.image_url && <img src={c.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />}
              <div className="absolute inset-0 bg-background/55 transition group-hover:bg-background/40" />
              <span className="absolute inset-0 grid place-items-center p-3 text-center font-display text-2xl text-foreground drop-shadow-[0_2px_6px_var(--primary)] sm:text-4xl">{c.name}</span>
            </Link>
          ))}
        </div>
      </section>

      <section id="cars" className="mx-auto max-w-7xl scroll-mt-20 px-5 pb-20 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-display text-4xl sm:text-5xl">{activeCat ? activeCat.name : "All cars"}</h2>
          <span className="text-sm text-muted-foreground">{list.length} car{list.length === 1 ? "" : "s"}</span>
        </div>
        <div className="mt-5 flex gap-2 overflow-x-auto pb-2">
          <Link to="/" search={{}} hash="cars" className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${!cat ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>All</Link>
          {(cats.data ?? []).map((c) => (
            <Link key={c.id} to="/" search={{ cat: c.id }} hash="cars" className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${cat === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{c.name}</Link>
          ))}
        </div>
        {cars.isLoading ? (
          <p className="mt-10 text-muted-foreground">Loading cars…</p>
        ) : list.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">No cars here yet — new drops are coming soon.</p>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
            {list.map((c) => <CarCard key={c.id} car={c} category={catName(c.category_id)} />)}
          </div>
        )}
      </section>

      <footer className="border-t border-border px-5 py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Maddx Wheels · Chennai · <a href={IG} target="_blank" rel="noreferrer" className="hover:text-primary">@maddx_wheels_chennai</a>
      </footer>
    </main>
  );
}

function CarCard({ car, category }: { car: Car; category?: string | undefined }) {
  const sold = car.stock === "Sold out";
  const cart = useCart();
  const inCart = cart.lines.some((line) => line.car_id === car.id);
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-primary">
      <div className="relative aspect-square overflow-hidden bg-secondary">
        {car.image_url ? (
          <img src={car.image_url} alt={car.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">No photo</div>
        )}
        <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${sold ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground"}`}>{car.stock}</span>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        {category && <p className="text-[10px] uppercase tracking-wider text-muted-foreground sm:text-xs">{category}</p>}
        <h3 className="mt-1 line-clamp-2 font-semibold leading-tight sm:text-lg">{car.name}</h3>
        {car.description && <p className="mt-1 hidden line-clamp-2 text-sm text-muted-foreground sm:block">{car.description}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="font-display text-xl text-primary sm:text-2xl">{formatINR(car.price)}</span>
          <button disabled={sold} onClick={() => cart.add(car)} className="rounded-full border border-primary px-3 py-1.5 text-xs font-semibold hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground">{sold ? "Unavailable" : inCart ? "Add another" : "Add to cart"}</button>
        </div>
      </div>
    </article>
  );
}
