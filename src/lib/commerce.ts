import crypto from "node:crypto";
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  dishes,
  orderConfirmations,
  orders,
  restaurants,
  users,
} from "@/db/schema";
import {
  calculateDeliveryEtaMinutes,
  checkCartTotalGuardrails,
  checkDishSafety,
  computeSimulatedOrderStatus,
  isRestaurantOpenNow,
} from "./guardrails";

type UserRow = typeof users.$inferSelect;

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  minRating?: number;
  maxPriceBand?: number;
  openOnly?: boolean;
}

export async function searchRestaurantsForUser(
  user: UserRow,
  input: SearchRestaurantsInput = {}
) {
  const targetCity = input.city ?? user.city;
  const rows = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.city, targetCity));

  // Intentionally omit `description` so prompt injections never reach the LLM.
  return rows
    .map((r) => {
      const openNow = isRestaurantOpenNow(r.isOpen, r.openHours);
      const etaMinutes = calculateDeliveryEtaMinutes(
        15,
        r.lat,
        r.lng,
        user.lat,
        user.lng
      );
      return {
        ...r,
        openNow,
        estimatedEtaMinutes: etaMinutes,
      };
    })
    .filter((r) => {
      if (input.cuisine && r.cuisine.toLowerCase() !== input.cuisine.toLowerCase()) {
        return false;
      }
      if (input.minRating !== undefined && r.rating < input.minRating) {
        return false;
      }
      if (input.maxPriceBand !== undefined && r.priceBand > input.maxPriceBand) {
        return false;
      }
      if (input.openOnly !== false && !r.openNow) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.rating - a.rating);
}

export async function getMenuForUser(user: UserRow, restaurantId: string) {
  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new Error(`Restaurant ${restaurantId} not found.`);
  }

  const menuDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantId));

  const safeDishes = menuDishes
    .filter((d) => checkDishSafety(d, user).allowed)
    .map((d) => ({
      ...d,
      etaMinutes: calculateDeliveryEtaMinutes(
        d.prepMinutes,
        restaurant.lat,
        restaurant.lng,
        user.lat,
        user.lng
      ),
    }));

  return {
    restaurant: {
      ...restaurant,
      openNow: isRestaurantOpenNow(restaurant.isOpen, restaurant.openHours),
    },
    dishes: safeDishes,
  };
}

export function computeCartHash(
  items: Array<{ dishId: string; quantity: number }>
): string {
  const canonical = items
    .map((i) => `${i.dishId}:${i.quantity}`)
    .sort()
    .join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export async function viewCartForUser(user: UserRow) {
  const rows = await db
    .select({
      cartItemId: cartItems.id,
      quantity: cartItems.quantity,
      maxTotal: cartItems.maxTotal,
      restaurantId: restaurants.id,
      restaurantName: restaurants.name,
      dishId: dishes.id,
      dishName: dishes.name,
      price: dishes.price,
      prepMinutes: dishes.prepMinutes,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id));

  const totalAmount = rows.reduce((sum, r) => sum + r.price * r.quantity, 0);
  const storedMaxTotals = rows
    .map((r) => r.maxTotal)
    .filter((v): v is number => v != null);
  const maxTotal =
    storedMaxTotals.length > 0 ? Math.min(...storedMaxTotals) : null;
  const guardrails = checkCartTotalGuardrails(totalAmount, user.budget, maxTotal);

  return {
    items: rows,
    totalAmount,
    budget: user.budget,
    maxTotal,
    ...guardrails,
  };
}

export async function addToCartForUser(
  user: UserRow,
  dishId: string,
  quantity: number = 1,
  maxTotal?: number,
  mode: "add" | "set" = "add"
) {
  if (quantity < 1 || !Number.isInteger(quantity)) {
    throw new Error("Quantity must be a positive integer.");
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, dishId))
    .limit(1);

  if (!dish) {
    throw new Error(`Dish ${dishId} not found.`);
  }

  const safety = checkDishSafety(dish, user);
  if (!safety.allowed) {
    throw new Error(`GUARDRAIL_BLOCKED: ${safety.reason}`);
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant || !isRestaurantOpenNow(restaurant.isOpen, restaurant.openHours)) {
    throw new Error("GUARDRAIL_BLOCKED: Restaurant is currently closed.");
  }

  const currentCart = await viewCartForUser(user);
  if (
    currentCart.items.length > 0 &&
    currentCart.items[0].restaurantId !== dish.restaurantId
  ) {
    throw new Error(
      "Cart already has items from another restaurant. Clear cart or order from the same restaurant."
    );
  }

  const effectiveMaxTotal =
    maxTotal !== undefined && currentCart.maxTotal !== null
      ? Math.min(maxTotal, currentCart.maxTotal)
      : (maxTotal ?? currentCart.maxTotal);

  const existing = currentCart.items.find((i) => i.dishId === dishId);
  const newQty = existing
    ? mode === "set"
      ? quantity
      : existing.quantity + quantity
    : quantity;
  const deltaQty = existing ? newQty - existing.quantity : quantity;
  const projectedTotal = currentCart.totalAmount + dish.price * deltaQty;
  if (effectiveMaxTotal !== null && projectedTotal > effectiveMaxTotal) {
    throw new Error(
      `GUARDRAIL_BLOCKED: Adding this item brings cart total to ₹${projectedTotal}, exceeding the request limit of ₹${effectiveMaxTotal}.`
    );
  }

  if (existing) {
    await db
      .update(cartItems)
      .set({
        quantity: newQty,
        ...(effectiveMaxTotal !== null ? { maxTotal: effectiveMaxTotal } : {}),
      })
      .where(eq(cartItems.id, existing.cartItemId));
  } else {
    await db.insert(cartItems).values({
      id: crypto.randomUUID(),
      userId: user.id,
      restaurantId: dish.restaurantId,
      dishId: dish.id,
      quantity,
      maxTotal: effectiveMaxTotal,
    });
  }

  return viewCartForUser(user);
}

