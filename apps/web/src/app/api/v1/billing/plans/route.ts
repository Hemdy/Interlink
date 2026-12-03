import {
  getConfiguredPaymentProviders,
  listSubscriptionPlans,
  resolveUserEntitlements,
} from "@interlink/billing";
import { ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  const [plans, entitlements] = await Promise.all([
    listSubscriptionPlans(),
    user ? resolveUserEntitlements(user.id) : Promise.resolve(null),
  ]);

  return ok({
    currency: "USD",
    providers: getConfiguredPaymentProviders(),
    plans,
    entitlements,
  });
}
