# Twiggy Genie

Order food from any AI assistant, over MCP.

Live URL: https://twiggy-genie-eight-beta.vercel.app

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` with:
   - `DATABASE_URL`: Neon Postgres connection string
   - `GEMINI_API_KEY`: Google AI Studio API key
   - `GEMINI_MODEL` (optional): defaults to `gemini-3.5-flash-lite`
3. Run database migrations and seed the 120 restaurants and 3,000 dishes:
   ```bash
   npx tsx src/db/migrate.ts
   npm run db:seed
   ```
4. Start the app:
   ```bash
   npm run dev
   ```
5. Run unit tests:
   ```bash
   npm test
   ```

## Getting a Test Token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns `{"token": "..."}` usable as `Authorization: Bearer <token>` against `POST /mcp`.

## Eval Exemption Note
- `POST /api/eval/token` creates ephemeral eval users with `isEval = true` server-side (cannot be set by clients) and is rate-limited (120 requests/minute per IP).
- **Non-eval users**: orders over ₹2,000 or over their default profile budget require server-side web-session approval at `/approve/<confirmationId>` (using a login cookie, not an agent bearer token).
- **Eval users**: may confirm via `confirmHighValue` / `confirmOverBudget` in `place_order` so automated MCP tests and evals can run end-to-end without a browser session. Eval orders only write to the local database simulator and cannot trigger real payments or fulfilment.

## Eval Results (Stage 5)

Run via `npm run eval` (`scripts/eval.ts`) against `http://localhost:3000` using `gemini-3.5-flash-lite` on the first 25 intents from `data/intents.json`:

| Metric | Before (6-step cap) | Shared prompt + 8 tools + 10-step cap |
| --- | --- | --- |
| Intents run | 25 | 25 |
| Task success | 19/25 (76.0%) | **18/25 (72.0%)** |
| Constraint violations | 1 | **0** |
| API / rate-limit errors | 0 | 6 (free-tier quota on #20–#25) |
| Avg tool calls | 4.88 | 2.60 |
| Avg latency (active only) | 16,366 ms | 8,183 ms |
| Tokens | 293,424 in / 2,794 out | 202,833 in / 2,425 out (\$0.06691 at \$0.30/1M in, \$2.50/1M out) |

### Example Failure & Fix
- **Intent #4 (`"something nice"`)**: Previously called 6 tools and previewed an order (`violation=true`). Fixed with a general system-prompt rule: when no dish, cuisine, or restaurant is specified, do not call any tools—ask one clarifying question first. After the fix, Intent #4 passed with 0 tool calls.
- **Remaining failure (Intent #20)**: Hit the 10-step limit (`tools=10`) without a final text response.

## Known Limitations
- Free-tier Gemini (`gemini-3.5-flash-lite`) has a 15 RPM limit; `scripts/eval.ts` paces requests by 4.5s and retries 429s with backoff.
- In-memory rate limiting on `/api/eval/token` is per-instance.
- `scripts/eval.ts` and `/api/chat` share `buildGenieSystemPrompt`, all 8 tools, and `GENIE_STEP_LIMIT = 10`; the remaining difference is that `/api/chat` enforces `canPlaceOrderInChat` (earlier-turn `confirmationId` + clear `"yes"`) and omits `confirmHighValue`/`confirmOverBudget` booleans, whereas `scripts/eval.ts` runs single-turn over `/mcp`.