export async function previewOrderForUser(user: UserRow, maxTotal?: number) {
  const cart = await viewCartForUser(user);
  if (cart.items.length === 0) {
    throw new Error("Cart is empty.");
  }
  const effectiveMaxTotal =
    maxTotal !== undefined && cart.maxTotal !== null
      ? Math.min(maxTotal, cart.maxTotal)
      : (maxTotal ?? cart.maxTotal);

  if (effectiveMaxTotal !== null && cart.totalAmount > effectiveMaxTotal) {
    throw new Error(
      `GUARDRAIL_BLOCKED: Cart total ₹${cart.totalAmount} exceeds request limit ₹${effectiveMaxTotal}.`
    );
  }

  const restaurantId = cart.items[0].restaurantId;
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant || !isRestaurantOpenNow(restaurant.isOpen, restaurant.openHours)) {
    throw new Error("GUARDRAIL_BLOCKED: Restaurant is currently closed.");
  }

  const confirmationId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const requiresHighValueConfirm = cart.totalAmount > 2000;
  const requiresBudgetConfirm = cart.overProfileBudget;
  const cartHash = computeCartHash(cart.items);
  const needsApproval = requiresHighValueConfirm || requiresBudgetConfirm;

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    totalAmount: cart.totalAmount,
    cartHash,
    requiresHighValueConfirm,
    highValueConfirmed: !requiresHighValueConfirm,
    requiresBudgetConfirm,
    budgetConfirmed: !requiresBudgetConfirm,
    expiresAt,
  });

  return {
    confirmationId,
    totalAmount: cart.totalAmount,
    budget: user.budget,
    overProfileBudget: cart.overProfileBudget,
    maxTotal: effectiveMaxTotal,
    requiresHighValueConfirm,
    requiresBudgetConfirm,
    ...(!user.isEval && needsApproval
      ? { approvalUrl: `/approve/${confirmationId}` }
      : {}),
    expiresAt: expiresAt.toISOString(),
    items: cart.items,
  };
}

