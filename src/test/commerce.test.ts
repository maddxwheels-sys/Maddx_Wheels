import { describe, expect, it } from "vitest";
import {
  calculateOrderTotals,
  getOrderPriceBreakdown,
  isProfileComplete,
  profileFieldErrors,
  profileSchema,
  SHIPPING_CHARGE_INR,
} from "@/lib/commerce";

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
  it("reports per-field errors for the profile form", () => {
    const errors = profileFieldErrors({ ...validProfile, postal_code: "60001", phone: "123" });
    expect(errors.postal_code).toBeTruthy();
    expect(errors.phone).toBeTruthy();
    expect(errors.full_name).toBeUndefined();
    expect(profileFieldErrors(validProfile)).toEqual({});
  });
});

describe("flat order shipping charge", () => {
  it("adds ₹200 shipping to every non-empty order", () => {
    expect(SHIPPING_CHARGE_INR).toBe(200);
    expect(calculateOrderTotals(12999, 1)).toEqual({
      subtotal: 12999,
      shipping: 200,
      total: 13199,
    });
    expect(calculateOrderTotals(0, 1)).toEqual({
      subtotal: 0,
      shipping: 200,
      total: 200,
    });
  });

  it("charges ₹0 shipping when the cart is empty", () => {
    expect(calculateOrderTotals(0, 0)).toEqual({
      subtotal: 0,
      shipping: 0,
      total: 0,
    });
  });

  it("derives shipping accurately for new and historical orders", () => {
    expect(
      getOrderPriceBreakdown({
        total: 13199,
        items: [{ unit_price: 12999, quantity: 1 }],
      }),
    ).toEqual({
      subtotal: 12999,
      shipping: 200,
      total: 13199,
    });

    expect(
      getOrderPriceBreakdown({
        total: 12999,
        items: [{ unit_price: 12999, quantity: 1 }],
      }),
    ).toEqual({
      subtotal: 12999,
      shipping: 0,
      total: 12999,
    });
  });
});
