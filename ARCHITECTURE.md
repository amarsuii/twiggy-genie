# Architecture — Twiggy Genie

## Overview
Twiggy Genie consists of three layers in a single Next.js App Router codebase:
1. **Twiggy Commerce & Guardrails** (`src/lib/commerce.ts`, `src/lib/guardrails.ts`, `src/db/schema.ts`): Neon Postgres + Drizzle ORM backing users, sessions, 120 restaurants, 3,000 dishes, carts, order confirmations, and simulated orders.
2. **Remote MCP Server** (`src/app/mcp/route.ts`): Streamable HTTP (`/mcp`) using `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`), authenticated per user via `Authorization: Bearer <token>`. Exposes all 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
3. **Genie Web Agent** (`src/app/api/chat/route.ts`, `src/app/chat/page.tsx`): Vercel AI SDK (`streamText`, `useChat`) with `gemini-3.5-flash-lite`, streaming tool-call traces, and a live cart sidebar.

## Guardrails in Code
- **Prompt-injection isolation**: `searchRestaurantsForUser` and `getMenuForUser` explicitly omit `restaurants.description` from their `SELECT` projection so injected text never reaches the LLM.
- **Closed restaurants & IST hours**: `isRestaurantOpenNow` converts current time to IST (`UTC+05:30`), checks `is_open`, and handles midnight-crossing schedules (`18:00-02:00`). Enforced in search, `add_to_cart`, `preview_order`, and `place_order`.
- **Diet & allergens**: `checkDishSafety` enforces `veg`, `eggetarian`, `jain` (`jain_friendly`), `nonveg`, and blocks any matching allergen—including blocking `veg_type=egg` when the user has an `egg` allergy.
- **Budget vs. hard `maxTotal` cap**: Profile `budget` is a soft default (flagged in `view_cart`/`preview_order`, requiring approval at `place_order`), whereas an explicit request cap (`max_total`, e.g., "under 300") is stored on `cart_items` and enforced as a hard block on `add_to_cart`, `preview_order`, and `place_order`.
- **Confirmation & concurrency**: `preview_order` stores a SHA-256 `cartHash` and 10-minute TTL in `order_confirmations`. `place_order` atomically claims `used_at` in SQL (`UPDATE ... WHERE used_at IS NULL`) so simultaneous calls cannot create duplicate orders, and rechecks `cartHash`, diet, allergens, budget, and open hours.
- **Human-in-the-loop approval**:
  - In `/api/chat`, `canPlaceOrderInChat` (`src/lib/chat-guard.ts`) blocks `place_order` unless `confirmationId` came from an earlier turn and the latest user message is a clear `"yes"`.
  - For non-eval users ordering > ₹2,000 or over profile budget, `place_order` requires server-side web-session approval at `/approve/<confirmationId>` (cookie session, not bearer token). Eval users (`isEval=true`) are exempted so automated MCP evals can complete end-to-end.