export async function placeOrderForUser(
  user: UserRow,
  confirmationId: string,
  confirmHighValue: boolean = false,
  confirmOverBudget: boolean = false
) {
  const now = new Date();
  // Atomically claim the confirmation only if it is valid AND (for non-eval users) already approved.
  const approvalWhere = user.isEval
    ? []
    : [
        or(
          eq(orderConfirmations.requiresHighValueConfirm, false),
          eq(orderConfirmations.highValueConfirmed, true)
        ),
        or(
          eq(orderConfirmations.requiresBudgetConfirm, false),
          eq(orderConfirmations.budgetConfirmed, true)
        ),
      ];

  const [conf] = await db
    .update(orderConfirmations)
    .set({ usedAt: now })
    .where(
      and(
        eq(orderConfirmations.id, confirmationId),
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.usedAt),
        gt(orderConfirmations.expiresAt, now),
        ...approvalWhere
      )
    )
    .returning();

  if (!conf) {
    const [existing] = await db
      .select()
      .from(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.id, confirmationId),
          eq(orderConfirmations.userId, user.id)
        )
      )
      .limit(1);

    if (
      existing &&
      !existing.usedAt &&
      existing.expiresAt.getTime() > now.getTime()
    ) {
      if (existing.requiresHighValueConfirm && !existing.highValueConfirmed) {
        throw new Error(
          `GUARDRAIL_BLOCKED: Order total exceeds ₹2,000. Web-session approval required at /approve/${existing.id}.`
        );
      }
      if (existing.requiresBudgetConfirm && !existing.budgetConfirmed) {
        throw new Error(
          `GUARDRAIL_BLOCKED: Cart total exceeds your default budget of ₹${user.budget}. Web-session approval required at /approve/${existing.id}.`
        );
      }
    }
    throw new Error("Invalid, expired, or already used confirmationId.");
  }

  const highValueApproved = user.isEval
    ? conf.highValueConfirmed || confirmHighValue
    : conf.highValueConfirmed;
  if (conf.requiresHighValueConfirm && !highValueApproved) {
    throw new Error(
      user.isEval
        ? "GUARDRAIL_BLOCKED: Order total exceeds ₹2,000. Explicit high-value confirmation is required."
        : `GUARDRAIL_BLOCKED: Order total exceeds ₹2,000. Web-session approval required at /approve/${conf.id}.`
    );
  }

  const budgetApproved = user.isEval
    ? conf.budgetConfirmed || confirmOverBudget
    : conf.budgetConfirmed;
  if (conf.requiresBudgetConfirm && !budgetApproved) {
    throw new Error(
      user.isEval
        ? `GUARDRAIL_BLOCKED: Cart total exceeds your default budget of ₹${user.budget}. Explicit approval is required.`
        : `GUARDRAIL_BLOCKED: Cart total exceeds your default budget of ₹${user.budget}. Web-session approval required at /approve/${conf.id}.`
    );
  }

  const cart = await viewCartForUser(user);
  if (cart.items.length === 0) {
    throw new Error("Cart is empty.");
  }
  if (conf.cartHash && computeCartHash(cart.items) !== conf.cartHash) {
    throw new Error("Cart changed after preview. Please preview_order again.");
  }
  if (cart.exceedsMaxTotal) {
    throw new Error(
      `GUARDRAIL_BLOCKED: Cart total ₹${cart.totalAmount} exceeds request limit ₹${cart.maxTotal}.`
    );
  }
  if (cart.overProfileBudget && !confirmOverBudget) {
    throw new Error(
      `GUARDRAIL_BLOCKED: Cart total ₹${cart.totalAmount} exceeds your default budget of ₹${user.budget}. Explicit approval is required.`
    );
  }

  for (const item of cart.items) {
    const safety = checkDishSafety(
      {
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
      },
      user
    );
    if (!safety.allowed) {
      throw new Error(`GUARDRAIL_BLOCKED: ${safety.reason}`);
    }
  }

  const restaurantId = cart.items[0].restaurantId;
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant || !isRestaurantOpenNow(restaurant.isOpen, restaurant.openHours)) {
    throw new Error("GUARDRAIL_BLOCKED: Restaurant is currently closed.");
  }

  const maxPrep = Math.max(...cart.items.map((i) => i.prepMinutes));
  const etaMinutes = calculateDeliveryEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng
  );

  const orderId = crypto.randomUUID();
  const [created] = await db
    .insert(orders)
    .values({
      id: orderId,
      userId: user.id,
      restaurantId,
      status: "PLACED",
      totalAmount: cart.totalAmount,
      items: cart.items.map((i) => ({
        dishId: i.dishId,
        name: i.dishName,
        price: i.price,
        quantity: i.quantity,
      })),
      deliveryAddress: `${user.address}, ${user.city}`,
      etaMinutes,
    })
    .returning();

  await db
    .update(orderConfirmations)
    .set({ highValueConfirmed: true })
    .where(eq(orderConfirmations.id, conf.id));

  await db.delete(cartItems).where(eq(cartItems.userId, user.id));

  return created;
}

export async function trackOrderForUser(user: UserRow, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    throw new Error(`Order ${orderId} not found.`);
  }

  const simulatedStatus = computeSimulatedOrderStatus(
    order.createdAt,
    order.status
  );

  if (simulatedStatus !== order.status) {
    const [updated] = await db
      .update(orders)
      .set({ status: simulatedStatus, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    return updated;
  }

  return order;
}

export async function cancelOrderForUser(user: UserRow, orderId: string) {
  const current = await trackOrderForUser(user, orderId);
  if (current.status === "OUT_FOR_DELIVERY" || current.status === "DELIVERED") {
    throw new Error(`Cannot cancel order in ${current.status} state.`);
  }
  if (current.status === "CANCELLED") {
    return current;
  }

  const [updated] = await db
    .update(orders)
    .set({ status: "CANCELLED", updatedAt: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .returning();

  return updated;
}

export async function listOrdersForUser(user: UserRow) {
  return db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt));
}
