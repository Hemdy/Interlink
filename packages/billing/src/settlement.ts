import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  auditLogs,
  getDb,
  mentorPayoutAccounts,
  mentorPayouts,
  mentorshipGroupMembers,
  mentorshipTransactions,
  notifications,
  paymentInvoices,
  paymentWebhookEvents,
  userSubscriptions,
} from "@interlink/database";
import type {
  MembershipTier,
  SubscriptionBillingInterval,
  SubscriptionStatus,
} from "@interlink/types";
import { convertCentsBetweenCurrencies, formatCurrencyFromCents } from "@interlink/utils";
import {
  PaymentProviderError,
  createPaystackRefund,
  createStripeRefund,
  createStripeTransfer,
  initiatePaystackTransfer,
  retrieveStripeCheckoutSession,
  retrieveStripeSubscription,
  verifyPaystackTransaction,
} from "./providers";

export function generateInvoiceNumber(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  return `INV-${stamp}-${suffix}`;
}

export async function recordWebhookEventOnce(params: {
  provider: "stripe" | "paystack";
  eventId: string;
  eventType: string;
  rawBody: string;
}): Promise<"new" | "duplicate"> {
  const db = getDb();
  const payloadHash = createHash("sha256").update(params.rawBody).digest("hex");

  const inserted = await db
    .insert(paymentWebhookEvents)
    .values({
      provider: params.provider,
      eventId: params.eventId,
      eventType: params.eventType,
      payloadHash,
      status: "processed",
    })
    .onConflictDoNothing()
    .returning({ id: paymentWebhookEvents.id });

  return inserted.length > 0 ? "new" : "duplicate";
}

export async function activateOrRenewSubscriptionFromVerifiedPayment(params: {
  userId: string;
  planSlug: MembershipTier;
  status: SubscriptionStatus;
  billingInterval: SubscriptionBillingInterval;
  currency: string;
  unitAmountCents: number;
  provider: "stripe" | "paystack";
  providerCustomerId?: string | null;
  providerSubscriptionId?: string | null;
  providerReference: string;
  hostedInvoiceUrl?: string | null;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  trialEndsAt?: Date | null;
  cancelAtPeriodEnd?: boolean;
}) {
  const db = getDb();
  const now = new Date();
  const defaultPeriodMs =
    params.billingInterval === "year" ? 365 * 86_400_000 : 30 * 86_400_000;
  const periodStart = params.currentPeriodStart ?? now;
  const periodEnd = params.currentPeriodEnd ?? new Date(periodStart.getTime() + defaultPeriodMs);

  const [existing] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, params.userId))
    .limit(1);

  let subscription;
  if (existing) {
    const [updated] = await db
      .update(userSubscriptions)
      .set({
        planSlug: params.planSlug,
        status: params.status,
        billingInterval: params.billingInterval,
        currency: params.currency.toUpperCase(),
        unitAmountCents: params.unitAmountCents,
        provider: params.provider,
        providerCustomerId: params.providerCustomerId ?? existing.providerCustomerId,
        providerSubscriptionId: params.providerSubscriptionId ?? existing.providerSubscriptionId,
        latestProviderReference: params.providerReference,
        cancelAtPeriodEnd: Boolean(params.cancelAtPeriodEnd),
        cancelledAt: params.cancelAtPeriodEnd ? existing.cancelledAt ?? now : null,
        trialEndsAt: params.trialEndsAt ?? existing.trialEndsAt,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        pastDueSince: null,
        updatedAt: now,
      })
      .where(eq(userSubscriptions.id, existing.id))
      .returning();
    subscription = updated!;
  } else {
    const [createdSub] = await db
      .insert(userSubscriptions)
      .values({
        userId: params.userId,
        planSlug: params.planSlug,
        status: params.status,
        billingInterval: params.billingInterval,
        currency: params.currency.toUpperCase(),
        unitAmountCents: params.unitAmountCents,
        provider: params.provider,
        providerCustomerId: params.providerCustomerId ?? null,
        providerSubscriptionId: params.providerSubscriptionId ?? null,
        latestProviderReference: params.providerReference,
        cancelAtPeriodEnd: Boolean(params.cancelAtPeriodEnd),
        trialEndsAt: params.trialEndsAt ?? null,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      })
      .returning();
    subscription = createdSub!;
  }

  // Deduplicate invoice creation by providerReference
  await db
    .insert(paymentInvoices)
    .values({
      invoiceNumber: generateInvoiceNumber(),
      userId: params.userId,
      subscriptionId: subscription.id,
      kind: "subscription",
      status: "paid",
      currency: params.currency.toUpperCase(),
      subtotalCents: params.unitAmountCents,
      commissionCents: 0,
      netAmountCents: params.unitAmountCents,
      amountPaidCents: params.unitAmountCents,
      provider: params.provider,
      providerReference: params.providerReference,
      hostedInvoiceUrl: params.hostedInvoiceUrl ?? null,
      paidAt: now,
      metadataJson: {
        planSlug: params.planSlug,
        billingInterval: params.billingInterval,
      },
    })
    .onConflictDoNothing();

  await db.insert(notifications).values({
    userId: params.userId,
    type: "verification_changed",
    title: `Interlink ${params.planSlug === "pro" ? "Pro" : params.planSlug === "plus" ? "Plus" : "Plan"} Activated`,
    message: `Your verified ${params.billingInterval === "year" ? "annual" : "monthly"} subscription is ${params.status}.`,
    relatedEntityId: subscription.id,
    actionUrl: "/membership",
  });

  await db.insert(auditLogs).values({
    actorId: params.userId,
    action: "subscription_verified_activated",
    entityType: "user_subscription",
    entityId: subscription.id,
    metadata: {
      planSlug: params.planSlug,
      status: params.status,
      provider: params.provider,
      reference: params.providerReference,
      unitAmountCents: params.unitAmountCents,
    },
  });

  return subscription;
}

