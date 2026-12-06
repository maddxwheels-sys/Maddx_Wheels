import { describe, expect, it } from "vitest";
import { isProfileComplete, profileSchema } from "@/lib/commerce";

const validProfile = {
  full_name: "Aravinth Rajan",
  phone: "9876543210",
  address: "12, Collector Street, Chennai",
  city: "Chennai",
  state: "Tamil Nadu",
  postal_code: "600001",
};

describe("customer delivery details", () => {
  it("accepts a complete Chennai delivery address", () => {
    expect(profileSchema.parse(validProfile)).toEqual(validProfile);
  });

  it("requires a 6-digit PIN code", () => {
    expect(profileSchema.safeParse({ ...validProfile, postal_code: "60001" }).success).toBe(false);
  });

  it("requires a complete street address before checkout", () => {
    expect(profileSchema.safeParse({ ...validProfile, address: "Chennai" }).success).toBe(false);
  });

  it("treats an incomplete saved profile as not ready to order", () => {
    expect(isProfileComplete(null)).toBe(false);
  });
});
