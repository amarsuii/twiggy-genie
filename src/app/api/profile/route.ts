import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, sanitizeUser } from "@/lib/auth";
import { getCityCoords } from "@/lib/cities";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(1).max(200).optional(),
  city: z.string().min(1).max(50).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().max(100000).optional(),
});

export async function GET(req: Request) {
  const user = await getCurrentUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ user: sanitizeUser(user) });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const coords = data.city ? getCityCoords(data.city) : { lat: user.lat, lng: user.lng };

  const [updated] = await db
    .update(users)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.address !== undefined ? { address: data.address } : {}),
      ...(data.city !== undefined ? { city: data.city, lat: coords.lat, lng: coords.lng } : {}),
      ...(data.diet !== undefined ? { diet: data.diet } : {}),
      ...(data.allergens !== undefined ? { allergens: data.allergens } : {}),
      ...(data.budget !== undefined ? { budget: data.budget } : {}),
    })
    .where(eq(users.id, user.id))
    .returning();

  return NextResponse.json({ user: sanitizeUser(updated) });
}