export async function applySubscriptionStatusTransition(params: {
  providerSubscriptionId?: string;
  userId?: string;
  status: SubscriptionStatus;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd?: Date | null;
  failureReason?: string | null;
  providerReference?: string;
}) {
  const db = getDb();
  const now = new Date();
  const whereClause = params.providerSubscriptionId
    ? eq(userSubscriptions.providerSubscriptionId, params.providerSubscriptionId)
    : params.userId
      ? eq(userSubscriptions.userId, params.userId)
      : null;
  if (!whereClause) return null;

  const [existing] = await db.select().from(userSubscriptions).where(whereClause).limit(1);
  if (!existing) return null;

  const [updated] = await db
    .update(userSubscriptions)
    .set({
      status: params.status,
      cancelAtPeriodEnd:
        params.cancelAtPeriodEnd !== undefined
          ? params.cancelAtPeriodEnd
          : existing.cancelAtPeriodEnd,
      cancelledAt:
        params.status === "cancelled" || params.cancelAtPeriodEnd
          ? existing.cancelledAt ?? now
          : null,
      currentPeriodEnd:
        params.currentPeriodEnd !== undefined
          ? params.currentPeriodEnd
          : existing.currentPeriodEnd,
      pastDueSince: params.status === "past_due" ? existing.pastDueSince ?? now : null,
      updatedAt: now,
    })
    .where(eq(userSubscriptions.id, existing.id))
    .returning();

  if (params.status === "past_due" && params.providerReference) {
    await db
      .insert(paymentInvoices)
      .values({
        invoiceNumber: generateInvoiceNumber(),
        userId: existing.userId,
        subscriptionId: existing.id,
        kind: "subscription",
        status: "failed",
        currency: existing.currency,
        subtotalCents: existing.unitAmountCents,
        netAmountCents: existing.unitAmountCents,
        amountPaidCents: 0,
        provider: existing.provider,
        providerReference: params.providerReference,
        failureReason: params.failureReason ?? "Subscription renewal charge failed.",
      })
      .onConflictDoNothing();

    await db.insert(notifications).values({
      userId: existing.userId,
      type: "report_updated",
      title: "Subscription Payment Past Due",
      message:
        params.failureReason ??
        "Your latest subscription renewal could not be processed. Update your payment method to keep access.",
      relatedEntityId: existing.id,
      actionUrl: "/membership",
    });
  }

  await db.insert(auditLogs).values({
    actorId: existing.userId,
    action: "subscription_status_updated",
    entityType: "user_subscription",
    entityId: existing.id,
    metadata: { status: params.status, cancelAtPeriodEnd: updated?.cancelAtPeriodEnd },
  });

  return updated ?? null;
}

