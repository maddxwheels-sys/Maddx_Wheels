import { useCart } from "@/components/CartProvider";
import { formatINR } from "@/lib/format";
import type { Car } from "@/lib/shop";

export function CarCard({ car, category }: { car: Car; category?: string | undefined }) {
  const sold = car.stock === "Sold out" || car.quantity <= 0;
  const cart = useCart();
  const cartLine = cart.lines.find((line) => line.car_id === car.id);
  const inCart = !!cartLine;
  const atLimit = (cartLine?.quantity ?? 0) >= car.quantity;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-primary">
      <div className="relative aspect-square overflow-hidden bg-secondary">
        {car.image_url ? (
          <img
            src={car.image_url}
            alt={car.name}
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">No photo</div>
        )}
        <span
          className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
            sold ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground"
          }`}
        >
          {car.stock}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground sm:text-xs">
          {category ? `${category} · ` : ""}{sold ? "Sold out" : `${car.quantity} left`}
        </p>
        <h3 className="mt-1 line-clamp-2 font-semibold leading-tight sm:text-lg">{car.name}</h3>
        {car.description && (
          <p className="mt-1 hidden line-clamp-2 text-sm text-muted-foreground sm:block">{car.description}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="font-display text-xl text-primary sm:text-2xl">{formatINR(car.price)}</span>
          <button
            disabled={sold || atLimit}
            onClick={() => cart.add(car)}
            className="rounded-full border border-primary px-3 py-1.5 text-xs font-semibold hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
          >
            {sold ? "Unavailable" : atLimit ? "Max in cart" : inCart ? "Add another" : "Add to cart"}
          </button>
        </div>
      </div>
    </article>
  );
}
