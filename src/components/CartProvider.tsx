import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Car } from "@/lib/shop";
import { supabase } from "@/integrations/supabase/client";
import { calculateOrderTotals } from "@/lib/commerce";

export type CartLine = {
  car_id: string;
  name: string;
  price: number;
  image_url: string | null;
  stock: string;
  quantity: number;
};

type CartContextValue = {
  loaded: boolean;
  lines: CartLine[];
  count: number;
  subtotal: number;
  shipping: number;
  total: number;
  lastAdded: string | null;
  add: (car: Car) => boolean;
  remove: (carId: string) => void;
  setQuantity: (carId: string, quantity: number, maxQuantity?: number) => void;
  clear: () => void;
  reconcile: (fresh: Car[]) => CartLine[];
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "maddx-cart-v1";
const VALID_STOCK = new Set(["In stock", "Few left", "Pre-order", "Sold out"]);

function isHttpsUrl(value: string): boolean {
  if (value.length > 2048) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const linesRef = useRef<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    if (!lastAdded) return;
    const t = setTimeout(() => setLastAdded(null), 2500);
    return () => clearTimeout(t);
  }, [lastAdded]);

  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(parsed)) {
        const deduped = new Map<string, CartLine>();
        for (const raw of parsed) {
          if (!raw || typeof raw !== "object") continue;
          const line = raw as Record<string, unknown>;
          const carId = line["car_id"];
          const name = line["name"];
          const stock = line["stock"];
          const price = line["price"];
          const rawQuantity = line["quantity"];
          const imageUrl = line["image_url"];
          if (typeof carId !== "string" || carId.length === 0 || carId.length > 64) continue;
          if (typeof name !== "string" || name.length < 1 || name.length > 200) continue;
          if (typeof stock !== "string" || !VALID_STOCK.has(stock)) continue;
          if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price > 10000000) continue;
          if (typeof rawQuantity !== "number" || !Number.isInteger(rawQuantity) || rawQuantity < 1) continue;
          if (imageUrl != null && !(typeof imageUrl === "string" && isHttpsUrl(imageUrl))) {
            continue;
          }
          const quantity = Math.min(20, rawQuantity);
          const existing = deduped.get(carId);
          if (existing) {
            existing.quantity = Math.max(existing.quantity, quantity);
            continue;
          }
          deduped.set(carId, {
            car_id: carId,
            name,
            price,
            image_url: typeof imageUrl === "string" ? imageUrl : null,
            stock,
            quantity,
          });
        }
        const restored = [...deduped.values()].slice(0, 20);
        linesRef.current = restored;
        setLines(restored);
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors (private mode / quota).
      }
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // Ignore storage errors (private mode / quota).
    }
  }, [lines, loaded]);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        linesRef.current = [];
        setLines([]);
        setLastAdded(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const value = useMemo<CartContextValue>(() => {
    const count = lines.reduce((sum, line) => sum + line.quantity, 0);
    const rawSubtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
    const { subtotal, shipping, total } = calculateOrderTotals(rawSubtotal, count);
    return {
      loaded,
      lines,
      count,
      subtotal,
      shipping,
      total,
      lastAdded,
      add: (car) => {
        if (!car || typeof car !== "object") return false;
        if (typeof car.id !== "string" || car.id.trim().length === 0) return false;
        if (typeof car.name !== "string" || car.name.trim().length === 0) return false;
        if (!Number.isInteger(car.quantity) || car.quantity <= 0 || car.stock === "Sold out") return false;
        if (!Number.isFinite(car.price) || car.price < 0) return false;
        if (car.image_url !== null && !(typeof car.image_url === "string" && isHttpsUrl(car.image_url))) return false;
        const cap = Math.min(20, car.quantity);
        if (cap < 1) return false;
        const computeNext = (current: CartLine[]): CartLine[] | null => {
          const existing = current.find((line) => line.car_id === car.id);
          if (existing) {
            if (existing.quantity >= cap) return null;
            return current.map((line) =>
              line.car_id === car.id
                ? {
                    ...line,
                    name: car.name,
                    price: car.price,
                    image_url: car.image_url,
                    stock: car.stock,
                    quantity: Math.min(cap, line.quantity + 1),
                  }
                : line,
            );
          }
          if (current.length >= 20) return null;
          return [
            ...current,
            { car_id: car.id, name: car.name, price: car.price, image_url: car.image_url, stock: car.stock, quantity: 1 },
          ];
        };
        const currentLines = linesRef.current;
        const nextLines = computeNext(currentLines);
        if (!nextLines) return false;
        linesRef.current = nextLines;
        setLines(nextLines);
        setLastAdded(car.name);
        return true;
      },
      remove: (carId) => {
        const nextLines = linesRef.current.filter((line) => line.car_id !== carId);
        linesRef.current = nextLines;
        setLines(nextLines);
      },
      setQuantity: (carId, quantity, maxQuantity) => {
        if (!Number.isFinite(quantity)) return;
        const nextQuantity = Math.floor(quantity);
        let cap = 20;
        if (maxQuantity !== undefined && Number.isFinite(maxQuantity)) {
          cap = Math.min(20, Math.floor(maxQuantity));
        }
        const clamped = Math.min(cap, nextQuantity);
        const nextLines =
          clamped < 1
            ? linesRef.current.filter((line) => line.car_id !== carId)
            : linesRef.current.map((line) => (line.car_id === carId ? { ...line, quantity: clamped } : line));
        linesRef.current = nextLines;
        setLines(nextLines);
      },
      clear: () => {
        linesRef.current = [];
        setLines([]);
        setLastAdded(null);
      },
      reconcile: (fresh) => {
        if (!Array.isArray(fresh)) return linesRef.current;
        const byId = new Map<string, Car>();
        for (const car of fresh) {
          if (!car || typeof car !== "object") continue;
          if (typeof car.id !== "string" || car.id.length === 0) continue;
          if (typeof car.name !== "string" || car.name.length === 0) continue;
          if (!Number.isFinite(car.price) || car.price < 0 || car.price > 10000000) continue;
          if (car.image_url !== null && !(typeof car.image_url === "string" && isHttpsUrl(car.image_url))) continue;
          if (typeof car.quantity !== "number" || !Number.isFinite(car.quantity)) continue;
          const quantity = Math.floor(car.quantity);
          if (quantity < 1) continue;
          byId.set(car.id, { ...car, quantity });
        }
        const current = linesRef.current;
        const nextLines = current.flatMap((line) => {
          const car = byId.get(line.car_id);
          if (!car) return [];
          if (car.stock === "Sold out") return [];
          const quantity = Math.min(20, car.quantity, line.quantity);
          if (!Number.isFinite(quantity) || quantity < 1) return [];
          return [
            {
              car_id: line.car_id,
              name: car.name,
              price: car.price,
              image_url: car.image_url,
              stock: car.stock,
              quantity,
            },
          ];
        });
        const unchanged =
          nextLines.length === current.length &&
          nextLines.every((line, index) => {
            const existing = current[index];
            return (
              !!existing &&
              line.car_id === existing.car_id &&
              line.quantity === existing.quantity &&
              line.price === existing.price &&
              line.name === existing.name &&
              line.stock === existing.stock &&
              line.image_url === existing.image_url
            );
          });
        if (unchanged) return current;
        linesRef.current = nextLines;
        setLines(nextLines);
        return nextLines;
      },
    };
  }, [lines, lastAdded, loaded]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
