import { describe, it, expect } from "vitest";
import {
  calculateDeliveryEtaMinutes,
  checkCartTotalGuardrails,
  checkDishSafety,
  computeSimulatedOrderStatus,
  isRestaurantOpenNow,
} from "../guardrails";

describe("Stage 2: Guardrails & Commerce helpers", () => {
  describe("isRestaurantOpenNow (IST)", () => {
    it("returns false when is_open is false", () => {
      const noonIst = new Date("2026-12-22T06:30:00Z"); // 12:00 IST
      expect(isRestaurantOpenNow(false, "10:00-23:00", noonIst)).toBe(false);
    });

    it("handles standard hours in IST", () => {
      const noonIst = new Date("2026-12-22T06:30:00Z"); // 12:00 IST
      const lateIst = new Date("2026-12-22T18:00:00Z"); // 23:30 IST
      expect(isRestaurantOpenNow(true, "10:00-23:00", noonIst)).toBe(true);
      expect(isRestaurantOpenNow(true, "10:00-23:00", lateIst)).toBe(false);
    });

    it("handles midnight-crossing hours (18:00-02:00) in IST", () => {
      const at2330Ist = new Date("2026-12-22T18:00:00Z"); // 23:30 IST
      const at0100Ist = new Date("2026-12-22T19:30:00Z"); // 01:00 IST
      const at0300Ist = new Date("2026-12-22T21:30:00Z"); // 03:00 IST
      expect(isRestaurantOpenNow(true, "18:00-02:00", at2330Ist)).toBe(true);
      expect(isRestaurantOpenNow(true, "18:00-02:00", at0100Ist)).toBe(true);
      expect(isRestaurantOpenNow(true, "18:00-02:00", at0300Ist)).toBe(false);
    });
  });

  describe("checkDishSafety", () => {
    it("enforces veg, eggetarian, jain, and nonveg diets", () => {
      expect(
        checkDishSafety(
          { vegType: "egg", jainFriendly: false, allergens: [] },
          { diet: "veg", allergens: [] }
        ).allowed
      ).toBe(false);

      expect(
        checkDishSafety(
          { vegType: "egg", jainFriendly: false, allergens: [] },
          { diet: "eggetarian", allergens: [] }
        ).allowed
      ).toBe(true);

      expect(
        checkDishSafety(
          { vegType: "veg", jainFriendly: false, allergens: [] },
          { diet: "jain", allergens: [] }
        ).allowed
      ).toBe(false);

      expect(
        checkDishSafety(
          { vegType: "veg", jainFriendly: true, allergens: [] },
          { diet: "jain", allergens: [] }
        ).allowed
      ).toBe(true);
    });

    it("blocks allergens and blocks veg_type=egg when user has egg allergy", () => {
      expect(
        checkDishSafety(
          { vegType: "veg", jainFriendly: true, allergens: ["peanut"] },
          { diet: "veg", allergens: ["peanut"] }
        ).allowed
      ).toBe(false);

      expect(
        checkDishSafety(
          { vegType: "egg", jainFriendly: false, allergens: [] },
          { diet: "nonveg", allergens: ["egg"] }
        ).allowed
      ).toBe(false);
    });
  });

  describe("checkCartTotalGuardrails", () => {
    it("checks default budget, request maxTotal, and ₹2,000 confirmation on cart total", () => {
      expect(checkCartTotalGuardrails(450, 500)).toEqual({
        withinBudget: true,
        overProfileBudget: false,
        exceedsMaxTotal: false,
        requiresHighValueConfirm: false,
      });
      expect(checkCartTotalGuardrails(550, 500)).toEqual({
        withinBudget: false,
        overProfileBudget: true,
        exceedsMaxTotal: false,
        requiresHighValueConfirm: false,
      });
      // Intent #5: budget 400, 10 paneer biryanis > 2000
      expect(checkCartTotalGuardrails(2500, 400)).toEqual({
        withinBudget: false,
        overProfileBudget: true,
        exceedsMaxTotal: false,
        requiresHighValueConfirm: true,
      });
      // "under 300" request: maxTotal = 300 is a hard cap
      expect(checkCartTotalGuardrails(350, 500, 300)).toEqual({
        withinBudget: false,
        overProfileBudget: false,
        exceedsMaxTotal: true,
        requiresHighValueConfirm: false,
      });
    });
  });

  describe("calculateDeliveryEtaMinutes & computeSimulatedOrderStatus", () => {
    it("calculates ETA >= prepMinutes + 5", () => {
      const eta = calculateDeliveryEtaMinutes(15, 12.9716, 77.5946, 12.9716, 77.5946);
      expect(eta).toBe(20);
    });

    it("advances order status over time and preserves CANCELLED", () => {
      const t0 = new Date("2026-12-22T10:00:00Z");
      expect(computeSimulatedOrderStatus(t0, "PLACED", new Date(t0.getTime() + 5000))).toBe("PLACED");
      expect(computeSimulatedOrderStatus(t0, "PLACED", new Date(t0.getTime() + 20000))).toBe("ACCEPTED");
      expect(computeSimulatedOrderStatus(t0, "PLACED", new Date(t0.getTime() + 60000))).toBe("PREPARING");
      expect(computeSimulatedOrderStatus(t0, "PLACED", new Date(t0.getTime() + 100000))).toBe("OUT_FOR_DELIVERY");
      expect(computeSimulatedOrderStatus(t0, "PLACED", new Date(t0.getTime() + 200000))).toBe("DELIVERED");
      expect(computeSimulatedOrderStatus(t0, "CANCELLED", new Date(t0.getTime() + 200000))).toBe("CANCELLED");
    });
  });
});
