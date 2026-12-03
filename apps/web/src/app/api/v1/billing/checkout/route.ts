import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  PaymentProviderError,
  createStripeOneTimeCheckout,
  createStripeSubscriptionCheckout,
  getPlanBySlug,
  initializePaystackCheckout,
  resolveMentorCommissionBps,
} from "@interlink/billing";
import {
  getDb,
  mentorshipGroups,
  mentorshipTransactions,
} from "@interlink/database";
import { calculateCommissionSplit } from "@interlink/types";
import { convertCentsBetweenCurrencies } from "@interlink/utils";
import {
  createMarketplaceCheckoutSchema,
  createSubscriptionCheckoutSchema,
} from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

function resolveAppOrigin(request: Request): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const rawBody = (await request.clone().json().catch(() => null)) as
    | { checkoutType?: string; planSlug?: string; kind?: string }
    | null;

  const origin = resolveAppOrigin(request);

  try {
    // 1) Subscription Checkout (Plus / Pro, Monthly / Annual)
    if (rawBody?.planSlug) {
      const parsed = await parseBody(request, createSubscriptionCheckoutSchema);
      if (parsed.error) return parsed.error;

      const { planSlug, billingInterval, provider, displayCurrency } = parsed.data;
      const plan = await getPlanBySlug(planSlug);
      if (!plan || !plan.isActive || plan.isCustomPricing) {
        return apiError("Selected subscription plan is unavailable for self-serve checkout.", 400);
      }

      const unitAmountCents =
        billingInterval === "year" ? plan.annualPriceCents : plan.monthlyPriceCents;
      if (unitAmountCents <= 0) {
        return apiError("Selected subscription price is invalid.", 400);
      }

      if (provider === "stripe") {
        const stripePriceId =
          billingInterval === "year" ? plan.stripeAnnualPriceId : plan.stripeMonthlyPriceId;
        const session = await createStripeSubscriptionCheckout({
          userId: user.id,
          userEmail: user.email,
          planSlug,
          planName: `${plan.name} (${billingInterval === "year" ? "Annual" : "Monthly"})`,
          billingInterval,
          unitAmountCents,
          currency: plan.currency,
          stripePriceId,
          successUrl: `${origin}/membership?checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${origin}/membership?checkout=cancelled`,
        });

        if (!session.url) {
          return apiError("Stripe did not return a hosted checkout URL.", 502);
        }

        return ok({
          provider: "stripe",
          checkoutUrl: session.url,
          sessionId: session.id,
          reference: session.id,
        });
      }

      // Paystack subscription initialization (uses local Paystack currency e.g. NGN or USD if enabled)
      const targetCurrency = displayCurrency === "NGN" || displayCurrency === "GHS" || displayCurrency === "KES" || displayCurrency === "ZAR"
        ? displayCurrency
        : "NGN";
      const convertedMinor = convertCentsBetweenCurrencies(
        unitAmountCents,
        plan.currency,
        targetCurrency,
      );
      const reference = `ILK-SUB-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
      const paystackPlanCode =
        billingInterval === "year" ? plan.paystackAnnualPlanCode : plan.paystackMonthlyPlanCode;

      const init = await initializePaystackCheckout({
        email: user.email,
        amountMinorUnits: convertedMinor,
        currency: targetCurrency,
        reference,
        callbackUrl: `${origin}/membership?checkout=success&provider=paystack&reference=${reference}`,
        planCode: paystackPlanCode,
        metadata: {
          kind: "subscription",
          userId: user.id,
          planSlug,
          billingInterval,
          usdEquivalentCents: unitAmountCents,
        },
      });

      return ok({
        provider: "paystack",
        checkoutUrl: init.authorization_url,
        reference: init.reference,
      });
    }

    // 2) Marketplace Booking / Package / Paid Group / Cohort Checkout
    const parsed = await parseBody(request, createMarketplaceCheckoutSchema);
    if (parsed.error) return parsed.error;

    const db = getDb();
    let txRecord: typeof mentorshipTransactions.$inferSelect | null = null;
    let checkoutTitle = "Interlink Mentorship Booking";
    let checkoutDescription = "Verified mentorship payment";
    let returnPath = "/requests?tab=ledger";

    if (parsed.data.groupId) {
      const [group] = await db
        .select()
        .from(mentorshipGroups)
        .where(eq(mentorshipGroups.id, parsed.data.groupId))
        .limit(1);

      if (!group) return apiError("Mentorship group or cohort not found.", 404);
      if (!group.isPaid || group.priceCents <= 0) {
        return apiError("This group does not require payment.", 400);
      }

      const commissionBps = await resolveMentorCommissionBps(group.mentorId);
      const split = calculateCommissionSplit(group.priceCents, commissionBps);
      const reference = `ILK-GRP-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
      const ngnEquiv = convertCentsBetweenCurrencies(split.grossCents, group.currency, "NGN");
      const ngnSplit = calculateCommissionSplit(Math.round(ngnEquiv / 100), commissionBps);

      const [inserted] = await db
        .insert(mentorshipTransactions)
        .values({
          groupId: group.id,
          mentorId: group.mentorId,
          menteeId: user.id,
          transactionKind: group.groupKind === "cohort" ? "paid_cohort" : "group_mentorship",
          billingCadence: "per_session",
          commissionBps,
          grossAmountCents: split.grossCents,
          platformFeeCents: split.platformFeeCents,
          mentorPayoutCents: split.mentorPayoutCents,
          grossAmountNgn: ngnSplit.grossCents,
          platformFeeNgn: ngnSplit.platformFeeCents,
          mentorPayoutNgn: ngnSplit.mentorPayoutCents,
          currency: group.currency || "USD",
          provider: parsed.data.provider,
          providerReference: reference,
          status: "pending_checkout",
        })
        .returning();

      txRecord = inserted ?? null;
      checkoutTitle = `${group.name} (${group.groupKind === "cohort" ? "Paid Cohort" : "Group Mentorship"})`;
      checkoutDescription = group.description.slice(0, 180);
      returnPath = `/groups/${group.id}`;
    } else if (parsed.data.transactionId) {
      const [existingTx] = await db
        .select()
        .from(mentorshipTransactions)
        .where(eq(mentorshipTransactions.id, parsed.data.transactionId))
        .limit(1);

      if (!existingTx) return apiError("Transaction not found.", 404);
      if (existingTx.menteeId !== user.id) {
        return apiError("Only the booking mentee can initiate payment checkout.", 403);
      }
      if (!["pending_checkout", "failed"].includes(existingTx.status)) {
        return apiError(`Transaction is already '${existingTx.status}'.`, 409);
      }
      txRecord = existingTx;
      checkoutTitle = `Interlink ${existingTx.billingCadence.replace("_", " ")} Mentorship`;
      checkoutDescription = `Booking payment (Ref: ${existingTx.providerReference ?? existingTx.id})`;
    } else {
      return apiError("Provide either transactionId or groupId for marketplace checkout.", 400);
    }

    if (!txRecord) {
      return apiError("Unable to initialize transaction record.", 500);
    }

    const txCurrency = (txRecord.currency || "USD").toUpperCase();
    const amountCents =
      txRecord.grossAmountCents > 0
        ? txRecord.grossAmountCents
        : txRecord.grossAmountNgn * 100;
    const reference =
      txRecord.providerReference ??
      `ILK-PAY-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

    if (parsed.data.provider === "stripe") {
      const session = await createStripeOneTimeCheckout({
        userId: user.id,
        userEmail: user.email,
        reference,
        title: checkoutTitle,
        description: checkoutDescription,
        amountCents,
        currency: txCurrency,
        metadata: {
          kind: "marketplace",
          transactionId: txRecord.id,
          reference,
          userId: user.id,
        },
        successUrl: `${origin}${returnPath}${returnPath.includes("?") ? "&" : "?"}checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}${returnPath}${returnPath.includes("?") ? "&" : "?"}checkout=cancelled`,
      });

      await db
        .update(mentorshipTransactions)
        .set({
          provider: "stripe",
          providerSessionId: session.id,
          providerReference: reference,
          updatedAt: new Date(),
        })
        .where(eq(mentorshipTransactions.id, txRecord.id));

      return ok({
        provider: "stripe",
        checkoutUrl: session.url,
        sessionId: session.id,
        transactionId: txRecord.id,
        reference,
      });
    }

    const paystackCurrency =
      parsed.data.displayCurrency === "NGN" ||
      parsed.data.displayCurrency === "GHS" ||
      parsed.data.displayCurrency === "KES" ||
      parsed.data.displayCurrency === "ZAR"
        ? parsed.data.displayCurrency
        : txCurrency === "NGN"
          ? "NGN"
          : "NGN";
    const convertedMinor = convertCentsBetweenCurrencies(amountCents, txCurrency, paystackCurrency);

    const init = await initializePaystackCheckout({
      email: user.email,
      amountMinorUnits: convertedMinor,
      currency: paystackCurrency,
      reference,
      callbackUrl: `${origin}${returnPath}${returnPath.includes("?") ? "&" : "?"}checkout=success&provider=paystack&reference=${reference}`,
      metadata: {
        kind: "marketplace",
        transactionId: txRecord.id,
        reference,
        userId: user.id,
      },
    });

    await db
      .update(mentorshipTransactions)
      .set({
        provider: "paystack",
        providerReference: init.reference,
        updatedAt: new Date(),
      })
      .where(eq(mentorshipTransactions.id, txRecord.id));

    return ok({
      provider: "paystack",
      checkoutUrl: init.authorization_url,
      transactionId: txRecord.id,
      reference: init.reference,
    });
  } catch (err) {
    if (err instanceof PaymentProviderError) {
      return apiError(err.message, err.statusCode);
    }
    return apiError("Unable to initialize verified checkout.", 500);
  }
}
