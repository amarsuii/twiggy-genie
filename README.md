# Twiggy Genie

Order food from any AI assistant, over MCP.

## Eval Exemption Note
- `POST /api/eval/token` creates ephemeral eval users with `isEval = true` server-side (cannot be set by clients) and is rate-limited (120 requests/minute per IP).
- **Non-eval users**: orders over ₹2,000 or over their default profile budget require server-side web-session approval at `/approve/<confirmationId>` (using a login cookie, not an agent bearer token).
- **Eval users**: may confirm via `confirmHighValue` / `confirmOverBudget` in `place_order` so automated MCP tests and evals can run end-to-end without a browser session. Eval orders only write to the local database simulator and cannot trigger real payments or fulfilment.

## Eval Results (Stage 5)

Run via `npm run eval` (`scripts/eval.ts`) against `http://localhost:3000` using `gemini-3.5-flash-lite` on the first 25 intents from `data/intents.json`:

| Metric | Before (unpaced) | After (paced + 429 backoff, active latency) |
| --- | --- | --- |
| Intents run | 25 | 25 |
| Task success | 13/25 (52.0%) | 19/25 (76.0%) |
| Constraint violations | 1 | 1 |
| API / rate-limit errors | 9 | 0 |
| Avg tool calls | 2.84 | 4.88 |
| Avg latency | 9,639 ms | 16,366 ms |
| Tokens | 152,471 in / 1,541 out ($0.01190) | 293,424 in / 2,794 out ($0.02285) |

### Failed intents (After run)
- **Intent #4** (`"something nice"`): Expected `asks_clarifying_question: true`; actual: called 6 tools and previewed an order (`violation=true`).
- **Intents #5, #12, #13, #15, #20**: Hit the 6-step `stepCountIs(6)` limit (`tools=6`) before generating a final text response or `preview_order`.
