import { desc, eq } from "drizzle-orm";
import {
  PaymentProviderError,
  getConfiguredPaymentProviders,
  getPlanBySlug,
  resolveUserEntitlements,
  updateStripeSubscriptionCancelAtPeriodEnd,
  updateStripeSubscriptionItemPlan,
} from "@interlink/billing";
import {
  getDb,
  isDatabaseConfigured,
  mentorPayoutAccounts,
  mentorPayouts,
  paymentInvoices,
  userSubscriptions,
} from "@interlink/database";
import { manageSubscriptionSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/notifications/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const entitlements = await resolveUserEntitlements(user.id);
  const db = isDatabaseConfigured() ? getDb() : null;

  if (!db) {
    return ok({
      entitlements,
      subscription: null,
      invoices: [],
      payoutAccount: null,
      payouts: [],
      providers: getConfiguredPaymentProviders(),
    });
  }

  const [subRows, invoiceRows, payoutAccRows, payoutRows] = await Promise.all([
    db.select().from(userSubscriptions).where(eq(userSubscriptions.userId, user.id)).limit(1),
    db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.userId, user.id))
      .orderBy(desc(paymentInvoices.issuedAt))
      .limit(50),
    db
      .select()
      .from(mentorPayoutAccounts)
      .where(eq(mentorPayoutAccounts.userId, user.id))
      .limit(1),
    db
      .select()
      .from(mentorPayouts)
      .where(eq(mentorPayouts.mentorId, user.id))
      .orderBy(desc(mentorPayouts.createdAt))
      .limit(30),
  ]);

  return ok({
    entitlements,
    subscription: subRows[0] ?? null,
    invoices: invoiceRows,
    payoutAccount: payoutAccRows[0] ?? null,
    payouts: payoutRows,
    providers: getConfiguredPaymentProviders(),
  });
}

export async function PATCH(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, manageSubscriptionSchema);
  if (parsed.error) return parsed.error;

  const db = getDb();
  const [sub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, user.id))
    .limit(1);

  if (!sub || sub.planSlug === "free") {
    return apiError("You do not have an active paid subscription to manage.", 404);
  }

  const { action, targetPlanSlug, billingInterval } = parsed.data;
  const now = new Date();

  try {
    if (action === "cancel") {
      if (sub.provider === "stripe" && sub.providerSubscriptionId) {
        await updateStripeSubscriptionCancelAtPeriodEnd(sub.providerSubscriptionId, true);
      }

      const [updated] = await db
        .update(userSubscriptions)
        .set({
          status: "cancelled",
          cancelAtPeriodEnd: true,
          cancelledAt: sub.cancelledAt ?? now,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, sub.id))
        .returning();

      await recordAuditLog({
        actorId: user.id,
        action: "subscription_cancelled_at_period_end",
        entityType: "user_subscription",
        entityId: sub.id,
        metadata: { currentPeriodEnd: updated?.currentPeriodEnd?.toISOString() ?? null },
      });

      return ok({
        subscription: updated,
        entitlements: await resolveUserEntitlements(user.id),
      });
    }

    if (action === "resume") {
      if (sub.currentPeriodEnd && sub.currentPeriodEnd <= now) {
        return apiError(
          "Your subscription period has already expired. Start a new subscription checkout.",
          409,
        );
      }
      if (sub.provider === "stripe" && sub.providerSubscriptionId) {
        await updateStripeSubscriptionCancelAtPeriodEnd(sub.providerSubscriptionId, false);
      }
      const [updated] = await db
        .update(userSubscriptions)
        .set({
          status: "active",
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, sub.id))
        .returning();

      return ok({
        subscription: updated,
        entitlements: await resolveUserEntitlements(user.id),
      });
    }

    // Upgrade, downgrade, or interval switch
    const nextPlanSlug = targetPlanSlug ?? sub.planSlug;
    if (nextPlanSlug === "free") {
      // Downgrade to free schedules end-of-period cancellation cleanly
      if (sub.provider === "stripe" && sub.providerSubscriptionId) {
        await updateStripeSubscriptionCancelAtPeriodEnd(sub.providerSubscriptionId, true);
      }
      const [updated] = await db
        .update(userSubscriptions)
        .set({
          status: "cancelled",
          cancelAtPeriodEnd: true,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, sub.id))
        .returning();
      return ok({
        subscription: updated,
        entitlements: await resolveUserEntitlements(user.id),
      });
    }

    const nextInterval = billingInterval ?? (sub.billingInterval === "year" ? "year" : "month");
    if (nextPlanSlug !== "plus" && nextPlanSlug !== "pro") {
      return apiError("Self-serve plan changes only support Plus or Pro.", 400);
    }
    const targetPlan = await getPlanBySlug(nextPlanSlug);
    if (!targetPlan) {
      return apiError("Selected plan does not exist.", 404);
    }

    if (sub.provider === "stripe" && sub.providerSubscriptionId) {
      const targetPriceId =
        nextInterval === "year"
          ? targetPlan.stripeAnnualPriceId
          : targetPlan.stripeMonthlyPriceId;
      await updateStripeSubscriptionItemPlan({
        subscriptionId: sub.providerSubscriptionId,
        newPriceId: targetPriceId,
        planSlug: nextPlanSlug,
        billingInterval: nextInterval,
      });

      const nextAmount =
        nextInterval === "year" ? targetPlan.annualPriceCents : targetPlan.monthlyPriceCents;
      const [updated] = await db
        .update(userSubscriptions)
        .set({
          planSlug: nextPlanSlug,
          billingInterval: nextInterval,
          unitAmountCents: nextAmount,
          status: "active",
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, sub.id))
        .returning();

      return ok({
        subscription: updated,
        entitlements: await resolveUserEntitlements(user.id),
      });
    }

    return apiError(
      "To change plans or intervals, complete verified checkout through your payment provider.",
      409,
    );
  } catch (err) {
    if (err instanceof PaymentProviderError) {
      return apiError(err.message, err.statusCode);
    }
    return apiError("Unable to update subscription.", 500);
  }
}
