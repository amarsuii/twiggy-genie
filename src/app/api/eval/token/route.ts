import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession } from "@/lib/auth";
import { getCityCoords } from "@/lib/cities";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().int().positive().max(100000).default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid eval profile", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { diet, allergens, city, budget } = parsed.data;
    const coords = getCityCoords(city);
    const id = crypto.randomUUID();

    await db.insert(users).values({
      id,
      email: `eval-${id}@twiggy.local`,
      passwordHash: null,
      name: "Eval User",
      address: `${city} Center`,
      city,
      lat: coords.lat,
      lng: coords.lng,
      diet,
      allergens,
      budget,
      isEval: true,
    });

    const token = await createSession(id);
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    console.error("Eval token error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
