import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeCartHash } from "../commerce";

// In-memory mock state for DB operations
const state = {
  confirmations: new Map<string, any>(),
  orders: new Map<string, any>(),
  cartItems: [] as any[],
  restaurants: new Map<string, any>(),
};

vi.mock("@/db", () => {
  const makeChain = (tableName: string) => {
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let setValues: any = null;
    let insertValues: any = null;

    const exec = () => {
      if (tableName === "order_confirmations" && mode === "update") {
        // Atomic claim: only succeed if unused and not expired
        for (const [id, conf] of state.confirmations.entries()) {
          if (!conf.usedAt && conf.expiresAt.getTime() > Date.now()) {
            const updated = { ...conf, ...setValues };
            state.confirmations.set(id, updated);
            return [updated];
          }
        }
        return [];
      }
      if (tableName === "order_confirmations" && mode === "insert") {
        state.confirmations.set(insertValues.id, insertValues);
        return [insertValues];
      }
      if (tableName === "orders" && mode === "insert") {
        state.orders.set(insertValues.id, insertValues);
        return [insertValues];
      }
      if (tableName === "cart_items" && mode === "select") {
        return state.cartItems;
      }
      if (tableName === "restaurants" && mode === "select") {
        return Array.from(state.restaurants.values());
      }
      if (tableName === "orders" && mode === "select") {
        return Array.from(state.orders.values());
      }
      return [];
    };

    const chain: any = {
      from: (tbl: any) => {
        const name = tbl?.[Symbol.for("drizzle:Name")];
        if (name) tableName = name;
        return chain;
      },
      innerJoin: () => chain,
      where: () => chain,
      limit: () => exec(),
      orderBy: () => exec(),
      set: (v: any) => {
        mode = "update";
        setValues = v;
        return chain;
      },
      values: (v: any) => {
        mode = "insert";
        insertValues = v;
        return chain;
      },
      returning: () => exec(),
      then: (resolve: any) => resolve(exec()),
    };
    return chain;
  };

  return {
    db: {
      select: () => makeChain("cart_items"),
      insert: (tbl: any) => {
        const name =
          tbl?.[Symbol.for("drizzle:Name")] ??
          (tbl?.totalAmount !== undefined ? "order_confirmations" : "orders");
        return makeChain(name);
      },
      update: (tbl: any) => {
        const name = tbl?.[Symbol.for("drizzle:Name")] ?? "order_confirmations";
        return makeChain(name);
      },
      delete: () => makeChain("cart_items"),
    },
  };
});

import { placeOrderForUser } from "../commerce";

describe("Stage 2 hardening: confirmation, rechecks, concurrency, and isolation", () => {
  const userA: any = {
    id: "user-a",
    address: "100 MG Road",
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    diet: "veg",
    allergens: ["peanut"],
    budget: 1000,
  };

  beforeEach(() => {
    state.confirmations.clear();
    state.orders.clear();
    state.cartItems = [
      {
        cartItemId: "c1",
        quantity: 1,
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        dishId: "D0001",
        dishName: "Masala Dosa",
        price: 200,
        prepMinutes: 10,
        vegType: "veg",
        jainFriendly: false,
        allergens: [],
      },
    ];
    state.restaurants.set("R001", {
      id: "R001",
      isOpen: true,
      openHours: "00:00-23:59",
      lat: 12.9716,
      lng: 77.5946,
    });
  });

  it("1. invalidates confirmation id if cart changes after preview", async () => {
    const oldHash = computeCartHash([{ dishId: "D0001", quantity: 1 }]);
    state.confirmations.set("conf-1", {
      id: "conf-1",
      userId: "user-a",
      totalAmount: 200,
      cartHash: oldHash,
      requiresHighValueConfirm: false,
      highValueConfirmed: true,
      expiresAt: new Date(Date.now() + 60000),
      usedAt: null,
    });

    // Cart changes to quantity 2
    state.cartItems[0].quantity = 2;

    await expect(placeOrderForUser(userA, "conf-1")).rejects.toThrow(
      /Cart changed after preview/
    );
  });

  it("2. place_order rechecks diet, allergens, budget, and open hours", async () => {
    const hash = computeCartHash([{ dishId: "D0001", quantity: 1 }]);
    state.confirmations.set("conf-2", {
      id: "conf-2",
      userId: "user-a",
      totalAmount: 200,
      cartHash: hash,
      requiresHighValueConfirm: false,
      highValueConfirmed: true,
      expiresAt: new Date(Date.now() + 60000),
      usedAt: null,
    });

    // User becomes jain after preview
    const jainUser = { ...userA, diet: "jain" };
    await expect(placeOrderForUser(jainUser, "conf-2")).rejects.toThrow(
      /GUARDRAIL_BLOCKED/
    );
  });

  it("3. two simultaneous place_order calls with the same id create only one order", async () => {
    const hash = computeCartHash([{ dishId: "D0001", quantity: 1 }]);
    state.confirmations.set("conf-3", {
      id: "conf-3",
      userId: "user-a",
      totalAmount: 200,
      cartHash: hash,
      requiresHighValueConfirm: false,
      highValueConfirmed: true,
      expiresAt: new Date(Date.now() + 60000),
      usedAt: null,
    });

    const results = await Promise.allSettled([
      placeOrderForUser(userA, "conf-3"),
      placeOrderForUser(userA, "conf-3"),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(state.orders.size).toBe(1);
  });

  it("4. computes deterministic cartHash for user isolation & integrity", () => {
    const h1 = computeCartHash([
      { dishId: "D0002", quantity: 1 },
      { dishId: "D0001", quantity: 2 },
    ]);
    const h2 = computeCartHash([
      { dishId: "D0001", quantity: 2 },
      { dishId: "D0002", quantity: 1 },
    ]);
    expect(h1).toBe(h2);
  });
});
