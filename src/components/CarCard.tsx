import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useCart } from "@/components/CartProvider";
import { ImageLightbox } from "@/components/ImageLightbox";
import { formatINR } from "@/lib/format";
import type { Car } from "@/lib/shop";

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function CarCard({ car, category }: { car: Car; category?: string | undefined }) {
  const sold = car.stock === "Sold out" || !(car.quantity > 0);
  const imageUrl = car.image_url && isHttpsUrl(car.image_url) ? car.image_url : null;
  const cart = useCart();
  const cartLine = cart.lines.find((line) => line.car_id === car.id);
  const inCart = !!cartLine;
  const atLimit = sold || (cartLine?.quantity ?? 0) >= car.quantity;
  const [showImg, setShowImg] = useState(true);
  const [lightbox, setLightbox] = useState(false);

  useEffect(() => {
    setShowImg(true);
  }, [car.image_url]);

  function handleAdd() {
    cart.add(car);
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-primary">
      <div className="relative aspect-square overflow-hidden bg-secondary">
        {imageUrl && showImg ? (
          <button
            type="button"
            onClick={() => setLightbox(true)}
            aria-label={`View full photo of ${car.name}`}
            className="block h-full w-full cursor-zoom-in"
          >
            <img
              src={imageUrl}
              alt={car.name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setShowImg(false)}
              className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
            />
          </button>
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">
            No photo
          </div>
        )}
        <span
          className={`pointer-events-none absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
            sold ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground"
          }`}
        >
          {car.stock}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground sm:text-xs">
          {category ? `${category} · ` : ""}
          {sold ? "Sold out" : car.stock === "Pre-order" ? "Pre-order" : `${car.quantity} left`}
        </p>
        <h3 className="mt-1 line-clamp-2 font-semibold leading-tight sm:text-lg">{car.name}</h3>
        {car.description && (
          <p className="mt-1 hidden line-clamp-2 text-sm text-muted-foreground sm:block">
            {car.description}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="font-display text-xl text-primary sm:text-2xl">
            {formatINR(car.price)}
          </span>
          {inCart && cartLine ? (
            <div className="inline-flex items-center rounded-full border border-primary bg-primary/10">
              <button
                type="button"
                aria-label={`Decrease ${car.name} quantity`}
                onClick={() => cart.setQuantity(car.id, cartLine.quantity - 1)}
                className="grid min-h-11 w-11 place-items-center rounded-l-full text-primary transition hover:bg-primary hover:text-primary-foreground"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span
                aria-live="polite"
                className="min-w-6 px-1 text-center text-sm font-semibold tabular-nums"
              >
                {cartLine.quantity}
              </span>
              <button
                type="button"
                aria-label={`Increase ${car.name} quantity`}
                disabled={atLimit || cartLine.quantity >= 20}
                onClick={handleAdd}
                className="grid min-h-11 w-11 place-items-center rounded-r-full text-primary transition hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={sold}
              onClick={handleAdd}
              className="min-h-11 rounded-full border border-primary px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground enabled:hover:bg-primary enabled:hover:text-primary-foreground"
            >
              {sold ? "Unavailable" : "Add to cart"}
            </button>
          )}
        </div>
      </div>
      {lightbox && imageUrl && (
        <ImageLightbox url={imageUrl} name={car.name} onClose={() => setLightbox(false)} />
      )}
    </article>
  );
}