export async function settleVerifiedMarketplaceTransaction(params: {
  transactionId?: string;
  providerReference?: string;
  providerSessionId?: string;
  providerChargeId?: string | null;
  provider: "stripe" | "paystack";
  verifiedAmountMinorUnits: number;
  verifiedCurrency: string;
}) {
  const db = getDb();
  const now = new Date();

  const whereCond = params.transactionId
    ? eq(mentorshipTransactions.id, params.transactionId)
    : params.providerReference
      ? eq(mentorshipTransactions.providerReference, params.providerReference)
      : params.providerSessionId
        ? eq(mentorshipTransactions.providerSessionId, params.providerSessionId)
        : null;
  if (!whereCond) {
    throw new PaymentProviderError("Missing transaction identifier.", 400);
  }

  const [tx] = await db.select().from(mentorshipTransactions).where(whereCond).limit(1);
  if (!tx) {
    throw new PaymentProviderError("Marketplace transaction record not found.", 404);
  }

  if (tx.status === "completed") {
    return tx;
  }

  const expectedCurrency = (tx.currency || "USD").toUpperCase();
  const verifiedCurrency = params.verifiedCurrency.toUpperCase();
  const expectedMinor =
    tx.grossAmountCents > 0
      ? tx.grossAmountCents
      : tx.grossAmountNgn * 100;

  // Verify currency & amount match cleanly (if payer checked out in converted local Paystack currency, verify equivalent floor)
  const expectedInVerifiedCurrency =
    expectedCurrency === verifiedCurrency
      ? expectedMinor
      : convertCentsBetweenCurrencies(expectedMinor, expectedCurrency, verifiedCurrency);

  if (params.verifiedAmountMinorUnits + 5 < expectedInVerifiedCurrency) {
    throw new PaymentProviderError(
      `Verified provider amount (${params.verifiedAmountMinorUnits} ${verifiedCurrency}) is below required amount (${expectedInVerifiedCurrency} ${verifiedCurrency}).`,
      400,
    );
  }

  // Atomic guard: only settle pending/failed once to prevent duplicate commissions
  const [updated] = await db
    .update(mentorshipTransactions)
    .set({
      status: "completed",
      provider: params.provider,
      providerChargeId: params.providerChargeId ?? tx.providerChargeId,
      settledAt: now,
      failureReason: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(mentorshipTransactions.id, tx.id),
        inArray(mentorshipTransactions.status, ["pending_checkout", "failed"]),
      ),
    )
    .returning();

  if (!updated) {
    const [latest] = await db
      .select()
      .from(mentorshipTransactions)
      .where(eq(mentorshipTransactions.id, tx.id))
      .limit(1);
    return latest!;
  }

  // If this payment was for a paid group cohort, activate group membership immediately
  if (updated.groupId) {
    await db
      .insert(mentorshipGroupMembers)
      .values({
        groupId: updated.groupId,
        userId: updated.menteeId,
        role: "member",
        status: "active",
      })
      .onConflictDoUpdate({
        target: [mentorshipGroupMembers.groupId, mentorshipGroupMembers.userId],
        set: { status: "active" },
      });
  }

  const invoiceRef = `TXN-${updated.providerReference ?? updated.id}`;
  await db
    .insert(paymentInvoices)
    .values({
      invoiceNumber: generateInvoiceNumber(),
      userId: updated.menteeId,
      transactionId: updated.id,
      kind: "marketplace",
      status: "paid",
      currency: updated.currency,
      subtotalCents: updated.grossAmountCents,
      commissionCents: updated.platformFeeCents,
      netAmountCents: updated.mentorPayoutCents,
      amountPaidCents: updated.grossAmountCents,
      provider: params.provider,
      providerReference: invoiceRef,
      paidAt: now,
      metadataJson: {
        transactionKind: updated.transactionKind,
        commissionBps: updated.commissionBps,
        groupId: updated.groupId,
        requestId: updated.requestId,
      },
    })
    .onConflictDoNothing();

  const mentorShareFormatted = formatCurrencyFromCents(updated.mentorPayoutCents, updated.currency);
  const grossFormatted = formatCurrencyFromCents(updated.grossAmountCents, updated.currency);
  const feePct = Number((updated.commissionBps / 100).toFixed(1));
  const sharePct = Number((100 - feePct).toFixed(1));

  await db.insert(notifications).values([
    {
      userId: updated.mentorId,
      type: "request_accepted",
      title: "Verified Mentorship Payment Settled",
      message: `${mentorShareFormatted} (${sharePct}% share of ${grossFormatted}, ${feePct}% commission) has been credited to your mentor ledger.`,
      relatedEntityId: updated.id,
      actionUrl: updated.groupId ? `/groups/${updated.groupId}` : "/requests?tab=ledger",
    },
    {
      userId: updated.menteeId,
      type: "request_accepted",
      title: "Payment Receipt Confirmed",
      message: `Your payment of ${grossFormatted} was verified cleanly. Receipt ref: ${updated.providerReference ?? updated.id}.`,
      relatedEntityId: updated.id,
      actionUrl: updated.groupId ? `/groups/${updated.groupId}` : "/requests?tab=ledger",
    },
  ]);

  await db.insert(auditLogs).values({
    actorId: updated.menteeId,
    action: "marketplace_payment_verified_settled",
    entityType: "mentorship_transaction",
    entityId: updated.id,
    metadata: {
      provider: params.provider,
      grossAmountCents: updated.grossAmountCents,
      platformFeeCents: updated.platformFeeCents,
      mentorPayoutCents: updated.mentorPayoutCents,
      commissionBps: updated.commissionBps,
    },
  });

  return updated;
}

