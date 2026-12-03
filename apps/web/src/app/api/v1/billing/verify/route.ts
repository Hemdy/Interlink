import {
  PaymentProviderError,
  resolveUserEntitlements,
  verifyAndSettleCheckoutCallback,
} from "@interlink/billing";
import { verifyPaymentSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, verifyPaymentSchema);
  if (parsed.error) return parsed.error;

  try {
    const result = await verifyAndSettleCheckoutCallback({
      provider: parsed.data.provider,
      sessionId: parsed.data.sessionId,
      reference: parsed.data.reference,
      expectedUserId: user.id,
    });

    return ok({
      verified: true,
      ...result,
      entitlements: await resolveUserEntitlements(user.id),
    });
  } catch (err) {
    if (err instanceof PaymentProviderError) {
      return apiError(err.message, err.statusCode);
    }
    return apiError("Payment verification failed.", 500);
  }
}
