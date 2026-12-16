import { Skeleton } from "@/components/ui/skeleton";

/** Card-grid placeholder while cars load (prevents layout shift / blank flash). */
export function CarGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4"
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-border bg-card">
          <Skeleton className="aspect-square w-full" />
          <div className="space-y-2 p-4">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading cars…
      </span>
    </div>
  );
}

export function RowsSkeleton({ rows = 5, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <div className="mt-6 space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-xl" />
      ))}
      <span className="sr-only" role="status">
        {label}
      </span>
    </div>
  );
}
