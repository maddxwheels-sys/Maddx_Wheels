import { pageWindow } from "@/lib/pagination";

type PaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  /** e.g. "cars" — used in aria labels. */
  label?: string;
};

const pageBtn =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border px-3 text-sm font-medium transition hover:border-primary disabled:cursor-not-allowed disabled:opacity-40";

/** Accessible pager: prev/next + windowed page numbers, current page marked. */
export function Pagination({
  page,
  totalPages: pages,
  onPageChange,
  disabled,
  label = "results",
}: PaginationProps) {
  if (pages <= 1) return null;
  const window = pageWindow(page, pages);
  return (
    <nav
      aria-label={`Pagination for ${label}`}
      className="mt-8 flex flex-wrap items-center justify-center gap-2"
    >
      <button
        type="button"
        disabled={disabled || page <= 1}
        onClick={() => onPageChange(page - 1)}
        aria-label="Previous page"
        className={pageBtn}
      >
        ← Prev
      </button>
      {window.map((p, i) => {
        const prev = window[i - 1];
        const gap = prev != null && p - prev > 1 ? `gap-${p}` : null;
        return (
          <span key={p} className="inline-flex items-center gap-2">
            {gap && (
              <span aria-hidden="true" className="px-1 text-muted-foreground">
                …
              </span>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPageChange(p)}
              aria-label={`Page ${p} of ${pages}`}
              aria-current={p === page ? "page" : undefined}
              className={`${pageBtn} ${p === page ? "border-primary bg-primary text-primary-foreground" : ""}`}
            >
              {p}
            </button>
          </span>
        );
      })}
      <button
        type="button"
        disabled={disabled || page >= pages}
        onClick={() => onPageChange(page + 1)}
        aria-label="Next page"
        className={pageBtn}
      >
        Next →
      </button>
    </nav>
  );
}
