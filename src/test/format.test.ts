import { describe, expect, it } from "vitest";
import { formatDateTimeIST, formatINR } from "@/lib/format";

describe("formatINR", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
  });
  it("renders missing/invalid prices as an em dash, never ₹0", () => {
    expect(formatINR(null)).toBe("—");
    expect(formatINR(undefined)).toBe("—");
    expect(formatINR("abc")).toBe("—");
    expect(formatINR("")).toBe("—");
  });
  it("clamps negatives to zero", () => {
    expect(formatINR(-50)).toBe("₹0");
  });
  it("pads paise to two digits when present", () => {
    expect(formatINR(900.5)).toBe("₹900.50");
    expect(formatINR(900)).toBe("₹900");
  });
});

describe("formatDateTimeIST", () => {
  it("formats in Asia/Kolkata regardless of viewer timezone", () => {
    // 2026-01-01T00:00:00Z is 05:30 IST the same day.
    expect(formatDateTimeIST("2026-01-01T00:00:00Z")).toContain("5:30");
  });
  it("returns an em dash for bad input", () => {
    expect(formatDateTimeIST("nope")).toBe("—");
    expect(formatDateTimeIST(null)).toBe("—");
  });
});
