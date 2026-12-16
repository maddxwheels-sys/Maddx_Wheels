import { describe, expect, it } from "vitest";
import {
  clampPage,
  escapeLike,
  escapeOrTerm,
  pageRange,
  pageWindow,
  paginateArray,
  totalPages,
} from "@/lib/pagination";

describe("escapeLike / escapeOrTerm", () => {
  it("escapes LIKE wildcards so % and _ are literal", () => {
    expect(escapeLike("50%_off\\x")).toBe("50\\%\\_off\\\\x");
  });
  it("strips PostgREST or-filter grammar characters", () => {
    expect(escapeOrTerm("a,b(c)")).toBe("a b c");
    expect(escapeOrTerm("  hot wheels  ")).toBe("hot wheels");
  });
});

describe("pageRange / totalPages / clampPage", () => {
  it("builds inclusive 0-based ranges", () => {
    expect(pageRange(1, 24)).toEqual({ from: 0, to: 23 });
    expect(pageRange(3, 24)).toEqual({ from: 48, to: 71 });
  });
  it("computes pages and clamps out-of-range requests", () => {
    expect(totalPages(0, 24)).toBe(1);
    expect(totalPages(25, 24)).toBe(2);
    expect(totalPages(600, 24)).toBe(25);
    expect(clampPage(999, 600, 24)).toBe(25);
    expect(clampPage(0, 600, 24)).toBe(1);
  });
  it("windows page numbers around the current page", () => {
    expect(pageWindow(5, 10)).toEqual([1, 4, 5, 6, 10]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
  });
});

describe("paginateArray over 500+ records", () => {
  // 600 records with many tied created_at values — exactly the case that
  // breaks offset pagination without a unique secondary sort key.
  const records = Array.from({ length: 600 }, (_, i) => ({
    id: `car-${String(i).padStart(4, "0")}`,
    created_at: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`,
    category: i % 3 === 0 ? "premium" : "mainline",
  })).sort((a, b) =>
    a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : a.created_at < b.created_at ? 1 : -1,
  );

  for (const pageSize of [10, 24, 50, 100]) {
    it(`collects every record exactly once at pageSize=${pageSize}`, () => {
      const { totalPages: pages } = paginateArray(records, 1, pageSize);
      const seen: string[] = [];
      for (let p = 1; p <= pages; p++) {
        seen.push(...paginateArray(records, p, pageSize).pageItems.map((r) => r.id));
      }
      expect(seen.length).toBe(600);
      expect(new Set(seen).size).toBe(600); // no duplicates across pages
      expect(seen).toEqual(records.map((r) => r.id)); // no missing, order preserved
    });
  }

  it("preserves filters while paging (premium subset)", () => {
    const premium = records.filter((r) => r.category === "premium");
    expect(premium.length).toBe(200);
    const seen: string[] = [];
    const { totalPages: pages } = paginateArray(premium, 1, 24);
    expect(pages).toBe(9);
    for (let p = 1; p <= pages; p++) {
      seen.push(...paginateArray(premium, p, 24).pageItems.map((r) => r.id));
    }
    expect(seen).toEqual(premium.map((r) => r.id));
  });

  it("clamps a beyond-end page to the last page instead of returning empty", () => {
    const last = paginateArray(records, 999, 100);
    expect(last.page).toBe(6);
    expect(last.pageItems.length).toBe(100);
  });
});
