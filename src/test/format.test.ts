import { describe, expect, it } from "vitest";
import { formatINR } from "@/lib/format";

describe("formatINR", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
  });
  it("handles bad input", () => {
    expect(formatINR("abc")).toBe("₹0");
  });
});
