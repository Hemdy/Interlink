import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, subscriptionPlans } from "@interlink/database";
import { MEMBERSHIP_TIERS, type MembershipTier } from "@interlink/types";
import { adminUpdatePlanSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { slug } = await context.params;
  if (!MEMBERSHIP_TIERS.includes(slug as MembershipTier)) {
    return NextResponse.json({ error: "Unknown plan slug." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adminUpdatePlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid plan update payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const [updated] = await getDb()
    .update(subscriptionPlans)
    .set({
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.tagline !== undefined ? { tagline: d.tagline } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.monthlyPriceCents !== undefined ? { monthlyPriceCents: d.monthlyPriceCents } : {}),
      ...(d.annualPriceCents !== undefined ? { annualPriceCents: d.annualPriceCents } : {}),
      ...(d.commissionBps !== undefined ? { commissionBps: d.commissionBps } : {}),
      ...(d.isCustomPricing !== undefined ? { isCustomPricing: d.isCustomPricing } : {}),
      ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
      ...(d.features !== undefined ? { featuresJson: d.features } : {}),
      ...(d.entitlementKeys !== undefined ? { entitlementKeys: d.entitlementKeys } : {}),
      ...(d.stripeMonthlyPriceId !== undefined
        ? { stripeMonthlyPriceId: d.stripeMonthlyPriceId }
        : {}),
      ...(d.stripeAnnualPriceId !== undefined
        ? { stripeAnnualPriceId: d.stripeAnnualPriceId }
        : {}),
      ...(d.paystackMonthlyPlanCode !== undefined
        ? { paystackMonthlyPlanCode: d.paystackMonthlyPlanCode }
        : {}),
      ...(d.paystackAnnualPlanCode !== undefined
        ? { paystackAnnualPlanCode: d.paystackAnnualPlanCode }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(subscriptionPlans.slug, slug as MembershipTier))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Subscription plan not found." }, { status: 404 });
  }

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_plan_updated",
    entityType: "subscription_plan",
    entityId: updated.id,
    metadata: {
      slug,
      monthlyPriceCents: updated.monthlyPriceCents,
      commissionBps: updated.commissionBps,
    },
  });

  return NextResponse.json({ plan: updated });
}
