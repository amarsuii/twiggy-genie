import { NextResponse } from "next/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { orderConfirmations } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { computeCartHash, viewCartForUser } from "@/lib/commerce";

const approveSchema = z.object({
  confirmationId: z.string().min(1),
});

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Login session required." },
      { status: 401 }
    );
  }
  const { searchParams } = new URL(req.url);
  const confirmationId = searchParams.get("confirmationId");
  if (!confirmationId) {
    return NextResponse.json({ error: "Missing confirmationId" }, { status: 400 });
  }

  const now = new Date();
  const [conf] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.id, confirmationId),
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.usedAt),
        gt(orderConfirmations.expiresAt, now)
      )
    )
    .limit(1);

  if (!conf) {
    return NextResponse.json(
      { error: "Confirmation not found, expired, or already used." },
      { status: 404 }
    );
  }

  const cart = await viewCartForUser(user);
  return NextResponse.json({
    confirmationId: conf.id,
    totalAmount: conf.totalAmount,
    requiresHighValueConfirm: conf.requiresHighValueConfirm,
    requiresBudgetConfirm: conf.requiresBudgetConfirm,
    items: cart.items,
  });
}

export async function POST(req: Request) {
  // Must use cookie login session, NOT an agent's bearer token.
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Login session required to approve order." },
      { status: 401 }
    );
  }

  const body = await req.json();
  const parsed = approveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid confirmationId" }, { status: 400 });
  }

  const now = new Date();
  const [conf] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.id, parsed.data.confirmationId),
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.usedAt),
        gt(orderConfirmations.expiresAt, now)
      )
    )
    .limit(1);

  if (!conf) {
    return NextResponse.json(
      { error: "Confirmation not found, expired, or already used." },
      { status: 404 }
    );
  }

  const cart = await viewCartForUser(user);
  if (
    cart.items.length === 0 ||
    (conf.cartHash && computeCartHash(cart.items) !== conf.cartHash) ||
    cart.totalAmount !== conf.totalAmount
  ) {
    return NextResponse.json(
      { error: "Cart changed after preview. Please preview_order again." },
      { status: 409 }
    );
  }

  await db
    .update(orderConfirmations)
    .set({ highValueConfirmed: true, budgetConfirmed: true })
    .where(eq(orderConfirmations.id, conf.id));

  return NextResponse.json({ ok: true, confirmationId: conf.id });
}
