import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Car } from "@/lib/shop";

export type CartLine = {
  car_id: string;
  name: string;
  price: number;
  image_url: string | null;
  stock: string;
  quantity: number;
};

type CartContextValue = {
  lines: CartLine[];
  count: number;
  total: number;
  lastAdded: string | null;
  add: (car: Car) => void;
  remove: (carId: string) => void;
  setQuantity: (carId: string, quantity: number) => void;
  clear: () => void;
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
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as CartLine[];
      if (Array.isArray(saved)) {
        setLines(saved.filter((line) => typeof line.car_id === "string" && Number.isFinite(line.price) && line.quantity > 0).slice(0, 20));
      }
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  }, [lines, loaded]);

  const value = useMemo<CartContextValue>(() => ({
    lines,
    count: lines.reduce((sum, line) => sum + line.quantity, 0),
    total: lines.reduce((sum, line) => sum + line.price * line.quantity, 0),
    lastAdded,
    add: (car) => {
      setLastAdded(car.name);
      setLines((current) => {
        const existing = current.find((line) => line.car_id === car.id);
        if (existing) return current.map((line) => line.car_id === car.id ? { ...line, quantity: Math.min(20, line.quantity + 1) } : line);
        if (current.length >= 20) return current;
        return [...current, { car_id: car.id, name: car.name, price: car.price, image_url: car.image_url, stock: car.stock, quantity: 1 }];
      });
    },
    remove: (carId) => setLines((current) => current.filter((line) => line.car_id !== carId)),
    setQuantity: (carId, quantity) => setLines((current) => quantity < 1
      ? current.filter((line) => line.car_id !== carId)
      : current.map((line) => line.car_id === carId ? { ...line, quantity: Math.min(20, quantity) } : line)),
    clear: () => { setLines([]); setLastAdded(null); },
  }), [lines, lastAdded]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