export async function markMarketplaceTransactionFailed(params: {
  transactionId?: string;
  providerReference?: string;
  reason: string;
}) {
  const db = getDb();
  const whereCond = params.transactionId
    ? eq(mentorshipTransactions.id, params.transactionId)
    : params.providerReference
      ? eq(mentorshipTransactions.providerReference, params.providerReference)
      : null;
  if (!whereCond) return null;

  const [updated] = await db
    .update(mentorshipTransactions)
    .set({
      status: "failed",
      failureReason: params.reason,
      updatedAt: new Date(),
    })
    .where(and(whereCond, eq(mentorshipTransactions.status, "pending_checkout")))
    .returning();

  if (updated) {
    await db
      .insert(paymentInvoices)
      .values({
        invoiceNumber: generateInvoiceNumber(),
        userId: updated.menteeId,
        transactionId: updated.id,
        kind: "marketplace",
        status: "failed",
        currency: updated.currency,
        subtotalCents: updated.grossAmountCents,
        commissionCents: updated.platformFeeCents,
        netAmountCents: updated.mentorPayoutCents,
        amountPaidCents: 0,
        provider: updated.provider,
        providerReference: `FAIL-${updated.providerReference ?? updated.id}`,
        failureReason: params.reason,
      })
      .onConflictDoNothing();

    await db.insert(notifications).values({
      userId: updated.menteeId,
      type: "report_updated",
      title: "Booking Payment Failed",
      message: params.reason,
      relatedEntityId: updated.id,
      actionUrl: "/requests?tab=ledger",
    });
  }

  return updated ?? null;
}

