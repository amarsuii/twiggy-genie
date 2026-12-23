"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

interface ApprovalDetails {
  confirmationId: string;
  totalAmount: number;
  requiresHighValueConfirm: boolean;
  requiresBudgetConfirm: boolean;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    price: number;
  }>;
}

export default function ApproveOrderPage() {
  const params = useParams<{ id: string }>();
  const [details, setDetails] = useState<ApprovalDetails | null>(null);
  const [status, setStatus] = useState<string>("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/orders/approve?confirmationId=${encodeURIComponent(params.id)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setStatus(data.error);
        else setDetails(data);
      })
      .catch(() => setStatus("Failed to load order details."));
  }, [params.id]);

  async function handleApprove() {
    setLoading(true);
    setStatus("");
    try {
      const res = await fetch("/api/orders/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationId: params.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.error ?? "Approval failed");
      } else {
        setStatus("Order approved! You can now return to Genie and place the order.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "48px auto", padding: 24, background: "#fff", border: "1px solid #e4e4e7", borderRadius: 8 }}>
      <h1 style={{ marginTop: 0 }}>Approve Order</h1>
      <p style={{ color: "#52525b" }}>
        This order exceeds your default budget or ₹2,000. Review and confirm below using your logged-in session.
      </p>
      {details && (
        <div style={{ marginBottom: 16, padding: 12, background: "#fafafa", borderRadius: 6, border: "1px solid #e4e4e7" }}>
          <ul style={{ margin: "0 0 8px 0", paddingLeft: 18 }}>
            {details.items.map((item) => (
              <li key={item.dishId}>
                {item.dishName} × {item.quantity} — ₹{item.price * item.quantity}
              </li>
            ))}
          </ul>
          <strong>Total: ₹{details.totalAmount}</strong>
        </div>
      )}
      <button
        onClick={handleApprove}
        disabled={loading || !details}
        style={{ padding: "10px 16px", background: "#ea580c", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
      >
        {loading ? "Approving..." : "Approve Order"}
      </button>
      {status && <p style={{ marginTop: 14 }}>{status}</p>}
    </main>
  );
}
