import { NextResponse } from "next/server";
import { PaymentProviderError, executeMentorPayoutBatch } from "@interlink/billing";
import { adminCreatePayoutSchema } from "@interlink/validation";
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

  const parsed = adminCreatePayoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payout batch payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const payout = await executeMentorPayoutBatch({
      mentorId: parsed.data.mentorId,
      transactionIds: parsed.data.transactionIds,
      initiatedByAdminId: guard.user.id,
      providerOverride: parsed.data.provider,
    });
    return NextResponse.json({ payout }, { status: 201 });
  } catch (err) {
    if (err instanceof PaymentProviderError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Unable to initiate mentor payout." }, { status: 500 });
  }
}
