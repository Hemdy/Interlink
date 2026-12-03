import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getPlanBySlug } from "@interlink/billing";
import { getDb, userSubscriptions } from "@interlink/database";
import { adminManageUserSubscriptionSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adminManageUserSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid subscription payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const plan = await getPlanBySlug(d.planSlug);
  const unitAmountCents =
    d.planSlug === "free"
      ? 0
      : d.billingInterval === "year"
        ? plan?.annualPriceCents ?? 0
        : plan?.monthlyPriceCents ?? 0;

  const now = new Date();
  const periodEnd = new Date(now.getTime() + d.periodDays * 24 * 60 * 60 * 1000);

  const db = getDb();
  const [existing] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, d.userId))
    .limit(1);

  const [updated] = existing
    ? await db
        .update(userSubscriptions)
        .set({
          planSlug: d.planSlug,
          status: d.status,
          billingInterval: d.billingInterval,
          unitAmountCents,
          cancelAtPeriodEnd: d.cancelAtPeriodEnd || d.status === "cancelled",
          cancelledAt: d.status === "cancelled" ? now : null,
          currentPeriodEnd: periodEnd,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, existing.id))
        .returning()
    : await db
        .insert(userSubscriptions)
        .values({
          userId: d.userId,
          planSlug: d.planSlug,
          status: d.status,
          billingInterval: d.billingInterval,
          currency: "USD",
          unitAmountCents,
          provider: "admin_grant",
          cancelAtPeriodEnd: d.cancelAtPeriodEnd || d.status === "cancelled",
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        })
        .returning();

  if (updated) {
    await recordAdminAuditLog({
      actorId: guard.user.id,
      action: "admin_subscription_updated",
      entityType: "user_subscription",
      entityId: updated.id,
      metadata: { targetUserId: d.userId, planSlug: d.planSlug, status: d.status },
    });
  }

  return NextResponse.json({ subscription: updated });
}
