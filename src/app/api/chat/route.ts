import { google } from "@ai-sdk/google";
import { convertToModelMessages, stepCountIs, streamText, tool, type UIMessage } from "ai";
import { z } from "zod";
import { canPlaceOrderInChat } from "@/lib/chat-guard";
import { getCurrentUser } from "@/lib/auth";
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

export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await getCurrentUser(req);
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { messages }: { messages: UIMessage[] } = await req.json();

  const modelId = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const result = streamText({
    model: google(modelId),
    system: `You are Twiggy Genie, a helpful food-ordering assistant for ${user.city}.
User profile: diet=${user.diet}, allergens=${JSON.stringify(user.allergens)}, defaultBudget=₹${user.budget}.
Rules:
1. If the user's request is ambiguous (e.g., "something nice"), ask ONE clarifying question before adding items.
2. Always respect diet, allergens, and any price limit stated by the user (pass max_total to add_to_cart and preview_order when the user specifies a limit like "under 300").
3. Always call preview_order and wait for the user to explicitly say "yes" before calling place_order.
4. If preview_order returns an approvalUrl (for orders over ₹2,000 or over profile budget), show the user the approval link and ask them to open it and approve the order before you call place_order. Never attempt to bypass or self-approve.`,
    messages: await convertToModelMessages(messages),
    stopWhen: stepCountIs(8),
    tools: {
      search_restaurants: tool({
        description: "Search open restaurants in the user's city.",
        inputSchema: z.object({
          city: z.string().optional(),
          cuisine: z.string().optional(),
          minRating: z.number().min(0).max(5).optional(),
          maxPriceBand: z.number().int().min(1).max(4).optional(),
        }),
        execute: async (args) => searchRestaurantsForUser(user, args),
      }),
      get_menu: tool({
        description: "Get a restaurant's menu filtered for the user's diet and allergens.",
        inputSchema: z.object({
          restaurantId: z.string().min(1),
        }),
        execute: async ({ restaurantId }) => getMenuForUser(user, restaurantId),
      }),
      add_to_cart: tool({
        description:
          "Add a dish to the cart. Use mode='set' when changing quantity (e.g. 'make it two'); default 'add'. Pass max_total if the user stated a spending cap.",
        inputSchema: z.object({
          dishId: z.string().min(1),
          quantity: z.number().int().min(1).default(1),
          max_total: z.number().int().positive().optional(),
          mode: z.enum(["add", "set"]).default("add"),
        }),
        execute: async ({ dishId, quantity, max_total, mode }) =>
          addToCartForUser(user, dishId, quantity, max_total, mode),
      }),
      view_cart: tool({
        description: "View the current cart.",
        inputSchema: z.object({}),
        execute: async () => viewCartForUser(user),
      }),
      preview_order: tool({
        description: "Preview the order and get a confirmationId (and approvalUrl if needed).",
        inputSchema: z.object({
          max_total: z.number().int().positive().optional(),
        }),
        execute: async ({ max_total }) => previewOrderForUser(user, max_total),
      }),
      place_order: tool({
        description: "Place the order after the user explicitly says yes (and approves via approvalUrl if required).",
        inputSchema: z.object({
          confirmationId: z.string().min(1),
        }),
        execute: async ({ confirmationId }) => {
          const check = canPlaceOrderInChat(messages, confirmationId);
          if (!check.allowed) {
            throw new Error(check.reason);
          }
          return placeOrderForUser(user, confirmationId);
        },
      }),
      track_order: tool({
        description: "Track an order's live status.",
        inputSchema: z.object({
          orderId: z.string().min(1),
        }),
        execute: async ({ orderId }) => trackOrderForUser(user, orderId),
      }),
      cancel_order: tool({
        description: "Cancel an order before it is out for delivery.",
        inputSchema: z.object({
          orderId: z.string().min(1),
        }),
        execute: async ({ orderId }) => cancelOrderForUser(user, orderId),
      }),
    },
  });

  return result.toUIMessageStreamResponse();
}