export async function verifyAndSettleCheckoutCallback(params: {
  provider: "stripe" | "paystack";
  sessionId?: string;
  reference?: string;
  expectedUserId: string;
}) {
  if (params.provider === "stripe") {
    if (!params.sessionId) {
      throw new PaymentProviderError("Stripe Checkout sessionId is required.", 400);
    }
    const session = await retrieveStripeCheckoutSession(params.sessionId);
    if (session.payment_status !== "paid" && session.status !== "complete") {
      throw new PaymentProviderError(
        `Stripe session is not paid yet (status: ${session.payment_status ?? session.status}).`,
        409,
      );
    }

    const kind = session.metadata?.kind ?? session.mode;
    if (kind === "subscription" || session.mode === "subscription") {
      const userId = session.metadata?.userId ?? session.client_reference_id ?? params.expectedUserId;
      if (userId !== params.expectedUserId) {
        throw new PaymentProviderError("Forbidden: session belongs to another user.", 403);
      }
      const planSlug = (session.metadata?.planSlug as MembershipTier | undefined) ?? "plus";
      const billingInterval =
        (session.metadata?.billingInterval as SubscriptionBillingInterval | undefined) ?? "month";

      let periodStart: Date | null = null;
      let periodEnd: Date | null = null;
      let trialEndsAt: Date | null = null;
      let subStatus: SubscriptionStatus = "active";
      let subId: string | null = null;

      if (typeof session.subscription === "string") {
        const sub = await retrieveStripeSubscription(session.subscription);
        subId = sub.id;
        periodStart = new Date(sub.current_period_start * 1000);
        periodEnd = new Date(sub.current_period_end * 1000);
        trialEndsAt = sub.trial_end ? new Date(sub.trial_end * 1000) : null;
        subStatus = sub.status === "trialing" ? "trialing" : "active";
      } else if (session.subscription && typeof session.subscription === "object") {
        subId = session.subscription.id;
        periodStart = new Date(session.subscription.current_period_start * 1000);
        periodEnd = new Date(session.subscription.current_period_end * 1000);
        trialEndsAt = session.subscription.trial_end
          ? new Date(session.subscription.trial_end * 1000)
          : null;
        subStatus = session.subscription.status === "trialing" ? "trialing" : "active";
      }

      const sub = await activateOrRenewSubscriptionFromVerifiedPayment({
        userId,
        planSlug,
        status: subStatus,
        billingInterval,
        currency: (session.currency ?? "USD").toUpperCase(),
        unitAmountCents: session.amount_total ?? 0,
        provider: "stripe",
        providerCustomerId: typeof session.customer === "string" ? session.customer : null,
        providerSubscriptionId: subId,
        providerReference: session.id,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        trialEndsAt,
      });
      return { kind: "subscription" as const, subscription: sub };
    }

    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id ?? null;

    const settled = await settleVerifiedMarketplaceTransaction({
      transactionId: session.metadata?.transactionId,
      providerReference: session.metadata?.reference ?? session.client_reference_id ?? undefined,
      providerSessionId: session.id,
      providerChargeId: paymentIntentId,
      provider: "stripe",
      verifiedAmountMinorUnits: session.amount_total ?? 0,
      verifiedCurrency: (session.currency ?? "USD").toUpperCase(),
    });
    return { kind: "marketplace" as const, transaction: settled };
  }

  // Paystack verification
  if (!params.reference) {
    throw new PaymentProviderError("Paystack payment reference is required.", 400);
  }
  const verified = await verifyPaystackTransaction(params.reference);
  if (verified.status !== "success") {
    throw new PaymentProviderError(
      `Paystack transaction not successful (status: ${verified.status}).`,
      409,
    );
  }

  const meta = verified.metadata ?? {};
  if (meta.kind === "subscription") {
    const userId = String(meta.userId ?? params.expectedUserId);
    if (userId !== params.expectedUserId) {
      throw new PaymentProviderError("Forbidden: reference belongs to another user.", 403);
    }
    const planSlug = (String(meta.planSlug || "plus") as MembershipTier);
    const billingInterval =
      (String(meta.billingInterval || "month") as SubscriptionBillingInterval);
    const sub = await activateOrRenewSubscriptionFromVerifiedPayment({
      userId,
      planSlug,
      status: "active",
      billingInterval,
      currency: verified.currency.toUpperCase(),
      unitAmountCents: verified.amount,
      provider: "paystack",
      providerCustomerId: verified.customer?.customer_code ?? null,
      providerReference: verified.reference,
    });
    return { kind: "subscription" as const, subscription: sub };
  }

  const settled = await settleVerifiedMarketplaceTransaction({
    transactionId: typeof meta.transactionId === "string" ? meta.transactionId : undefined,
    providerReference: verified.reference,
    providerChargeId: String(verified.id),
    provider: "paystack",
    verifiedAmountMinorUnits: verified.amount,
    verifiedCurrency: verified.currency.toUpperCase(),
  });
  return { kind: "marketplace" as const, transaction: settled };
}

