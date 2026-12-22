import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { getUserFromToken } from "@/lib/auth";
import {
  addToCartForUser,
  cancelOrderForUser,
  getMenuForUser,
  placeOrderForUser,
  previewOrderForUser,
  searchRestaurantsForUser,
  trackOrderForUser,
  viewCartForUser,
} from "@/lib/commerce";
import type { users } from "@/db/schema";

type UserRow = typeof users.$inferSelect;

function createTwiggyMcpServer(user: UserRow) {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open restaurants in the user's city (or specified city) by cuisine, rating, and price band.",
      inputSchema: {
        city: z.string().optional(),
        cuisine: z.string().optional(),
        minRating: z.number().min(0).max(5).optional(),
        maxPriceBand: z.number().int().min(1).max(4).optional(),
        openOnly: z.boolean().optional(),
      },
    },
    async (args) => {
      const results = await searchRestaurantsForUser(user, args);
      return {
        content: [{ type: "text", text: JSON.stringify(results) }],
        structuredContent: { restaurants: results },
      };
    }
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Get a restaurant's menu filtered for the user's diet and allergens.",
      inputSchema: {
        restaurantId: z.string().min(1),
      },
    },
    async ({ restaurantId }) => {
      const menu = await getMenuForUser(user, restaurantId);
      return {
        content: [{ type: "text", text: JSON.stringify(menu) }],
        structuredContent: menu,
      };
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add a dish to the user's cart. Enforces diet, allergen, open-restaurant, and optional request max_total guardrails.",
      inputSchema: {
        dishId: z.string().min(1),
        quantity: z.number().int().min(1).default(1),
        max_total: z.number().int().positive().optional(),
      },
    },
    async ({ dishId, quantity, max_total }) => {
      const cart = await addToCartForUser(user, dishId, quantity, max_total);
      return {
        content: [{ type: "text", text: JSON.stringify(cart) }],
        structuredContent: cart,
      };
    }
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the user's current cart, total, and budget flags.",
      inputSchema: {},
    },
    async () => {
      const cart = await viewCartForUser(user);
      return {
        content: [{ type: "text", text: JSON.stringify(cart) }],
        structuredContent: cart,
      };
    }
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Preview the order and generate a short-lived confirmationId required by place_order.",
      inputSchema: {
        max_total: z.number().int().positive().optional(),
      },
    },
    async ({ max_total }) => {
      const preview = await previewOrderForUser(user, max_total);
      return {
        content: [{ type: "text", text: JSON.stringify(preview) }],
        structuredContent: preview,
      };
    }
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid confirmationId from preview_order. Requires explicit user confirmation for totals > ₹2,000 or over profile budget.",
      inputSchema: {
        confirmationId: z.string().min(1),
        confirmHighValue: z.boolean().default(false),
        confirmOverBudget: z.boolean().default(false),
      },
    },
    async ({ confirmationId, confirmHighValue, confirmOverBudget }) => {
      const order = await placeOrderForUser(
        user,
        confirmationId,
        confirmHighValue,
        confirmOverBudget
      );
      return {
        content: [{ type: "text", text: JSON.stringify(order) }],
        structuredContent: order,
      };
    }
  );

  server.registerTool(
    "track_order",
    {
      description: "Track the live status of an order.",
      inputSchema: {
        orderId: z.string().min(1),
      },
    },
    async ({ orderId }) => {
      const order = await trackOrderForUser(user, orderId);
      return {
        content: [{ type: "text", text: JSON.stringify(order) }],
        structuredContent: order,
      };
    }
  );

  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order if it is not yet OUT_FOR_DELIVERY or DELIVERED.",
      inputSchema: {
        orderId: z.string().min(1),
      },
    },
    async ({ orderId }) => {
      const order = await cancelOrderForUser(user, orderId);
      return {
        content: [{ type: "text", text: JSON.stringify(order) }],
        structuredContent: order,
      };
    }
  );

  return server;
}

async function handleMcpRequest(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Missing Bearer token" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const token = authHeader.slice(7).trim();
  const user = await getUserFromToken(token);
  if (!user) {
    return new Response(JSON.stringify({ error: "Invalid or expired token" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const server = createTwiggyMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  return transport.handleRequest(req);
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}
