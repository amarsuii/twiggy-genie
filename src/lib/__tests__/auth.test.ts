import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, sanitizeUser } from "../auth";
import { getCityCoords, SUPPORTED_CITIES } from "../cities";

describe("Stage 1: Auth & Profile helpers", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("secret123");
    expect(hash).not.toBe("secret123");
    expect(await verifyPassword("secret123", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("sanitizes user by stripping passwordHash", () => {
    const safe = sanitizeUser({
      id: "u1",
      email: "a@b.com",
      passwordHash: "supersecret",
      name: "Test",
      address: "100 MG Road",
      city: "Bengaluru",
      lat: 12.9716,
      lng: 77.5946,
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      isEval: false,
      createdAt: new Date(),
    });
    expect("passwordHash" in safe).toBe(false);
    expect(safe.email).toBe("a@b.com");
  });

  it("returns coordinates for all 6 supported cities", () => {
    expect(SUPPORTED_CITIES).toHaveLength(6);
    for (const city of SUPPORTED_CITIES) {
      const coords = getCityCoords(city);
      expect(typeof coords.lat).toBe("number");
      expect(typeof coords.lng).toBe("number");
    }
  });
});