export async function refundVerifiedTransaction(params: {
  transactionId: string;
  amountCents?: number;
  reason: string;
  adminUserId: string;
}) {
  const db = getDb();
  const [tx] = await db
    .select()
    .from(mentorshipTransactions)
    .where(eq(mentorshipTransactions.id, params.transactionId))
    .limit(1);

  if (!tx) throw new PaymentProviderError("Transaction not found.", 404);
  if (tx.status !== "completed") {
    throw new PaymentProviderError(
      `Only completed transactions can be refunded (current status: '${tx.status}').`,
      409,
    );
  }

  const refundAmount = params.amountCents ?? tx.grossAmountCents;
  if (refundAmount <= 0 || refundAmount > tx.grossAmountCents) {
    throw new PaymentProviderError("Refund amount exceeds transaction total.", 400);
  }

  let refundRef: string;
  if (tx.provider === "stripe") {
    if (!tx.providerChargeId) {
      throw new PaymentProviderError(
        "Transaction lacks a verified Stripe payment_intent ID for refunding.",
        400,
      );
    }
    const stripeRefund = await createStripeRefund({
      paymentIntentId: tx.providerChargeId,
      amountCents: refundAmount,
      reason: params.reason,
    });
    refundRef = stripeRefund.id;
  } else if (tx.provider === "paystack") {
    if (!tx.providerReference) {
      throw new PaymentProviderError("Missing Paystack reference for refund.", 400);
    }
    const psRefund = await createPaystackRefund({
      reference: tx.providerReference,
      amountMinorUnits: refundAmount,
      reason: params.reason,
    });
    refundRef = `PS-RF-${psRefund.id}`;
  } else {
    throw new PaymentProviderError(
      `Unsupported payment provider '${tx.provider}' for automated refund.`,
      400,
    );
  }

  const now = new Date();
  const [updated] = await db
    .update(mentorshipTransactions)
    .set({
      status: "refunded",
      refundedAmountCents: refundAmount,
      refundedAt: now,
      refundReason: params.reason,
      updatedAt: now,
    })
    .where(eq(mentorshipTransactions.id, tx.id))
    .returning();

  // Reverse any pending/unpaid payout link cleanly
  if (tx.payoutId) {
    await db
      .update(mentorPayouts)
      .set({ status: "reversed", failureReason: `Refund issued: ${params.reason}`, updatedAt: now })
      .where(and(eq(mentorPayouts.id, tx.payoutId), eq(mentorPayouts.status, "pending")));
  }

  await db
    .insert(paymentInvoices)
    .values({
      invoiceNumber: generateInvoiceNumber(),
      userId: tx.menteeId,
      transactionId: tx.id,
      kind: "refund",
      status: "refunded",
      currency: tx.currency,
      subtotalCents: refundAmount,
      commissionCents: 0,
      netAmountCents: refundAmount,
      amountPaidCents: 0,
      amountRefundedCents: refundAmount,
      provider: tx.provider,
      providerReference: refundRef,
      paidAt: now,
      metadataJson: { reason: params.reason, adminUserId: params.adminUserId },
    })
    .onConflictDoNothing();

  await db.insert(notifications).values([
    {
      userId: tx.menteeId,
      type: "report_updated",
      title: "Refund Processed",
      message: `${formatCurrencyFromCents(refundAmount, tx.currency)} refund issued. Reason: ${params.reason}`,
      relatedEntityId: tx.id,
      actionUrl: "/requests?tab=ledger",
    },
    {
      userId: tx.mentorId,
      type: "report_updated",
      title: "Booking Transaction Refunded",
      message: `A transaction (${formatCurrencyFromCents(refundAmount, tx.currency)}) was refunded by administration: ${params.reason}`,
      relatedEntityId: tx.id,
      actionUrl: "/requests?tab=ledger",
    },
  ]);

  await db.insert(auditLogs).values({
    actorId: params.adminUserId,
    action: "admin_transaction_refunded",
    entityType: "mentorship_transaction",
    entityId: tx.id,
    metadata: { refundRef, refundAmount, reason: params.reason },
  });

  return updated!;
}

