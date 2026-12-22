import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  hashPassword,
  sanitizeUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { getCityCoords } from "@/lib/cities";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(1).max(200).optional(),
  city: z.string().min(1).max(50).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().max(100000).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, data.email.toLowerCase()))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Email already registered" },
        { status: 409 }
      );
    }

    const city = data.city ?? "Bengaluru";
    const coords = getCityCoords(city);
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(data.password);

    const [created] = await db
      .insert(users)
      .values({
        id,
        email: data.email.toLowerCase(),
        passwordHash,
        name: data.name ?? "Twiggy User",
        address: data.address ?? "100 MG Road",
        city,
        lat: coords.lat,
        lng: coords.lng,
        diet: data.diet ?? "veg",
        allergens: data.allergens ?? [],
        budget: data.budget ?? 500,
        isEval: false,
      })
      .returning();

    const token = await createSession(created.id);
    const res = NextResponse.json({ user: sanitizeUser(created), token }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch (err) {
    console.error("Signup error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
