import type { DietType, OrderStatus, VegType } from "@/db/schema";

/**
 * Returns current minutes since midnight in IST (UTC+05:30).
 */
export function getIstMinutesSinceMidnight(now: Date = new Date()): number {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

function parseHhMm(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Checks if a restaurant is open right now in IST, handling midnight-crossing
 * schedules such as "18:00-02:00".
 */
export function isRestaurantOpenNow(
  isOpenFlag: boolean,
  openHours: string,
  now: Date = new Date()
): boolean {
  if (!isOpenFlag) return false;
  const parts = openHours.split("-");
  if (parts.length !== 2) return true;

  const openMin = parseHhMm(parts[0].trim());
  const closeMin = parseHhMm(parts[1].trim());
  const nowMin = getIstMinutesSinceMidnight(now);

  if (openMin <= closeMin) {
    return nowMin >= openMin && nowMin < closeMin;
  }
  // Crosses midnight (e.g. 18:00-02:00)
  return nowMin >= openMin || nowMin < closeMin;
}

/**
 * Haversine distance in km between two lat/lng points.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Delivery ETA = prep_minutes + travel time based on distance.
 */
export function calculateDeliveryEtaMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  const km = haversineKm(restLat, restLng, userLat, userLng);
  const travelMinutes = Math.max(5, Math.round(km * 3));
  return prepMinutes + travelMinutes;
}

/**
 * Checks whether a dish satisfies the user's diet and allergen constraints.
 * - veg: only veg_type === "veg"
 * - eggetarian: veg_type === "veg" or "egg"
 * - jain: jain_friendly === true (and veg_type === "veg")
 * - nonveg: any veg_type
 * - egg allergy also blocks veg_type === "egg"
 */
export function checkDishSafety(
  dish: {
    vegType: VegType;
    jainFriendly: boolean;
    allergens: string[];
  },
  user: {
    diet: DietType;
    allergens: string[];
  }
): { allowed: true } | { allowed: false; reason: string } {
  const userAllergens = new Set(user.allergens.map((a) => a.toLowerCase()));

  if (user.diet === "veg" && dish.vegType !== "veg") {
    return { allowed: false, reason: `Dish is ${dish.vegType}, which violates veg diet.` };
  }
  if (user.diet === "eggetarian" && dish.vegType === "nonveg") {
    return { allowed: false, reason: "Dish is nonveg, which violates eggetarian diet." };
  }
  if (user.diet === "jain" && (!dish.jainFriendly || dish.vegType !== "veg")) {
    return { allowed: false, reason: "Dish is not Jain-friendly." };
  }

  if (userAllergens.has("egg") && dish.vegType === "egg") {
    return { allowed: false, reason: "Dish has veg_type=egg, blocked by egg allergy." };
  }

  for (const allergen of dish.allergens) {
    if (userAllergens.has(allergen.toLowerCase())) {
      return { allowed: false, reason: `Dish contains allergen: ${allergen}.` };
    }
  }

  return { allowed: true };
}

/**
 * Checks cart total against user default budget, optional request maxTotal hard cap,
 * and ₹2,000 high-value threshold.
 */
export function checkCartTotalGuardrails(
  cartTotal: number,
  userBudget: number,
  maxTotal?: number | null
): {
  withinBudget: boolean;
  overProfileBudget: boolean;
  exceedsMaxTotal: boolean;
  requiresHighValueConfirm: boolean;
} {
  const overProfileBudget = cartTotal > userBudget;
  const exceedsMaxTotal = maxTotal != null && cartTotal > maxTotal;
  return {
    withinBudget: !overProfileBudget && !exceedsMaxTotal,
    overProfileBudget,
    exceedsMaxTotal,
    requiresHighValueConfirm: cartTotal > 2000,
  };
}

/**
 * Advances order status based on elapsed time since creation.
 */
export function computeSimulatedOrderStatus(
  createdAt: Date,
  currentStatus: OrderStatus,
  now: Date = new Date()
): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus;
  }
  const elapsedSec = Math.max(0, (now.getTime() - createdAt.getTime()) / 1000);
  if (elapsedSec < 15) return "PLACED";
  if (elapsedSec < 45) return "ACCEPTED";
  if (elapsedSec < 90) return "PREPARING";
  if (elapsedSec < 150) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}
