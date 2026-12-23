"use client";

import { useEffect, useState } from "react";
import { SUPPORTED_CITIES } from "@/lib/cities";

const ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
];

interface UserProfile {
  id: string;
  email: string | null;
  name: string;
  address: string;
  city: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  budget: number;
}

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) setUser(data.user);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setStatus("");
    const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        mode === "login" ? { email, password } : { email, password, name }
      ),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus(data.error ?? "Authentication failed");
      return;
    }
    setUser(data.user);
  }

  async function handleProfileSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setStatus("");
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: user.name,
        address: user.address,
        city: user.city,
        diet: user.diet,
        allergens: user.allergens,
        budget: Number(user.budget),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus(data.error ?? "Failed to save profile");
      return;
    }
    setUser(data.user);
    setStatus("Profile saved.");
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setStatus("");
  }

  function toggleAllergen(item: string) {
    if (!user) return;
    const exists = user.allergens.includes(item);
    setUser({
      ...user,
      allergens: exists
        ? user.allergens.filter((a) => a !== item)
        : [...user.allergens, item],
    });
  }

  if (loading) {
    return <main style={{ padding: 24 }}>Loading...</main>;
  }

  if (!user) {
    return (
      <main style={{ maxWidth: 420, margin: "48px auto", padding: 24, background: "#fff", border: "1px solid #e4e4e7", borderRadius: 8 }}>
        <h1 style={{ marginTop: 0 }}>Twiggy Genie</h1>
        <p style={{ color: "#52525b" }}>
          {mode === "login" ? "Log in to your account" : "Create a new account"}
        </p>
        <form onSubmit={handleAuth} style={{ display: "grid", gap: 12 }}>
          {mode === "signup" && (
            <input
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
            />
          )}
          <input
            type="email"
            placeholder="Email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
          <input
            type="password"
            placeholder="Password (min 6 chars)"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
          <button
            type="submit"
            style={{ padding: "10px 14px", background: "#ea580c", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
          >
            {mode === "login" ? "Log in" : "Sign up"}
          </button>
        </form>
        {status && <p style={{ color: "#dc2626", marginTop: 12 }}>{status}</p>}
        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "signup" : "login");
            setStatus("");
          }}
          style={{ marginTop: 16, background: "none", border: "none", color: "#ea580c", cursor: "pointer", padding: 0 }}
        >
          {mode === "login" ? "Need an account? Sign up" : "Already have an account? Log in"}
        </button>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 640, margin: "32px auto", padding: 24, background: "#fff", border: "1px solid #e4e4e7", borderRadius: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ margin: 0 }}>Twiggy Genie — Profile</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <a
            href="/chat"
            style={{ padding: "6px 12px", background: "#ea580c", color: "#fff", textDecoration: "none", borderRadius: 4 }}
          >
            Open Genie Chat
          </a>
          <button
            onClick={handleLogout}
            style={{ padding: "6px 12px", border: "1px solid #d4d4d8", background: "#fff", borderRadius: 4, cursor: "pointer" }}
          >
            Log out
          </button>
        </div>
      </div>
      <p style={{ color: "#52525b" }}>Signed in as {user.email}</p>

      <form onSubmit={handleProfileSave} style={{ display: "grid", gap: 14 }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span>Name</span>
          <input
            value={user.name}
            onChange={(e) => setUser({ ...user, name: e.target.value })}
            style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
        </label>

        <label style={{ display: "grid", gap: 4 }}>
          <span>Delivery Address</span>
          <input
            value={user.address}
            onChange={(e) => setUser({ ...user, address: e.target.value })}
            style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
        </label>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={{ display: "grid", gap: 4 }}>
            <span>City</span>
            <select
              value={user.city}
              onChange={(e) => setUser({ ...user, city: e.target.value })}
              style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "grid", gap: 4 }}>
            <span>Diet</span>
            <select
              value={user.diet}
              onChange={(e) =>
                setUser({
                  ...user,
                  diet: e.target.value as UserProfile["diet"],
                })
              }
              style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
            >
              <option value="veg">Veg</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </label>
        </div>

        <label style={{ display: "grid", gap: 4 }}>
          <span>Default Budget (₹)</span>
          <input
            type="number"
            min={1}
            value={user.budget}
            onChange={(e) => setUser({ ...user, budget: Number(e.target.value) })}
            style={{ padding: 8, border: "1px solid #d4d4d8", borderRadius: 4 }}
          />
        </label>

        <div>
          <div style={{ marginBottom: 6 }}>Allergens</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {ALLERGENS.map((a) => (
              <label key={a} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input
                  type="checkbox"
                  checked={user.allergens.includes(a)}
                  onChange={() => toggleAllergen(a)}
                />
                <span>{a}</span>
              </label>
            ))}
          </div>
        </div>

        <button
          type="submit"
          style={{ padding: "10px 14px", background: "#ea580c", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
        >
          Save Profile
        </button>
      </form>
      {status && <p style={{ color: "#16a34a", marginTop: 12 }}>{status}</p>}
    </main>
  );
}
