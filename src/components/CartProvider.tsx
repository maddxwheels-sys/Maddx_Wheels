import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Car } from "@/lib/shop";
import { supabase } from "@/integrations/supabase/client";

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
  total: number;
  lastAdded: string | null;
  add: (car: Car) => boolean;
  remove: (carId: string) => void;
  setQuantity: (carId: string, quantity: number) => void;
  clear: () => void;
  reconcile: (fresh: Car[]) => void;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "maddx-cart-v1";

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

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
          if (typeof carId !== "string" || carId.length === 0) continue;
          if (typeof name !== "string") continue;
          if (typeof stock !== "string") continue;
          if (typeof price !== "number" || !Number.isFinite(price) || price < 0) continue;
          if (typeof rawQuantity !== "number" || !Number.isInteger(rawQuantity) || rawQuantity < 1) continue;
          if (imageUrl != null && !(typeof imageUrl === "string" && imageUrl.startsWith("https://"))) {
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
        setLines([...deduped.values()].slice(0, 20));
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
      if (event === "SIGNED_OUT") setLines([]);
    });
    return () => subscription.unsubscribe();
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      loaded,
      lines,
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      total: lines.reduce((sum, line) => sum + line.price * line.quantity, 0),
      lastAdded,
      add: (car) => {
        if (!Number.isFinite(car.quantity) || car.quantity <= 0 || car.stock === "Sold out") return false;
        const cap = Math.min(20, car.quantity);
        if (cap < 1) return false;
        const existing = lines.find((line) => line.car_id === car.id);
        if (existing) {
          if (existing.quantity >= cap) return false;
          setLines((current) =>
            current.map((line) =>
              line.car_id === car.id ? { ...line, quantity: Math.min(cap, line.quantity + 1) } : line,
            ),
          );
        } else {
          if (lines.length >= 20) return false;
          setLines((current) => {
            if (current.length >= 20) return current;
            if (current.some((line) => line.car_id === car.id)) {
              return current.map((line) =>
                line.car_id === car.id ? { ...line, quantity: Math.min(cap, line.quantity + 1) } : line,
              );
            }
            return [
              ...current,
              { car_id: car.id, name: car.name, price: car.price, image_url: car.image_url, stock: car.stock, quantity: 1 },
            ];
          });
        }
        setLastAdded(car.name);
        return true;
      },
      remove: (carId) => setLines((current) => current.filter((line) => line.car_id !== carId)),
      setQuantity: (carId, quantity) => {
        if (!Number.isFinite(quantity)) return;
        const next = Math.floor(quantity);
        setLines((current) =>
          next < 1
            ? current.filter((line) => line.car_id !== carId)
            : current.map((line) => (line.car_id === carId ? { ...line, quantity: Math.min(20, next) } : line)),
        );
      },
      clear: () => {
        setLines([]);
        setLastAdded(null);
      },
      reconcile: (fresh) => {
        if (!Array.isArray(fresh)) return;
        const byId = new Map(fresh.map((car) => [car.id, car]));
        setLines((current) =>
          current.flatMap((line) => {
            const car = byId.get(line.car_id);
            if (!car) return [];
            if (car.stock === "Sold out" || !Number.isFinite(car.quantity) || car.quantity <= 0) return [];
            if (!Number.isFinite(car.price) || car.price < 0) return [];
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
          }),
        );
      },
    }),
    [lines, lastAdded, loaded],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
