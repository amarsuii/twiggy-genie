"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface CartState {
  items: Array<{
    cartItemId: string;
    dishId: string;
    dishName: string;
    restaurantName: string;
    quantity: number;
    price: number;
  }>;
  totalAmount: number;
  budget: number;
  overProfileBudget: boolean;
  requiresHighValueConfirm: boolean;
}

export default function ChatPage() {
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<CartState | null>(null);

  const refreshCart = useCallback(() => {
    fetch("/api/cart")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setCart(data);
      })
      .catch(() => {});
  }, []);

  const { messages, sendMessage, status, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: () => refreshCart(),
  });

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || status !== "ready") return;
    sendMessage({ text: input });
    setInput("");
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: 16, maxWidth: 1080, margin: "24px auto", padding: "0 16px" }}>
      <section style={{ background: "#fff", border: "1px solid #e4e4e7", borderRadius: 8, padding: 16, display: "flex", flexDirection: "column", height: "82vh" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>Twiggy Genie Chat</h1>
          <Link href="/" style={{ color: "#ea580c", textDecoration: "none" }}>
            Profile
          </Link>
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, paddingRight: 4 }}>
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "85%",
                background: m.role === "user" ? "#fff7ed" : "#f4f4f5",
                border: "1px solid #e4e4e7",
                borderRadius: 8,
                padding: "10px 12px",
              }}
            >
              <div style={{ fontSize: 12, color: "#71717a", marginBottom: 4 }}>
                {m.role === "user" ? "You" : "Genie"}
              </div>
              {m.parts.map((part, idx) => {
                if (part.type === "text") {
                  return (
                    <div key={idx} style={{ whiteSpace: "pre-wrap" }}>
                      {part.text}
                    </div>
                  );
                }
                if (part.type.startsWith("tool-")) {
                  const toolName = part.type.slice(5);
                  const toolPart = part as { state?: string; output?: { approvalUrl?: string } };
                  return (
                    <div
                      key={idx}
                      style={{
                        marginTop: 6,
                        padding: "6px 8px",
                        background: "#fff",
                        border: "1px solid #d4d4d8",
                        borderRadius: 4,
                        fontSize: 12,
                      }}
                    >
                      <strong>Tool: {toolName}</strong> ({toolPart.state ?? "done"})
                      {toolPart.output?.approvalUrl && (
                        <div style={{ marginTop: 4 }}>
                          <Link
                            href={toolPart.output.approvalUrl}
                            target="_blank"
                            style={{ color: "#ea580c", fontWeight: 600 }}
                          >
                            Approve order here →
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })}
            </div>
          ))}
          {error && (
            <div style={{ padding: "10px 12px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, color: "#b91c1c", fontSize: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <span>Error: {error.message || "Request failed. Please try again."}</span>
              <button
                type="button"
                onClick={() => regenerate()}
                style={{ padding: "6px 12px", background: "#dc2626", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", whiteSpace: "nowrap" }}
              >
                Retry
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Order something spicy under ₹300..."
            style={{ flex: 1, padding: 10, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
          <button
            type="submit"
            disabled={status !== "ready"}
            style={{ padding: "10px 16px", background: "#ea580c", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
          >
            {status === "streaming" ? "..." : "Send"}
          </button>
        </form>
      </section>

      <aside style={{ background: "#fff", border: "1px solid #e4e4e7", borderRadius: 8, padding: 16, height: "fit-content" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Live Cart</h2>
          <button
            onClick={refreshCart}
            style={{ fontSize: 12, padding: "4px 8px", border: "1px solid #d4d4d8", background: "#fff", borderRadius: 4, cursor: "pointer" }}
          >
            Refresh
          </button>
        </div>
        {!cart || cart.items.length === 0 ? (
          <p style={{ color: "#71717a" }}>Your cart is empty.</p>
        ) : (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, color: "#52525b", marginBottom: 8 }}>
              {cart.items[0].restaurantName}
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
              {cart.items.map((item) => (
                <li key={item.cartItemId}>
                  {item.dishName} × {item.quantity} — ₹{item.price * item.quantity}
                </li>
              ))}
            </ul>
            <hr style={{ border: "none", borderTop: "1px solid #e4e4e7", margin: "12px 0" }} />
            <div>
              <strong>Total: ₹{cart.totalAmount}</strong> (Budget: ₹{cart.budget})
            </div>
            {cart.overProfileBudget && (
              <p style={{ color: "#d97706", fontSize: 13, marginBottom: 0 }}>
                Over default budget — web approval required.
              </p>
            )}
            {cart.requiresHighValueConfirm && (
              <p style={{ color: "#dc2626", fontSize: 13, marginBottom: 0 }}>
                Over ₹2,000 — web approval required.
              </p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
