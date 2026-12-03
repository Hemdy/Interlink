import { desc, eq } from "drizzle-orm";
import {
  getConfiguredPaymentProviders,
  listSubscriptionPlans,
  resolveUserEntitlements,
} from "@interlink/billing";
import {
  getDb,
  isDatabaseConfigured,
  paymentInvoices,
  userSubscriptions,
} from "@interlink/database";
import { PublicShell } from "@/components/layout/PublicShell";
import { InteractiveMatteHero } from "@/components/ui/InteractiveMatteHero";
import { MembershipClient } from "@/features/membership/ui/MembershipClient";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function MembershipPage() {
  const user = await getCurrentUser();
  const db = isDatabaseConfigured() ? getDb() : null;

  const [plans, entitlements] = await Promise.all([
    listSubscriptionPlans(),
    user ? resolveUserEntitlements(user.id) : Promise.resolve(null),
  ]);

  let subscription: {
    id: string;
    planSlug: string;
    status: string;
    billingInterval: string;
    provider: string;
    currency: string;
    amountCents: number;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
    cancelAtPeriodEnd: boolean;
    cancelledAt: string | null;
  } | null = null;

  let invoices: Array<{
    id: string;
    invoiceNumber: string;
    kind: string;
    status: string;
    currency: string;
    amountCents: number;
    description: string;
    issuedAt: string;
    paidAt: string | null;
  }> = [];

  if (db && user) {
    try {
      const [subRows, invoiceRows] = await Promise.all([
        db
          .select()
          .from(userSubscriptions)
          .where(eq(userSubscriptions.userId, user.id))
          .limit(1),
        db
          .select()
          .from(paymentInvoices)
          .where(eq(paymentInvoices.userId, user.id))
          .orderBy(desc(paymentInvoices.issuedAt))
          .limit(20),
      ]);

      const sub = subRows[0];
      if (sub) {
        subscription = {
          id: sub.id,
          planSlug: sub.planSlug,
          status: sub.status,
          billingInterval: sub.billingInterval,
          provider: sub.provider,
          currency: sub.currency,
          amountCents: sub.unitAmountCents,
          currentPeriodStart: sub.currentPeriodStart?.toISOString() ?? null,
          currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
          trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          cancelledAt: sub.cancelledAt?.toISOString() ?? null,
        };
      }

      invoices = invoiceRows.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        kind: inv.kind,
        status: inv.status,
        currency: inv.currency,
        amountCents: inv.amountPaidCents > 0 ? inv.amountPaidCents : inv.netAmountCents,
        description:
          inv.kind === "subscription"
            ? "Interlink Plan Subscription"
            : inv.kind === "refund"
              ? `Refund (${inv.provider})`
              : `Marketplace Payment (${inv.provider})`,
        issuedAt: inv.issuedAt.toISOString(),
        paidAt: inv.paidAt?.toISOString() ?? null,
      }));
    } catch {
      // Fail gracefully if billing tables are unavailable
    }
  }

  return (
    <PublicShell user={user}>
      <InteractiveMatteHero>
        <div className="mx-auto max-w-[1360px] px-6 sm:px-10">
          <div className="animate-hero-up">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-interlink-forest">
              Interlink Plans &amp; Global Marketplace Pricing
            </p>
            <h1 className="mt-3 font-display text-3xl font-light text-interlink-ink sm:text-4xl lg:text-[42px]">
              One professional identity — free core networking, flexible mentorship monetisation.
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-interlink-muted">
              Every account can mentor and be mentored. Core networking and free mentorship stay 0%
              commission, Basic mentors can earn on paid bookings immediately, and Interlink Plus,
              Pro, and Organisation plans unlock career acceleration and lower platform fees.
            </p>
          </div>
        </div>
      </InteractiveMatteHero>

      <section className="bg-interlink-app-bg py-14">
        <div className="mx-auto max-w-[1360px] px-6 sm:px-10">
          <MembershipClient
            user={user}
            plans={plans}
            initialEntitlements={entitlements}
            initialSubscription={subscription}
            initialInvoices={invoices}
            providers={getConfiguredPaymentProviders()}
          />
        </div>
      </section>
    </PublicShell>
  );
}
