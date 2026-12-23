import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { viewCartForUser } from "@/lib/commerce";

export async function GET(req: Request) {
  const user = await getCurrentUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cart = await viewCartForUser(user);
  return NextResponse.json(cart);
}
