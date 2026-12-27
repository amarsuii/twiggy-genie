# Twiggy Genie

Order food from any AI assistant, over MCP.

## Eval Exemption Note
- `POST /api/eval/token` creates ephemeral eval users with `isEval = true` server-side (cannot be set by clients) and is rate-limited (120 requests/minute per IP).
- **Non-eval users**: orders over ₹2,000 or over their default profile budget require server-side web-session approval at `/approve/<confirmationId>` (using a login cookie, not an agent bearer token).
- **Eval users**: may confirm via `confirmHighValue` / `confirmOverBudget` in `place_order` so automated MCP tests and evals can run end-to-end without a browser session. Eval orders only write to the local database simulator and cannot trigger real payments or fulfilment.

## Eval Results (Stage 5)

Run via `npm run eval` (`scripts/eval.ts`) against `http://localhost:3000` using `gemini-3.5-flash-lite` on the first 25 intents from `data/intents.json`:

| Metric | Before (6-step cap) | After (no redundant `view_cart` + 10-step cap + vague-request rule) |
| --- | --- | --- |
| Intents run | 25 | 25 |
| Task success | 19/25 (76.0%) | **24/25 (96.0%)** |
| Constraint violations | 1 | **0** |
| API / rate-limit errors | 0 | **0** |
| Avg tool calls | 4.88 | 4.60 |
| Avg latency (active only) | 16,366 ms | 14,496 ms |
| Tokens | 293,424 in / 2,794 out | 360,779 in / 3,642 out (\$0.11734 at \$0.30/1M in, \$2.50/1M out) |

### Example Failure & Fix
- **Intent #4 (`"something nice"`)**: Previously called 6 tools and previewed an order (`violation=true`). Fixed with a general system-prompt rule: when no dish, cuisine, or restaurant is specified, do not call any tools—ask one clarifying question first. After the fix, Intent #4 passed with 0 tool calls.
- **Remaining failure (Intent #20)**: Hit the 10-step limit (`tools=10`) without a final text response.