export async function executeMentorPayoutBatch(params: {
  mentorId: string;
  transactionIds: string[];
  initiatedByAdminId: string;
  providerOverride?: "stripe_connect" | "paystack_transfer" | "bank_transfer";
  externalTransferReference?: string;
}) {
  const db = getDb();

  const [payoutAccount] = await db
    .select()
    .from(mentorPayoutAccounts)
    .where(eq(mentorPayoutAccounts.userId, params.mentorId))
    .limit(1);

  const eligible = await db
    .select()
    .from(mentorshipTransactions)
    .where(
      and(
        eq(mentorshipTransactions.mentorId, params.mentorId),
        eq(mentorshipTransactions.status, "completed"),
        isNull(mentorshipTransactions.payoutId),
        inArray(mentorshipTransactions.id, params.transactionIds),
      ),
    );

  if (eligible.length === 0) {
    throw new PaymentProviderError(
      "No eligible unsettled completed transactions found for payout.",
      409,
    );
  }

  const currency = eligible[0]!.currency || "USD";
  if (eligible.some((t) => (t.currency || "USD") !== currency)) {
    throw new PaymentProviderError(
      "Batch payouts must share a single currency per transfer.",
      400,
    );
  }

  const grossCents = eligible.reduce((s, t) => s + t.grossAmountCents, 0);
  const commissionCents = eligible.reduce((s, t) => s + t.platformFeeCents, 0);
  const netPayoutCents = eligible.reduce((s, t) => s + t.mentorPayoutCents, 0);

  if (netPayoutCents <= 0) {
    throw new PaymentProviderError("Net payout amount must be greater than zero.", 400);
  }

  const provider =
    params.providerOverride ??
    (payoutAccount?.provider as "stripe_connect" | "paystack_transfer" | "bank_transfer" | undefined) ??
    "bank_transfer";

  const [payout] = await db
    .insert(mentorPayouts)
    .values({
      mentorId: params.mentorId,
      grossCents,
      commissionCents,
      netPayoutCents,
      currency,
      status: "processing",
      provider,
      transactionIds: eligible.map((t) => t.id),
      initiatedBy: params.initiatedByAdminId,
    })
    .returning();

  if (!payout) {
    throw new PaymentProviderError("Unable to create payout batch record.", 500);
  }

  // Atomically claim all selected transactions (prevents double-payout race)
  const claimed = await db
    .update(mentorshipTransactions)
    .set({ payoutId: payout.id, updatedAt: new Date() })
    .where(
      and(
        inArray(mentorshipTransactions.id, eligible.map((t) => t.id)),
        isNull(mentorshipTransactions.payoutId),
      ),
    )
    .returning({ id: mentorshipTransactions.id });

  if (claimed.length !== eligible.length) {
    await db
      .update(mentorshipTransactions)
      .set({ payoutId: sql`NULL` })
      .where(eq(mentorshipTransactions.payoutId, payout.id));
    await db
      .update(mentorPayouts)
      .set({ status: "failed", failureReason: "Concurrent payout claim detected.", updatedAt: new Date() })
      .where(eq(mentorPayouts.id, payout.id));
    throw new PaymentProviderError("Selected transactions were already claimed by another payout.", 409);
  }

  try {
    let transferRef = params.externalTransferReference?.trim() || "";

    if (provider === "stripe_connect") {
      if (!payoutAccount?.stripeAccountId) {
        throw new PaymentProviderError(
          "Mentor has not linked a Stripe Connect account ID.",
          400,
        );
      }
      const transfer = await createStripeTransfer({
        destinationAccountId: payoutAccount.stripeAccountId,
        amountCents: netPayoutCents,
        currency,
        transferGroup: payout.id,
      });
      transferRef = transfer.id;
    } else if (provider === "paystack_transfer") {
      if (!payoutAccount?.recipientCode) {
        throw new PaymentProviderError(
          "Mentor does not have a verified Paystack Transfer recipient code.",
          400,
        );
      }
      const psTransfer = await initiatePaystackTransfer({
        recipientCode: payoutAccount.recipientCode,
        amountMinorUnits: netPayoutCents,
        currency,
        reference: `ILK-PO-${payout.id.slice(0, 12).toUpperCase()}`,
        reason: `Interlink mentor payout (${eligible.length} bookings)`,
      });
      transferRef = psTransfer.transfer_code || psTransfer.reference;
    } else {
      if (!transferRef) {
        throw new PaymentProviderError(
          "Bank transfer reconciliation requires a verified bank/wire transfer reference.",
          400,
        );
      }
    }

    const now = new Date();
    const [completedPayout] = await db
      .update(mentorPayouts)
      .set({
        status: "paid",
        providerTransferReference: transferRef,
        processedAt: now,
        updatedAt: now,
      })
      .where(eq(mentorPayouts.id, payout.id))
      .returning();

    await db.insert(notifications).values({
      userId: params.mentorId,
      type: "verification_changed",
      title: "Mentor Payout Disbursed",
      message: `${formatCurrencyFromCents(netPayoutCents, currency)} payout (${eligible.length} booking${eligible.length === 1 ? "" : "s"}) transferred. Ref: ${transferRef}`,
      relatedEntityId: payout.id,
      actionUrl: "/profile?tab=settings",
    });

    await db.insert(auditLogs).values({
      actorId: params.initiatedByAdminId,
      action: "mentor_payout_disbursed",
      entityType: "mentor_payout",
      entityId: payout.id,
      metadata: {
        mentorId: params.mentorId,
        netPayoutCents,
        commissionCents,
        currency,
        provider,
        transferRef,
      },
    });

    return completedPayout!;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Payout transfer failed.";
    await db
      .update(mentorshipTransactions)
      .set({ payoutId: sql`NULL`, updatedAt: new Date() })
      .where(eq(mentorshipTransactions.payoutId, payout.id));
    await db
      .update(mentorPayouts)
      .set({ status: "failed", failureReason: message, updatedAt: new Date() })
      .where(eq(mentorPayouts.id, payout.id));
    throw err;
  }
}
