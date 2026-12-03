import {
  activateOrRenewSubscriptionFromVerifiedPayment,
  applySubscriptionStatusTransition,
  markMarketplaceTransactionFailed,
  recordWebhookEventOnce,
  settleVerifiedMarketplaceTransaction,
  verifyPaystackWebhookSignature,
} from "@interlink/billing";
import type { MembershipTier, SubscriptionBillingInterval } from "@interlink/types";
import { apiError, ensureDatabaseConfigured, ok } from "@/lib/api/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface PaystackWebhookPayload {
  event: string;
  data?: Record<string, unknown>;
}

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");

  if (!verifyPaystackWebhookSignature(rawBody, signature)) {
    return apiError("Invalid Paystack webhook signature.", 401);
  }

  let payload: PaystackWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as PaystackWebhookPayload;
  } catch {
    return apiError("Invalid Paystack JSON payload.", 400);
  }

  const data = payload.data ?? {};
  const eventId = `${payload.event}:${String(data.id ?? data.reference ?? Date.now())}`;

  const dedupe = await recordWebhookEventOnce({
    provider: "paystack",
    eventId,
    eventType: payload.event,
    rawBody,
  });

  if (dedupe === "duplicate") {
    return ok({ received: true, deduplicated: true });
  }

  const meta = (data.metadata as Record<string, unknown> | undefined) ?? {};

  try {
    if (payload.event === "charge.success") {
      if (meta.kind === "subscription" && typeof meta.userId === "string") {
        await activateOrRenewSubscriptionFromVerifiedPayment({
          userId: meta.userId,
          planSlug: (String(meta.planSlug || "plus") as MembershipTier),
          status: "active",
          billingInterval:
            (String(meta.billingInterval || "month") as SubscriptionBillingInterval),
          currency: String(data.currency ?? "NGN").toUpperCase(),
          unitAmountCents: Number(data.amount ?? 0),
          provider: "paystack",
          providerReference: String(data.reference ?? eventId),
        });
      } else {
        await settleVerifiedMarketplaceTransaction({
          transactionId: typeof meta.transactionId === "string" ? meta.transactionId : undefined,
          providerReference: typeof data.reference === "string" ? data.reference : undefined,
          providerChargeId: data.id ? String(data.id) : null,
          provider: "paystack",
          verifiedAmountMinorUnits: Number(data.amount ?? 0),
          verifiedCurrency: String(data.currency ?? "NGN").toUpperCase(),
        });
      }
    } else if (payload.event === "invoice.payment_failed") {
      await applySubscriptionStatusTransition({
        userId: typeof meta.userId === "string" ? meta.userId : undefined,
        status: "past_due",
        providerReference: typeof data.reference === "string" ? data.reference : eventId,
        failureReason: "Paystack subscription invoice payment failed.",
      });
    } else if (payload.event === "subscription.disable") {
      const subCode = typeof data.subscription_code === "string" ? data.subscription_code : undefined;
      await applySubscriptionStatusTransition({
        providerSubscriptionId: subCode,
        status: "cancelled",
        cancelAtPeriodEnd: true,
      });
    } else if (payload.event === "charge.failed") {
      await markMarketplaceTransactionFailed({
        transactionId: typeof meta.transactionId === "string" ? meta.transactionId : undefined,
        providerReference: typeof data.reference === "string" ? data.reference : undefined,
        reason: "Paystack transaction failed.",
      });
    }
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Failed processing Paystack webhook.",
      500,
    );
  }

  return ok({ received: true });
}
