import { NextResponse } from "next/server";
import { PaymentProviderError, refundVerifiedTransaction } from "@interlink/billing";
import { adminRefundTransactionSchema } from "@interlink/validation";
import { requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adminRefundTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid refund payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const refunded = await refundVerifiedTransaction({
      transactionId: parsed.data.transactionId,
      amountCents: parsed.data.amountCents,
      reason: parsed.data.reason,
      adminUserId: guard.user.id,
    });
    return NextResponse.json({ transaction: refunded });
  } catch (err) {
    if (err instanceof PaymentProviderError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Unable to process refund." }, { status: 500 });
  }
}
