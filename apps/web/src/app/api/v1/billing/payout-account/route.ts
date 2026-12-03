import { desc, eq } from "drizzle-orm";
import {
  PaymentProviderError,
  createPaystackTransferRecipient,
  isPaystackConfigured,
  resolveUserEntitlements,
} from "@interlink/billing";
import {
  getDb,
  mentorPayoutAccounts,
  mentorPayouts,
  mentorshipTransactions,
} from "@interlink/database";
import { mentorPayoutAccountSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/notifications/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const db = getDb();
  const [accountRows, payoutRows, txRows, entitlements] = await Promise.all([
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
    db
      .select()
      .from(mentorshipTransactions)
      .where(eq(mentorshipTransactions.mentorId, user.id))
      .orderBy(desc(mentorshipTransactions.createdAt)),
    resolveUserEntitlements(user.id),
  ]);

  const completed = txRows.filter((t) => t.status === "completed");
  const available = completed.filter((t) => !t.payoutId);
  const pending = txRows.filter((t) => t.status === "pending_checkout");
  const reversed = txRows.filter((t) => t.status === "refunded" || t.status === "failed");
  const paidOut = payoutRows.filter((p) => p.status === "paid");

  const sumCents = (rows: typeof txRows) =>
    rows.reduce(
      (s, t) => s + (t.mentorPayoutCents > 0 ? t.mentorPayoutCents : t.mentorPayoutNgn * 100),
      0,
    );

  return ok({
    payoutAccount: accountRows[0] ?? null,
    payouts: payoutRows,
    commissionBps: entitlements.commissionBps,
    ledgerSummary: {
      availableCents: sumCents(available),
      pendingCents: sumCents(pending),
      paidOutCents: paidOut.reduce((s, p) => s + p.netPayoutCents, 0),
      reversedCents: sumCents(reversed),
      totalGrossCents: completed.reduce(
        (s, t) => s + (t.grossAmountCents > 0 ? t.grossAmountCents : t.grossAmountNgn * 100),
        0,
      ),
      totalCommissionCents: completed.reduce(
        (s, t) => s + (t.platformFeeCents > 0 ? t.platformFeeCents : t.platformFeeNgn * 100),
        0,
      ),
    },
  });
}

export async function PUT(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, mentorPayoutAccountSchema);
  if (parsed.error) return parsed.error;

  const data = parsed.data;
  const db = getDb();
  const now = new Date();
  const cleanAccountNum = data.accountNumber?.replace(/\s+/g, "") ?? "";
  const last4 = cleanAccountNum ? cleanAccountNum.slice(-4) : null;

  let recipientCode: string | null = null;
  if (
    data.provider === "paystack_transfer" &&
    isPaystackConfigured() &&
    cleanAccountNum &&
    data.bankCode
  ) {
    try {
      const recipient = await createPaystackTransferRecipient({
        name: data.accountHolderName,
        accountNumber: cleanAccountNum,
        bankCode: data.bankCode,
        currency: data.currency,
      });
      recipientCode = recipient.recipient_code;
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        return apiError(err.message, err.statusCode);
      }
      return apiError("Unable to verify bank account with Paystack.", 502);
    }
  }

  const payoutEnabled =
    (data.provider === "stripe_connect" && Boolean(data.stripeAccountId)) ||
    (data.provider === "paystack_transfer" && Boolean(recipientCode || (last4 && data.bankCode))) ||
    (data.provider === "bank_transfer" && Boolean(last4 && data.bankName));

  const [existing] = await db
    .select({ id: mentorPayoutAccounts.id })
    .from(mentorPayoutAccounts)
    .where(eq(mentorPayoutAccounts.userId, user.id))
    .limit(1);

  const values = {
    userId: user.id,
    provider: data.provider,
    currency: data.currency.toUpperCase(),
    accountHolderName: data.accountHolderName,
    bankName: data.bankName ?? null,
    accountNumberLast4: last4,
    bankCode: data.bankCode ?? null,
    recipientCode,
    stripeAccountId: data.stripeAccountId ?? null,
    payoutEnabled,
    updatedAt: now,
  };

  const [saved] = existing
    ? await db
        .update(mentorPayoutAccounts)
        .set(values)
        .where(eq(mentorPayoutAccounts.id, existing.id))
        .returning()
    : await db.insert(mentorPayoutAccounts).values(values).returning();

  await recordAuditLog({
    actorId: user.id,
    action: "mentor_payout_account_saved",
    entityType: "mentor_payout_account",
    entityId: saved?.id ?? null,
    metadata: { provider: data.provider, currency: data.currency, payoutEnabled },
  });

  return ok({ payoutAccount: saved });
}
