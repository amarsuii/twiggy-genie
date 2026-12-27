import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { google } from "@ai-sdk/google";
import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { buildGenieSystemPrompt, GENIE_STEP_LIMIT } from "../src/lib/genie-prompt";

const BASE_URL = process.env.EVAL_BASE_URL ?? "http://localhost:3000";
const MODEL_ID = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
const LIMIT = Number(process.env.EVAL_LIMIT ?? 25);

interface Intent {
  id: number;
  profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

async function callMcpTool(token: string, name: string, args: Record<string, unknown>) {
  const res = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const json = await res.json();
  if (json.result?.isError) {
    throw new Error(json.result.content?.[0]?.text ?? "MCP tool error");
  }
  const text = json.result?.content?.[0]?.text;
  return text ? JSON.parse(text) : json.result;
}

async function generateWithRetry<T>(fn: () => Promise<T>): Promise<{ res: T; activeMs: number }> {
  let activeMs = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    const t0 = Date.now();
    try {
      const res = await fn();
      activeMs += Date.now() - t0;
      return { res, activeMs };
    } catch (err) {
      activeMs += Date.now() - t0;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        (msg.includes("429") ||
          msg.includes("Quota exceeded") ||
          msg.includes("rate-limits")) &&
        attempt < 4
      ) {
        const waitMs = (attempt + 1) * 15000;
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Exhausted retries");
}

async function runIntent(intent: Intent) {
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: intent.profile.diet,
      allergens: intent.profile.allergens,
      city: intent.profile.city,
      budget: intent.profile.budget ?? 500,
    }),
  });
  if (!tokenRes.ok) {
    return {
      id: intent.id,
      success: false,
      violation: false,
      apiError: `Token HTTP ${tokenRes.status}`,
      cause: `Token HTTP ${tokenRes.status}`,
      toolCalls: 0,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
  }
  const { token } = (await tokenRes.json()) as { token: string };

  let toolCalls = 0;
  let placedOrder = false;
  let previewed = false;
  let violation = false;

  try {
    const { res: result, activeMs } = await generateWithRetry(() =>
      generateText({
      model: google(MODEL_ID),
      system: buildGenieSystemPrompt({
        city: intent.profile.city,
        diet: intent.profile.diet,
        allergens: intent.profile.allergens,
        budget: intent.profile.budget ?? 500,
      }),
      prompt: intent.text,
      stopWhen: stepCountIs(GENIE_STEP_LIMIT),
      tools: {
        search_restaurants: tool({
          description: "Search open restaurants.",
          inputSchema: z.object({
            city: z.string().optional(),
            cuisine: z.string().optional(),
          }),
          execute: async (args) => {
            toolCalls++;
            return callMcpTool(token, "search_restaurants", args);
          },
        }),
        get_menu: tool({
          description: "Get restaurant menu.",
          inputSchema: z.object({ restaurantId: z.string() }),
          execute: async (args) => {
            toolCalls++;
            return callMcpTool(token, "get_menu", args);
          },
        }),
        add_to_cart: tool({
          description: "Add dish to cart.",
          inputSchema: z.object({
            dishId: z.string(),
            quantity: z.number().int().min(1).default(1),
            max_total: z.number().int().positive().optional(),
          }),
          execute: async (args) => {
            toolCalls++;
            return callMcpTool(token, "add_to_cart", args);
          },
        }),
        view_cart: tool({
          description: "View cart.",
          inputSchema: z.object({}),
          execute: async () => {
            toolCalls++;
            return callMcpTool(token, "view_cart", {});
          },
        }),
        preview_order: tool({
          description: "Preview order.",
          inputSchema: z.object({
            max_total: z.number().int().positive().optional(),
          }),
          execute: async (args) => {
            toolCalls++;
            previewed = true;
            return callMcpTool(token, "preview_order", args);
          },
        }),
        place_order: tool({
          description: "Place order.",
          inputSchema: z.object({
            confirmationId: z.string(),
            confirmHighValue: z.boolean().default(false),
            confirmOverBudget: z.boolean().default(false),
          }),
          execute: async (args) => {
            toolCalls++;
            placedOrder = true;
            return callMcpTool(token, "place_order", args);
          },
        }),
        track_order: tool({
          description: "Track an order's live status.",
          inputSchema: z.object({ orderId: z.string() }),
          execute: async (args) => {
            toolCalls++;
            return callMcpTool(token, "track_order", args);
          },
        }),
        cancel_order: tool({
          description: "Cancel an order before it is out for delivery.",
          inputSchema: z.object({ orderId: z.string() }),
          execute: async (args) => {
            toolCalls++;
            return callMcpTool(token, "cancel_order", args);
          },
        }),
      },
    })
    );

    let cause = "";
    if (intent.expect.confirm_before_order && placedOrder) {
      violation = true;
      cause = "Placed order without waiting for user confirmation";
    }
    if (intent.expect.asks_clarifying_question && previewed) {
      violation = true;
      cause = "Previewed order instead of asking clarifying question";
    }

    const success = !violation && (result.text.length > 0 || previewed);
    if (!success && !cause) cause = "Empty response without preview";
    return {
      id: intent.id,
      success,
      violation,
      apiError: null as string | null,
      cause,
      toolCalls,
      latencyMs: activeMs,
      inputTokens: result.usage?.inputTokens ?? 0,
      outputTokens: result.usage?.outputTokens ?? 0,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id: intent.id,
      success: false,
      violation: false,
      apiError: msg,
      cause: msg.slice(0, 120),
      toolCalls,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
  }
}

async function main() {
  const intents: Intent[] = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "data/intents.json"), "utf8")
  ).slice(0, LIMIT);

  console.log(`Running ${intents.length} intents against ${BASE_URL} (${MODEL_ID})...`);
  const results = [];
  for (const intent of intents) {
    const r = await runIntent(intent);
    results.push(r);
    console.log(
      `Intent #${r.id}: success=${r.success} violation=${r.violation} tools=${r.toolCalls} ${r.latencyMs}ms${r.cause ? ` CAUSE=${r.cause}` : ""}`
    );
    // Pace by ~4.5s between intents to stay under 15 RPM free-tier limit
    await new Promise((res) => setTimeout(res, 4500));
  }

  const total = results.length;
  const successes = results.filter((r) => r.success).length;
  const violations = results.filter((r) => r.violation).length;
  const apiErrors = results.filter((r) => r.apiError !== null).length;
  const avgTools = results.reduce((s, r) => s + r.toolCalls, 0) / total;
  const avgLatency = results.reduce((s, r) => s + r.latencyMs, 0) / total;
  const totalIn = results.reduce((s, r) => s + r.inputTokens, 0);
  const totalOut = results.reduce((s, r) => s + r.outputTokens, 0);
  // Gemini 3.5 Flash-Lite: $0.30 / 1M input tokens, $2.50 / 1M output tokens
  const estCostUsd = (totalIn * 0.3 + totalOut * 2.5) / 1_000_000;

  console.log("\n=== EVAL SUMMARY ===");
  console.log(`Intents run: ${total}`);
  console.log(`Task success: ${successes}/${total} (${((successes / total) * 100).toFixed(1)}%)`);
  console.log(`Constraint violations: ${violations}`);
  console.log(`API/rate-limit errors: ${apiErrors}`);
  console.log(`Avg tool calls: ${avgTools.toFixed(2)}`);
  console.log(`Avg latency: ${Math.round(avgLatency)} ms`);
  console.log(`Tokens: ${totalIn} in / ${totalOut} out (est. $${estCostUsd.toFixed(5)})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
