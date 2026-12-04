"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  Check,
  CreditCard,
  Globe,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  SUPPORTED_DISPLAY_CURRENCIES,
  type MembershipTier,
  type ResolvedUserEntitlements,
  type SessionUser,
  type SubscriptionBillingInterval,
  type SubscriptionPlanDefinition,
  type SupportedDisplayCurrency,
} from "@interlink/types";
import {
  formatCurrencyFromCents,
  formatDateTime,
  formatDualCurrencyFromUsdCents,
} from "@interlink/utils";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";

interface SerializedSubscription {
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
}

interface SerializedInvoice {
  id: string;
  invoiceNumber: string;
  kind: string;
  status: string;
  currency: string;
  amountCents: number;
  description: string;
  issuedAt: string;
  paidAt: string | null;
}

function getApiErrorMessage(
  payload: { error?: string | { message?: string } } | null | undefined,
  fallback: string,
): string {
  if (!payload?.error) return fallback;
  if (typeof payload.error === "string") return payload.error;
  return payload.error.message || fallback;
}

const PLAN_STYLE_BY_SLUG: Record<
  MembershipTier,
  { accentClass: string; badgeTone: "forest" | "gold" | "info" | "neutral"; tag: string }
> = {
  free: {
    accentClass: "border-t-4 border-t-interlink-forest",
    badgeTone: "forest",
    tag: "Core Access",
  },
  plus: {
    accentClass: "border-t-4 border-t-interlink-gold",
    badgeTone: "gold",
    tag: "For Mentees",
  },
  pro: {
    accentClass: "border-t-4 border-t-sky-500",
    badgeTone: "info",
    tag: "For Mentors & Creators",
  },
  organisation: {
    accentClass: "border-t-4 border-t-emerald-500",
    badgeTone: "neutral",
    tag: "Teams & Institutions",
  },
};

const SUBSCRIPTION_STATUS_TONE: Record<
  string,
  "forest" | "gold" | "info" | "danger" | "neutral"
> = {
  active: "forest",
  trialing: "info",
  past_due: "danger",
  cancelled: "gold",
  expired: "neutral",
};

const CURRENCY_LABELS: Record<SupportedDisplayCurrency, string> = {
  USD: "USD ($)",
  NGN: "NGN (₦)",
  GBP: "GBP (£)",
  EUR: "EUR (€)",
  CAD: "CAD (C$)",
  GHS: "GHS (GH₵)",
  KES: "KES (KSh)",
  ZAR: "ZAR (R)",
};

