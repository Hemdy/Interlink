import {
  activateOrRenewSubscriptionFromVerifiedPayment,
  applySubscriptionStatusTransition,
  markMarketplaceTransactionFailed,
  recordWebhookEventOnce,
  settleVerifiedMarketplaceTransaction,
  verifyStripeWebhookSignature,
} from "@interlink/billing";
import type {
  MembershipTier,
  SubscriptionBillingInterval,
  SubscriptionStatus,
} from "@interlink/types";
import { apiError, ensureDatabaseConfigured, ok } from "@/lib/api/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface StripeEventPayload {
  id: string;
  type: string;
  data?: {
    object?: Record<string, unknown>;
  };
}

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!verifyStripeWebhookSignature(rawBody, signature)) {
    return apiError("Invalid Stripe webhook signature.", 401);
  }

  let event: StripeEventPayload;
  try {
    event = JSON.parse(rawBody) as StripeEventPayload;
  } catch {
    return apiError("Invalid Stripe JSON payload.", 400);
  }

  if (!event.id || !event.type) {
    return apiError("Malformed Stripe event payload.", 400);
  }

  const dedupe = await recordWebhookEventOnce({
    provider: "stripe",
    eventId: event.id,
    eventType: event.type,
    rawBody,
  });

  if (dedupe === "duplicate") {
    return ok({ received: true, deduplicated: true });
  }

  const obj = event.data?.object ?? {};
  const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};

  try {
    if (event.type === "checkout.session.completed") {
      const paymentStatus = String(obj.payment_status ?? "");
      if (paymentStatus !== "paid" && paymentStatus !== "no_payment_required") {
        return ok({ received: true, ignored: "unpaid_checkout" });
      }

      const mode = String(obj.mode ?? "");
      if (mode === "subscription" || metadata.kind === "subscription") {
        const userId = metadata.userId || String(obj.client_reference_id ?? "");
        const planSlug = (metadata.planSlug as MembershipTier | undefined) ?? "plus";
        const billingInterval =
          (metadata.billingInterval as SubscriptionBillingInterval | undefined) ?? "month";
        if (userId) {
          await activateOrRenewSubscriptionFromVerifiedPayment({
            userId,
            planSlug,
            status: "active",
            billingInterval,
            currency: String(obj.currency ?? "USD").toUpperCase(),
            unitAmountCents: Number(obj.amount_total ?? 0),
            provider: "stripe",
            providerCustomerId:
              typeof obj.customer === "string" ? obj.customer : null,
            providerSubscriptionId:
              typeof obj.subscription === "string" ? obj.subscription : null,
            providerReference: String(obj.id ?? event.id),
          });
        }
      } else {
        await settleVerifiedMarketplaceTransaction({
          transactionId: metadata.transactionId,
          providerReference:
            metadata.reference ||
            (typeof obj.client_reference_id === "string" ? obj.client_reference_id : undefined),
          providerSessionId: typeof obj.id === "string" ? obj.id : undefined,
          providerChargeId:
            typeof obj.payment_intent === "string" ? obj.payment_intent : null,
          provider: "stripe",
          verifiedAmountMinorUnits: Number(obj.amount_total ?? 0),
          verifiedCurrency: String(obj.currency ?? "USD").toUpperCase(),
        });
      }
    } else if (event.type === "invoice.paid") {
      const subId = typeof obj.subscription === "string" ? obj.subscription : null;
      const lines = (obj.lines as { data?: Array<{ period?: { start?: number; end?: number }; metadata?: Record<string, string> }> } | undefined)?.data;
      const lineMeta = lines?.[0]?.metadata ?? metadata;
      const userId = lineMeta.userId;
      if (userId && subId) {
        await activateOrRenewSubscriptionFromVerifiedPayment({
          userId,
          planSlug: (lineMeta.planSlug as MembershipTier | undefined) ?? "plus",
          status: "active",
          billingInterval:
            (lineMeta.billingInterval as SubscriptionBillingInterval | undefined) ?? "month",
          currency: String(obj.currency ?? "USD").toUpperCase(),
          unitAmountCents: Number(obj.amount_paid ?? 0),
          provider: "stripe",
          providerCustomerId: typeof obj.customer === "string" ? obj.customer : null,
          providerSubscriptionId: subId,
          providerReference: String(obj.id ?? event.id),
          hostedInvoiceUrl:
            typeof obj.hosted_invoice_url === "string" ? obj.hosted_invoice_url : null,
          currentPeriodStart: lines?.[0]?.period?.start
            ? new Date(lines[0].period.start * 1000)
            : null,
          currentPeriodEnd: lines?.[0]?.period?.end
            ? new Date(lines[0].period.end * 1000)
            : null,
        });
      }
    } else if (event.type === "invoice.payment_failed") {
      const subId = typeof obj.subscription === "string" ? obj.subscription : undefined;
      await applySubscriptionStatusTransition({
        providerSubscriptionId: subId,
        userId: metadata.userId,
        status: "past_due",
        providerReference: typeof obj.id === "string" ? obj.id : event.id,
        failureReason: "Recurring card payment failed.",
      });
    } else if (event.type === "customer.subscription.updated") {
      const statusMap: Record<string, SubscriptionStatus> = {
        active: "active",
        trialing: "trialing",
        past_due: "past_due",
        canceled: "cancelled",
        unpaid: "past_due",
      };
      const rawStatus = String(obj.status ?? "active");
      const cancelAtPeriodEnd = Boolean(obj.cancel_at_period_end);
      const mappedStatus: SubscriptionStatus =
        cancelAtPeriodEnd && rawStatus === "active"
          ? "cancelled"
          : statusMap[rawStatus] ?? "active";
      await applySubscriptionStatusTransition({
        providerSubscriptionId: String(obj.id ?? ""),
        status: mappedStatus,
        cancelAtPeriodEnd,
        currentPeriodEnd:
          typeof obj.current_period_end === "number"
            ? new Date(obj.current_period_end * 1000)
            : null,
      });
    } else if (event.type === "customer.subscription.deleted") {
      await applySubscriptionStatusTransition({
        providerSubscriptionId: String(obj.id ?? ""),
        status: "expired",
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(),
      });
    } else if (event.type === "payment_intent.payment_failed") {
      await markMarketplaceTransactionFailed({
        transactionId: metadata.transactionId,
        providerReference: metadata.reference,
        reason: "Card payment failed or was declined.",
      });
    }
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : "Failed processing Stripe webhook event.",
      500,
    );
  }

  return ok({ received: true });
}
