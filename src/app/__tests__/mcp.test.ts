import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUsers = new Map<string, any>();
const mockSessions = new Map<string, any>();

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    createSession: vi.fn(async (userId: string) => {
      const token = `tok-${userId}`;
      mockSessions.set(token, userId);
      return token;
    }),
    getUserFromToken: vi.fn(async (token: string) => {
      const userId = mockSessions.get(token);
      if (!userId) return null;
      return mockUsers.get(userId) ?? null;
    }),
  };
});

vi.mock("@/db", () => ({
  db: {
    insert: () => ({
      values: (vals: any) => {
        if (vals?.id && vals?.city) {
          mockUsers.set(vals.id, vals);
        }
        return Promise.resolve([vals]);
      },
    }),
  },
}));

vi.mock("@/lib/commerce", () => ({
  searchRestaurantsForUser: vi.fn(async () => []),
  getMenuForUser: vi.fn(async () => ({ restaurant: {}, dishes: [] })),
  addToCartForUser: vi.fn(async () => ({ items: [], totalAmount: 0 })),
  viewCartForUser: vi.fn(async (user: any) => ({
    items: [],
    totalAmount: 0,
    userId: user.id,
  })),
  previewOrderForUser: vi.fn(async () => ({
    confirmationId: "conf-valid",
    totalAmount: 200,
  })),
  placeOrderForUser: vi.fn(async (_user: any, confId: string) => {
    if (confId !== "conf-valid") {
      throw new Error("Invalid, expired, or already used confirmationId.");
    }
    return { id: "ord-1", status: "PLACED" };
  }),
  trackOrderForUser: vi.fn(async (user: any, orderId: string) => {
    if (orderId === "ord-user-a" && user.id !== "user-a") {
      throw new Error(`Order ${orderId} not found.`);
    }
    return { id: orderId, status: "PLACED" };
  }),
  cancelOrderForUser: vi.fn(async (user: any, orderId: string) => {
    if (orderId === "ord-user-a" && user.id !== "user-a") {
      throw new Error(`Order ${orderId} not found.`);
    }
    return { id: orderId, status: "CANCELLED" };
  }),
}));

import { POST as evalTokenPost } from "../api/eval/token/route";
import { POST as mcpPost } from "../mcp/route";

function mcpRequest(token: string | null, body: any) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request("http://localhost:3000/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Stage 3: /api/eval/token and /mcp", () => {
  beforeEach(() => {
    mockUsers.clear();
    mockSessions.clear();
  });

  it("rejects /mcp without or with invalid Bearer token (401)", async () => {
    const res1 = await mcpPost(
      mcpRequest(null, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    );
    expect(res1.status).toBe(401);

    const res2 = await mcpPost(
      mcpRequest("bad-token", { jsonrpc: "2.0", id: 1, method: "tools/list" })
    );
    expect(res2.status).toBe(401);
  });

  it("creates eval user with city coords via POST /api/eval/token and lists all 8 MCP tools", async () => {
    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: "Mumbai",
          budget: 500,
        }),
      })
    );
    expect(tokenRes.status).toBe(201);
    const { token } = await tokenRes.json();
    expect(typeof token).toBe("string");

    const listRes = await mcpPost(
      mcpRequest(token, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const names = listJson.result.tools.map((t: any) => t.name);
    expect(names).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]);
  });

  it("rejects fake confirmationId and blocks cross-user order access", async () => {
    mockUsers.set("user-a", { id: "user-a", city: "Bengaluru" });
    mockSessions.set("tok-a", "user-a");
    mockUsers.set("user-b", { id: "user-b", city: "Bengaluru" });
    mockSessions.set("tok-b", "user-b");

    const fakeConfRes = await mcpPost(
      mcpRequest("tok-a", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "place_order",
          arguments: { confirmationId: "fake-id" },
        },
      })
    );
    const fakeConfJson = await fakeConfRes.json();
    expect(fakeConfJson.result.isError).toBe(true);

    const crossTrackRes = await mcpPost(
      mcpRequest("tok-b", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "track_order",
          arguments: { orderId: "ord-user-a" },
        },
      })
    );
    const crossTrackJson = await crossTrackRes.json();
    expect(crossTrackJson.result.isError).toBe(true);
  });
});
