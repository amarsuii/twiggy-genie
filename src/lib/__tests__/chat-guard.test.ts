import { describe, it, expect } from "vitest";
import type { UIMessage } from "ai";
import { canPlaceOrderInChat, isClearYes } from "../chat-guard";

describe("Stage 4: chat-guard for /api/chat place_order", () => {
  it("recognizes clear yes phrases and rejects ambiguous/non-yes text", () => {
    expect(isClearYes("yes")).toBe(true);
    expect(isClearYes("Yes!")).toBe(true);
    expect(isClearYes("go ahead")).toBe(true);
    expect(isClearYes("order 1 masala dosa")).toBe(false);
    expect(isClearYes("make it two")).toBe(false);
    expect(isClearYes("no")).toBe(false);
  });

  it("blocks place_order if confirmationId is not from an earlier turn", () => {
    const messages: UIMessage[] = [
      {
        id: "1",
        role: "user",
        parts: [{ type: "text", text: "yes" }],
      },
    ];
    const res = canPlaceOrderInChat(messages, "conf-123");
    expect(res.allowed).toBe(false);
  });

  it("blocks place_order if latest user message is not a clear yes", () => {
    const messages: UIMessage[] = [
      {
        id: "1",
        role: "assistant",
        parts: [{ type: "text", text: "Preview ready: conf-123" }],
      },
      {
        id: "2",
        role: "user",
        parts: [{ type: "text", text: "make it two" }],
      },
    ];
    const res = canPlaceOrderInChat(messages, "conf-123");
    expect(res.allowed).toBe(false);
  });

  it("allows place_order when confirmationId is from an earlier turn and user says yes", () => {
    const messages: UIMessage[] = [
      {
        id: "1",
        role: "assistant",
        parts: [{ type: "text", text: "Preview ready: conf-123" }],
      },
      {
        id: "2",
        role: "user",
        parts: [{ type: "text", text: "yes" }],
      },
    ];
    const res = canPlaceOrderInChat(messages, "conf-123");
    expect(res.allowed).toBe(true);
  });
});
