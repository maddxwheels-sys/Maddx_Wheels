/** Pure pagination helpers shared by every list view (cars, orders, customers). */

/** Escape a user term for a PostgREST `ilike` pattern: `\`, `%`, `_` are literal. */
export function escapeLike(term: string): string {
  return term.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Escape a term for embedding inside a PostgREST `.or(...)` filter string.
 * Commas/parens would break the filter grammar, so they are stripped after
 * LIKE-escaping (search UX accepts this; the term is still literal-matched).
 */
export function escapeOrTerm(term: string): string {
  return escapeLike(term).replace(/[,()]/g, " ").trim();
}

/** Inclusive range for Supabase `.range(from, to)` (0-based, both ends inclusive). */
export function pageRange(page: number, pageSize: number): { from: number; to: number } {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const current = Math.max(1, Math.floor(page) || 1);
  const from = (current - 1) * size;
  return { from, to: from + size - 1 };
}

export function totalPages(total: number, pageSize: number): number {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  if (!Number.isFinite(total) || total <= 0) return 1;
  return Math.max(1, Math.ceil(total / size));
}

/** Clamp a requested page into the valid range for a known total. */
export function clampPage(page: number, total: number, pageSize: number): number {
  const current = Math.max(1, Math.floor(page) || 1);
  return Math.min(current, totalPages(total, pageSize));
}

/**
 * Slice an in-memory list the same way the server pages (used by tests and
 * any client-only fallback). Stable pagination requires the caller to sort
 * with a unique secondary key (e.g. `id`) before calling this.
 */
export function paginateArray<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): { pageItems: T[]; page: number; totalPages: number; total: number } {
  const total = items.length;
  const pages = totalPages(total, pageSize);
  const current = clampPage(page, total, pageSize);
  const { from, to } = pageRange(current, pageSize);
  return { pageItems: items.slice(from, to + 1), page: current, totalPages: pages, total };
}

/** Page numbers to render (current ± neighbours, always including first/last). */
export function pageWindow(current: number, pages: number, radius = 1): number[] {
  const out = new Set<number>([1, pages, current]);
  for (let p = current - radius; p <= current + radius; p++) {
    if (p >= 1 && p <= pages) out.add(p);
  }
  return [...out].sort((a, b) => a - b);
}