export function MembershipClient({
  user,
  plans,
  initialEntitlements,
  initialSubscription,
  initialInvoices,
  providers,
}: {
  user: SessionUser | null;
  plans: SubscriptionPlanDefinition[];
  initialEntitlements: ResolvedUserEntitlements | null;
  initialSubscription: SerializedSubscription | null;
  initialInvoices: SerializedInvoice[];
  providers: { stripe: boolean; paystack: boolean };
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const [billingInterval, setBillingInterval] = useState<SubscriptionBillingInterval>("month");
  const [displayCurrency, setDisplayCurrency] = useState<SupportedDisplayCurrency>("USD");
  const [paymentProvider, setPaymentProvider] = useState<"stripe" | "paystack">(
    providers.stripe ? "stripe" : "paystack",
  );
  const [entitlements, setEntitlements] = useState<ResolvedUserEntitlements | null>(
    initialEntitlements,
  );
  const [subscription, setSubscription] = useState<SerializedSubscription | null>(
    initialSubscription,
  );
  const [invoices, setInvoices] = useState<SerializedInvoice[]>(initialInvoices);

  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [managingAction, setManagingAction] = useState<string | null>(null);
  const [verifyingCallback, setVerifyingCallback] = useState(false);

  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [orgContactName, setOrgContactName] = useState(
    user ? `${user.firstName} ${user.lastName}`.trim() : "",
  );
  const [contactEmail, setContactEmail] = useState(user?.email ?? "");
  const [seatCount, setSeatCount] = useState("50");
  const [orgNotes, setOrgNotes] = useState("");
  const [submittingOrg, setSubmittingOrg] = useState(false);

  // Verify redirect return from Stripe or Paystack checkout cleanly
  useEffect(() => {
    const checkoutState = searchParams.get("checkout");
    const providerParam = searchParams.get("provider");
    const sessionId = searchParams.get("session_id");
    const reference = searchParams.get("reference") || searchParams.get("trxref");

    if (checkoutState === "cancelled") {
      pushToast({
        title: "Checkout cancelled",
        kind: "error",
        description: "No charge was made. Your current plan remains unchanged.",
      });
      router.replace("/membership");
      return;
    }

    if (
      checkoutState === "success" &&
      (providerParam === "stripe" || providerParam === "paystack") &&
      (sessionId || reference) &&
      user
    ) {
      let active = true;
      setVerifyingCallback(true);

      fetch("/api/v1/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: providerParam,
          ...(sessionId ? { sessionId } : {}),
          ...(reference ? { reference } : {}),
        }),
      })
        .then(async (res) => {
          const payload = (await res.json().catch(() => ({}))) as {
            data?: { entitlements?: ResolvedUserEntitlements };
            error?: string | { message?: string };
            entitlements?: ResolvedUserEntitlements;
          };
          if (!res.ok) {
            throw new Error(getApiErrorMessage(payload, "Unable to verify payment."));
          }
          if (!active) return;

          const verifiedEntitlements = payload.data?.entitlements ?? payload.entitlements;
          if (verifiedEntitlements) {
            setEntitlements(verifiedEntitlements);
          }

          const refreshRes = await fetch("/api/v1/billing/subscription");
          if (refreshRes.ok && active) {
            const subData = (await refreshRes.json()) as {
              data?: {
                entitlements?: ResolvedUserEntitlements;
                subscription?: SerializedSubscription | null;
                invoices?: SerializedInvoice[];
              };
              entitlements?: ResolvedUserEntitlements;
              subscription?: SerializedSubscription | null;
              invoices?: SerializedInvoice[];
            };
            const refreshedEnt = subData.data?.entitlements ?? subData.entitlements;
            const refreshedSub =
              subData.data?.subscription !== undefined
                ? subData.data.subscription
                : subData.subscription;
            const refreshedInv = subData.data?.invoices ?? subData.invoices;
            if (refreshedEnt) setEntitlements(refreshedEnt);
            if (refreshedSub !== undefined) setSubscription(refreshedSub);
            if (refreshedInv) setInvoices(refreshedInv);
          }

          pushToast({
            kind: "success",
            title: "Payment verified",
            description: "Your Interlink subscription and invoice have been updated.",
          });
          router.replace("/membership");
        })
        .catch((err) => {
          if (!active) return;
          pushToast({
            kind: "error",
            title: "Verification failed",
            description: err instanceof Error ? err.message : "Could not verify payment.",
          });
        })
        .finally(() => {
          if (active) setVerifyingCallback(false);
        });

      return () => {
        active = false;
      };
    }
  }, [searchParams, user, pushToast, router]);

  async function startPlanCheckout(planSlug: "plus" | "pro") {
    if (!user) {
      router.push(`/sign-in?redirect=/membership`);
      return;
    }

    setLoadingPlan(planSlug);
    try {
      const res = await fetch("/api/v1/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planSlug,
          billingInterval,
          provider: paymentProvider,
          displayCurrency,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        data?: { checkoutUrl?: string };
        error?: string | { message?: string };
        checkoutUrl?: string;
      };
      const checkoutUrl = payload.data?.checkoutUrl ?? payload.checkoutUrl;

      if (!res.ok || !checkoutUrl) {
        pushToast({
          kind: "error",
          title: "Checkout unavailable",
          description: getApiErrorMessage(
            payload,
            "Payment provider checkout could not be initialized. Verify server payment keys.",
          ),
        });
        return;
      }

      window.location.href = checkoutUrl;
    } catch {
      pushToast({
        kind: "error",
        title: "Network error",
        description: "Could not reach billing service.",
      });
    } finally {
      setLoadingPlan(null);
    }
  }

  async function manageSubscription(
    action: "cancel" | "resume" | "upgrade" | "downgrade",
    targetPlanSlug?: MembershipTier,
  ) {
    setManagingAction(`${action}:${targetPlanSlug ?? ""}`);
    try {
      const res = await fetch("/api/v1/billing/subscription", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(targetPlanSlug ? { targetPlanSlug } : {}),
          billingInterval,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        data?: {
          subscription?: SerializedSubscription | null;
          entitlements?: ResolvedUserEntitlements;
        };
        error?: string | { message?: string };
        subscription?: SerializedSubscription | null;
        entitlements?: ResolvedUserEntitlements;
      };

      if (!res.ok) {
        pushToast({
          kind: "error",
          title: "Subscription update failed",
          description: getApiErrorMessage(payload, "Unable to update your subscription."),
        });
        return;
      }

      const nextSub =
        payload.data?.subscription !== undefined
          ? payload.data.subscription
          : payload.subscription;
      const nextEnt = payload.data?.entitlements ?? payload.entitlements;
      if (nextSub !== undefined) setSubscription(nextSub);
      if (nextEnt) setEntitlements(nextEnt);

      pushToast({
        kind: "success",
        title:
          action === "cancel"
            ? "Cancellation scheduled"
            : action === "resume"
              ? "Auto-renewal resumed"
              : "Plan updated",
        description:
          action === "cancel"
            ? "Your paid benefits remain active until the end of your current billing period."
            : "Your subscription state has been updated.",
      });
    } catch {
      pushToast({ kind: "error", title: "Could not update subscription." });
    } finally {
      setManagingAction(null);
    }
  }

  async function submitOrgInquiry(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingOrg(true);
    try {
      const res = await fetch("/api/v1/organisations/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: orgName.trim(),
          fullName: orgContactName.trim() || orgName.trim(),
          contactEmail: contactEmail.trim(),
          teamSize: Math.max(5, Number(seatCount) || 25),
          notes: orgNotes.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string | { message?: string };
      };
      if (!res.ok) {
        pushToast({
          kind: "error",
          title: "Could not submit request",
          description: getApiErrorMessage(payload, "Please check the fields and try again."),
        });
        return;
      }

      pushToast({
        kind: "success",
        title: "Organisation inquiry submitted",
        description: "Our enterprise team will prepare a custom programme proposal.",
      });
      setOrgModalOpen(false);
      setOrgName("");
      setOrgNotes("");
    } catch {
      pushToast({ kind: "error", title: "Network error submitting inquiry." });
    } finally {
      setSubmittingOrg(false);
    }
  }

  const activeTier = entitlements?.effectivePlanSlug ?? "free";
  const hasAnyProvider = providers.stripe || providers.paystack;

  return (
    <>
      <div className="space-y-8">
        {verifyingCallback && (
          <Card className="border-interlink-forest/30 bg-interlink-sage/30">
            <div className="flex items-center gap-3 text-sm font-medium text-interlink-ink">
              <RefreshCw className="h-4 w-4 animate-spin text-interlink-forest" />
              Verifying your payment directly with the payment provider...
            </div>
          </Card>
        )}

        {/* Active Subscription / Entitlement Summary */}
        {user && entitlements && (
          <Card className="border-interlink-forest/20 bg-interlink-surface">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.14em] text-interlink-forest">
                    Your Current Plan
                  </span>
                  <Badge tone="forest">{entitlements.effectivePlanName}</Badge>
                  <Badge
                    tone={
                      SUBSCRIPTION_STATUS_TONE[entitlements.subscriptionStatus] ?? "neutral"
                    }
                  >
                    {entitlements.subscriptionStatus.replace("_", " ")}
                  </Badge>
                  {entitlements.organisation?.name && (
                    <Badge tone="info">{entitlements.organisation.name}</Badge>
                  )}
                </div>

                <p className="mt-2 text-sm text-interlink-muted">
                  Commission rate:{" "}
                  <strong className="text-interlink-ink">
                    {entitlements.commissionPercent}%
                  </strong>{" "}
                  on paid mentorship ({100 - entitlements.commissionPercent}% mentor payout) •
                  Free mentorship stays 0%.
                  {subscription?.currentPeriodEnd && (
                    <>
                      {" "}
                      •{" "}
                      {subscription.cancelAtPeriodEnd
                        ? `Access preserved until ${formatDateTime(subscription.currentPeriodEnd)}`
                        : `Renews ${formatDateTime(subscription.currentPeriodEnd)}`}
                    </>
                  )}
                </p>

                {entitlements.subscriptionStatus === "past_due" && (
                  <div className="mt-2 flex items-center gap-2 text-xs font-medium text-rose-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    A recent renewal payment failed. Please update your payment or complete
                    checkout to restore paid access.
                  </div>
                )}
              </div>

              {subscription && subscription.planSlug !== "free" && (
                <div className="flex flex-wrap gap-2">
                  {subscription.cancelAtPeriodEnd ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={managingAction === "resume:"}
                      onClick={() => manageSubscription("resume")}
                    >
                      Resume Auto-Renewal
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={managingAction === "cancel:"}
                      onClick={() => manageSubscription("cancel")}
                    >
                      Cancel at Period End
                    </Button>
                  )}
                  {activeTier === "plus" && (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={managingAction === "upgrade:pro"}
                      onClick={() => startPlanCheckout("pro")}
                    >
                      Upgrade to Pro
                    </Button>
                  )}
                  {activeTier === "pro" && !subscription.cancelAtPeriodEnd && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={managingAction === "downgrade:plus"}
                      onClick={() => manageSubscription("downgrade", "plus")}
                    >
                      Switch to Plus
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Controls: Billing Interval, Display Currency, Checkout Gateway */}
        <Card className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-interlink-muted">
              Billing Cycle
            </span>
            <div className="inline-flex rounded-full border border-interlink-border bg-interlink-app-bg p-1">
              <button
                type="button"
                onClick={() => setBillingInterval("month")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                  billingInterval === "month"
                    ? "bg-interlink-forest text-white"
                    : "text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingInterval("year")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                  billingInterval === "year"
                    ? "bg-interlink-forest text-white"
                    : "text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                Annual (2 months free)
              </button>
            </div>
          </div>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-interlink-muted whitespace-nowrap">
                <Globe className="h-3.5 w-3.5 text-interlink-forest" aria-hidden="true" />
                Currency
              </span>
              <Select
                id="membership-currency"
                aria-label="Display currency"
                size="sm"
                className="sm:w-[138px]"
                value={displayCurrency}
                onValueChange={(val) => setDisplayCurrency(val as SupportedDisplayCurrency)}
                options={SUPPORTED_DISPLAY_CURRENCIES.map((cur) => ({
                  value: cur,
                  label: CURRENCY_LABELS[cur] ?? cur,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-interlink-muted whitespace-nowrap">
                <CreditCard className="h-3.5 w-3.5 text-interlink-forest" aria-hidden="true" />
                Payment Method
              </span>
              <Select
                id="membership-payment-method"
                aria-label="Payment method"
                size="sm"
                className="sm:w-[245px]"
                value={paymentProvider}
                onValueChange={(val) => setPaymentProvider(val as "stripe" | "paystack")}
                options={[
                  {
                    value: "stripe",
                    label: `Stripe (USD / Cards)${providers.stripe ? "" : " · Offline"}`,
                  },
                  {
                    value: "paystack",
                    label: `Paystack (Local Currencies)${providers.paystack ? "" : " · Offline"}`,
                  },
                ]}
              />
            </div>
          </div>
        </Card>

        {!hasAnyProvider && (
          <Card className="border-amber-500/30 bg-amber-500/5">
            <div className="flex items-start gap-3 text-xs leading-relaxed text-interlink-muted">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <p>
                Live payment gateway credentials (<code className="font-mono">STRIPE_SECRET_KEY</code>{" "}
                or <code className="font-mono">PAYSTACK_SECRET_KEY</code>) are not configured in this
                environment yet. Paid plan checkout fails closed until keys are supplied — no mock
                activations are permitted.
              </p>
            </div>
          </Card>
        )}

        {/* 4 Plan Cards */}
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => {
            const style = PLAN_STYLE_BY_SLUG[plan.slug] ?? PLAN_STYLE_BY_SLUG.free;
            const isCurrent = user ? activeTier === plan.slug : false;
            const priceCents =
              billingInterval === "year" ? plan.annualPriceCents : plan.monthlyPriceCents;
            const dualPrice = formatDualCurrencyFromUsdCents(priceCents, displayCurrency);

            return (
              <Card
                key={plan.slug}
                className={`flex flex-col justify-between ${style.accentClass}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={isCurrent ? "forest" : style.badgeTone}>
                      {isCurrent ? "Active Plan" : style.tag}
                    </Badge>
                    <span className="text-[11px] font-medium text-interlink-muted">
                      {Math.round(plan.commissionBps / 100)}% fee
                    </span>
                  </div>

                  <h2 className="mt-4 font-display text-2xl font-normal text-interlink-ink">
                    {plan.name}
                  </h2>

                  <div className="mt-2">
                    {plan.isCustomPricing ? (
                      <p className="font-display text-3xl font-light text-interlink-ink">
                        Custom
                      </p>
                    ) : (
                      <div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-display text-3xl font-light text-interlink-ink">
                            {dualPrice.primary}
                          </span>
                          {priceCents > 0 && (
                            <span className="text-xs text-interlink-muted">
                              /{billingInterval === "year" ? "year" : "month"}
                            </span>
                          )}
                        </div>
                        {dualPrice.localApprox && priceCents > 0 && (
                          <p className="mt-0.5 text-xs text-interlink-muted">
                            {dualPrice.localApprox}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-interlink-muted">
                    {plan.description}
                  </p>

                  <ul className="mt-5 space-y-2.5">
                    {plan.features.map((feature) => (
                      <li
                        key={feature}
                        className="flex items-start gap-2.5 text-xs leading-snug text-interlink-ink"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-interlink-forest" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 border-t border-interlink-border pt-4">
                  {plan.slug === "free" && (
                    <Button
                      variant={isCurrent ? "secondary" : "outline"}
                      className="w-full"
                      disabled={isCurrent}
                      onClick={() => {
                        if (!user) {
                          router.push("/sign-in?mode=signup");
                        } else if (subscription && subscription.planSlug !== "free") {
                          void manageSubscription("cancel");
                        }
                      }}
                    >
                      {isCurrent
                        ? "Current Plan"
                        : user
                          ? "Downgrade at Period End"
                          : "Start Free"}
                    </Button>
                  )}

                  {(plan.slug === "plus" || plan.slug === "pro") && (
                    <Button
                      variant={isCurrent ? "secondary" : "primary"}
                      className="w-full"
                      disabled={isCurrent && !subscription?.cancelAtPeriodEnd}
                      loading={loadingPlan === plan.slug}
                      onClick={() => startPlanCheckout(plan.slug as "plus" | "pro")}
                    >
                      {isCurrent && !subscription?.cancelAtPeriodEnd
                        ? "Current Plan"
                        : subscription?.cancelAtPeriodEnd && isCurrent
                          ? `Renew ${plan.name}`
                          : `Subscribe (${plan.name})`}
                    </Button>
                  )}

                  {plan.slug === "organisation" && (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setOrgModalOpen(true)}
                    >
                      <Building2 className="mr-1.5 h-3.5 w-3.5" />
                      Request Organisation Plan
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        {/* Hybrid Monetisation Principles */}
        <Card className="border-interlink-forest/20 bg-interlink-sage/20">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-interlink-forest" />
              <div>
                <h3 className="font-display text-base font-semibold text-interlink-ink">
                  Mentors Earn Without Subscribing to Pro
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-interlink-muted">
                  Free mentorship stays 0% commission forever. Mentors on the Basic plan earn 85% on
                  paid 1-on-1 sessions, monthly packages, group mentorship, and cohorts (15% fee),
                  while Pro and Organisation mentors keep 88% (12% fee).
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-interlink-forest" />
              <div>
                <h3 className="font-display text-base font-semibold text-interlink-ink">
                  Verified Global Settlement &amp; Dual-Role Accounts
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-interlink-muted">
                  Every account supports both mentor and mentee workflows seamlessly. All
                  subscriptions, paid bookings, and cohort enrollments require verified Stripe or
                  Paystack settlement and issue itemised invoices automatically.
                </p>
              </div>
            </div>
          </div>
        </Card>

        {/* Billing Invoices Table */}
        {user && (
          <Card>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-interlink-forest" />
                <h3 className="font-display text-lg font-semibold text-interlink-ink">
                  Billing &amp; Payment Invoices
                </h3>
              </div>
              <Link
                href="/profile"
                className="text-xs font-semibold text-interlink-forest hover:underline"
              >
                Manage Payouts &amp; Settings →
              </Link>
            </div>

            {invoices.length === 0 ? (
              <p className="mt-3 text-sm text-interlink-muted">
                No subscription or marketplace invoices recorded yet.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-interlink-border text-interlink-muted">
                      <th className="py-2 pr-4 font-semibold">Invoice</th>
                      <th className="py-2 pr-4 font-semibold">Description</th>
                      <th className="py-2 pr-4 font-semibold">Amount</th>
                      <th className="py-2 pr-4 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-interlink-border/60">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 pr-4 font-mono font-medium text-interlink-ink">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2.5 pr-4 text-interlink-ink">{inv.description}</td>
                        <td className="py-2.5 pr-4 font-semibold text-interlink-ink">
                          {formatCurrencyFromCents(inv.amountCents, inv.currency)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <Badge
                            tone={
                              inv.status === "paid"
                                ? "forest"
                                : inv.status === "refunded"
                                  ? "gold"
                                  : "danger"
                            }
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-interlink-muted">
                          {formatDateTime(inv.issuedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Organisation Inquiry Modal */}
      <Modal
        open={orgModalOpen}
        onClose={() => setOrgModalOpen(false)}
        title="Interlink for Organisations"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={submitOrgInquiry} className="space-y-4 px-8 py-6">
          <p className="text-xs leading-relaxed text-interlink-muted">
            Tell us about your company, university, or accelerator programme. We configure private
            mentorship communities, structured cohorts, and administrative reporting.
          </p>
          <Input
            label="Organisation Name"
            placeholder="e.g., Horizon Engineering Academy"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            required
          />
          <Input
            label="Your Name"
            placeholder="e.g., Ada Lovelace"
            value={orgContactName}
            onChange={(e) => setOrgContactName(e.target.value)}
            required
          />
          <Input
            label="Work or Programme Contact Email"
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            required
          />
          <Input
            label="Estimated Seats (Mentors + Mentees)"
            type="number"
            min={5}
            value={seatCount}
            onChange={(e) => setSeatCount(e.target.value)}
            required
          />
          <Textarea
            label="Programme Goals & Reporting Needs (Optional)"
            placeholder="Employee onboarding mentorship, alumni cohorts, tracking..."
            value={orgNotes}
            onChange={(e) => setOrgNotes(e.target.value)}
            rows={3}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOrgModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submittingOrg}>
              Submit Organisation Request
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
