import { describe, expect, it } from "vitest";
import { resolveLoginGreeting } from "@/lib/welcome";

describe("resolveLoginGreeting", () => {
  it("greets returning users with the name saved on the account page", () => {
    const res = resolveLoginGreeting(
      {
        created_at: "2026-12-11T10:00:00Z",
        last_sign_in_at: "2026-12-18T15:00:00Z",
        user_metadata: { full_name: "Google Name" },
      },
      {
        full_name: "Arav",
        phone: "7904040739",
        address: "1/93 Abirami nagar",
        city: "Tiruppur",
        state: "Tamilnadu",
        postal_code: "641605",
      },
    );

    expect(res.kind).toBe("returning");
    expect(res.name).toBe("Arav");
    expect(res.title).toBe("Welcome back, Arav!");
    expect(res.hasDeliveryDetails).toBe(true);
  });

  it("treats returning users without a saved name gracefully", () => {
    const res = resolveLoginGreeting(
      {
        created_at: "2026-12-10T10:00:00Z",
        last_sign_in_at: "2026-12-18T15:00:00Z",
        user_metadata: {},
      },
      { full_name: null },
    );

    expect(res.kind).toBe("returning");
    expect(res.name).toBeNull();
    expect(res.title).toBe("Welcome back!");
  });

  it("welcomes brand-new users with their name when available", () => {
    const res = resolveLoginGreeting(
      {
        created_at: "2026-12-18T15:00:00Z",
        last_sign_in_at: "2026-12-18T15:00:05Z",
        user_metadata: { full_name: "Rohan" },
      },
      {
        full_name: "Rohan",
        phone: null,
        address: null,
        created_at: "2026-12-18T15:00:00Z",
        updated_at: "2026-12-18T15:00:00Z",
      },
    );

    expect(res.kind).toBe("new");
    expect(res.name).toBe("Rohan");
    expect(res.title).toBe("Welcome, Rohan!");
    expect(res.hasDeliveryDetails).toBe(false);
  });

  it("welcomes brand-new users with no name yet", () => {
    const res = resolveLoginGreeting(
      {
        created_at: "2026-12-18T15:00:00Z",
        last_sign_in_at: "2026-12-18T15:00:02Z",
        user_metadata: {},
      },
      null,
    );

    expect(res.kind).toBe("new");
    expect(res.name).toBeNull();
    expect(res.title).toBe("Welcome to Maddx Wheels!");
  });
});
