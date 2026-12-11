"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ADMIN_ROLES,
  type MembershipTier,
  type ResolvedUserEntitlements,
  type SessionUser,
} from "@interlink/types";
import { formatCurrencyFromCents, formatDate } from "@interlink/utils";
import {
  Bell,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Landmark,
  LogOut,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Target,
  UserX,
  Wallet,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorAlert } from "@/components/ui/Feedback";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { resetClientSessionAndNavigate } from "@/features/auth/ui/SessionSyncGuard";
import { PushNotificationsManager } from "@/features/notifications/ui/PushNotificationsManager";
import { purgeServiceWorkerAuthCache } from "@/features/pwa/ServiceWorkerRegister";
import { isInstalledPWA, useNavigationMode } from "@/features/pwa/useNavigationMode";

const TIER_META: Record<MembershipTier, { label: string; price: string; summary: string }> = {
  free: {
    label: "Basic — Free",
    price: "$0/month",
    summary: "Core networking, free mentorship (0% fee), paid bookings at 15% commission.",
  },
  plus: {
    label: "Interlink Plus",
    price: "$4.99/month",
    summary: "Advanced mentor matching, priority requests, career roadmaps, and workshops.",
  },
  pro: {
    label: "Interlink Pro",
    price: "$9.99/month",
    summary: "Featured mentor eligibility, paid cohorts, analytics, and reduced 12% commission.",
  },
  organisation: {
    label: "Organisations",
    price: "Custom Plan",
    summary: "Private communities, cohort management, employee mentorship, and reporting.",
  },
};

interface PayoutAccountSummary {
  provider: string;
  currency: string;
  accountHolderName: string;
  bankName?: string | null;
  accountNumberLast4?: string | null;
  bankCode?: string | null;
  recipientCode?: string | null;
  stripeAccountId?: string | null;
  payoutEnabled: boolean;
}

interface PayoutSummaryRow {
  id: string;
  currency: string;
  netPayoutCents: number;
  status: string;
  createdAt: string;
}

export function ProfileSettingsPanel({
  user,
  blockedUsers,
  unreadNotifications = 0,
  membershipTier = "free",
  entitlements = null,
  onOpenAvailability,
}: {
  user: SessionUser;
  blockedUsers: Array<{ blockedUserId: string; firstName: string; lastName: string }>;
  unreadNotifications?: number;
  membershipTier?: MembershipTier;
  entitlements?: ResolvedUserEntitlements | null;
  onOpenAvailability?: () => void;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { theme, setTheme } = useTheme();
  const { isStandalone } = useNavigationMode();

  const isAdmin = user.roles.some((r) => ADMIN_ROLES.includes(r));
  const isMentor = user.roles.includes("mentor") && !isAdmin;
  const adminDashboardUrl = process.env.NEXT_PUBLIC_ADMIN_URL || "http://localhost:3001";

  const [accountEditOpen, setAccountEditOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);

  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [username, setUsername] = useState(user.username ?? "");
  const [blockedList, setBlockedList] = useState(blockedUsers);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);

  const [payoutAccount, setPayoutAccount] = useState<PayoutAccountSummary | null>(null);
  const [payouts, setPayouts] = useState<PayoutSummaryRow[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<{
    availableToPayoutCents: number;
    paidOutCents: number;
    pendingCheckoutCents: number;
    currency: string;
  } | null>(null);
  const [payoutProvider, setPayoutProvider] = useState<
    "stripe_connect" | "paystack_transfer" | "bank_transfer"
  >("stripe_connect");
  const [payoutCurrency, setPayoutCurrency] = useState("USD");
  const [accountHolderName, setAccountHolderName] = useState(`${user.firstName} ${user.lastName}`.trim());
  const [bankName, setBankName] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [stripeAccountId, setStripeAccountId] = useState("");
  const [savingPayout, setSavingPayout] = useState(false);

  useEffect(() => {
    if (!payoutOpen) return;
    let active = true;
    fetch("/api/v1/billing/payout-account")
      .then((r) => (r.ok ? r.json() : null))
      .then((resJson) => {
        if (!active || !resJson?.data) return;
        const acc = resJson.data.payoutAccount as PayoutAccountSummary | null | undefined;
        if (acc) {
          setPayoutAccount(acc);
          setPayoutProvider(
            acc.provider as "stripe_connect" | "paystack_transfer" | "bank_transfer",
          );
          setPayoutCurrency(acc.currency);
          setAccountHolderName(acc.accountHolderName);
          setBankName(acc.bankName ?? "");
          setBankCode(acc.bankCode ?? "");
          setStripeAccountId(acc.stripeAccountId ?? "");
        }
        if (Array.isArray(resJson.data.payouts)) {
          setPayouts(resJson.data.payouts as PayoutSummaryRow[]);
        }
        if (resJson.data.ledgerSummary) {
          const ls = resJson.data.ledgerSummary;
          setLedgerSummary({
            availableToPayoutCents: ls.availableCents ?? 0,
            paidOutCents: ls.paidOutCents ?? 0,
            pendingCheckoutCents: ls.pendingCents ?? 0,
            currency: acc?.currency ?? "USD",
          });
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [payoutOpen]);

  async function savePayoutDestination(e: React.FormEvent) {
    e.preventDefault();
    setSavingPayout(true);
    try {
      const res = await fetch("/api/v1/billing/payout-account", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: payoutProvider,
          currency: payoutCurrency.toUpperCase(),
          accountHolderName: accountHolderName.trim(),
          bankName: bankName.trim() || null,
          bankCode: bankCode.trim() || null,
          accountNumber: accountNumber.trim() || null,
          stripeAccountId: stripeAccountId.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: { payoutAccount?: PayoutAccountSummary };
        error?: { message?: string } | string;
      };
      if (!res.ok) {
        const msg =
          typeof json.error === "string"
            ? json.error
            : json.error?.message ?? "Unable to save payout details";
        pushToast({ kind: "error", title: msg });
        return;
      }
      if (json.data?.payoutAccount) setPayoutAccount(json.data.payoutAccount);
      pushToast({ kind: "success", title: "Payout destination saved" });
    } finally {
      setSavingPayout(false);
    }
  }

  const tierInfo = TIER_META[membershipTier] ?? TIER_META.free;

  const updateLinks: Array<{
    label: string;
    description: string;
    href?: string;
    onClick?: () => void;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      label: "Notifications",
      description: "Activity alerts, likes, comments & updates",
      href: "/notifications",
      icon: Bell,
      badge: unreadNotifications,
    },
    ...(isAdmin
      ? [
          {
            label: "Admin Dashboard",
            description: "Revenue, plans, orgs, payouts & governance",
            href: adminDashboardUrl,
            icon: ShieldCheck,
          },
        ]
      : []),
    {
      label: "Sessions",
      description: "Upcoming & past mentorship calls",
      href: "/sessions",
      icon: Calendar,
    },
    ...(isMentor
      ? [
          {
            label: "Availability & Capacity",
            description: "Weekly hours & mentee limits",
            onClick: onOpenAvailability,
            icon: Clock,
          },
        ]
      : !isAdmin
        ? [
            {
              label: "Goals & Progress",
              description: "Track milestones & career targets",
              href: "/goals",
              icon: Target,
            },
          ]
        : []),
    {
      label: "Learning Resources",
      description: "Career tracks & curated articles",
      href: "/learn",
      icon: BookOpen,
    },
    {
      label: "Growth Streaks & Reminders",
      description: "Daily & weekly streaks, milestones, and timezone settings",
      href: "/streaks?tab=settings",
      icon: Flame,
    },
  ];

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/v1/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          username: username.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Unable to save account details.");
        return;
      }
      pushToast({ kind: "success", title: "Account details updated" });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function resendVerification() {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resend: true }),
      });
      const json = (await res.json()) as { data?: { devVerificationUrl?: string } };
      if (res.ok) {
        pushToast({ kind: "success", title: "Verification link generated" });
        if (json.data?.devVerificationUrl) {
          setDevVerifyUrl(json.data.devVerificationUrl);
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function unblock(blockedUserId: string) {
    const previous = blockedList;
    setBlockedList((prev) => prev.filter((b) => b.blockedUserId !== blockedUserId));
    pushToast({ kind: "info", title: "User unblocked" });

    try {
      const res = await fetch(`/api/v1/blocks?blockedUserId=${blockedUserId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setBlockedList(previous);
      pushToast({ kind: "error", title: "Unable to unblock user" });
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    }).catch(() => undefined);
    resetClientSessionAndNavigate(isStandalone || isInstalledPWA() ? "/sign-in" : "/");
  }

  async function deactivateAccount() {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/users/me", { method: "DELETE" });
      if (res.ok) {
        pushToast({ kind: "info", title: "Your account has been deactivated" });
        if (isInstalledPWA()) {
          purgeServiceWorkerAuthCache();
          router.replace("/sign-in");
          router.refresh();
          return;
        }
        router.push("/");
        router.refresh();
      }
    } finally {
      setSaving(false);
      setDeactivateOpen(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Category 1: Membership, Monetisation & Payouts */}
      <section aria-labelledby="cat-membership" className="space-y-3">
        <p
          id="cat-membership"
          className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-interlink-muted"
        >
          Plan, Billing &amp; Earnings
        </p>
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-interlink-gold/15 text-interlink-gold">
                <Crown className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-interlink-ink">{tierInfo.label}</p>
                  <Badge tone={membershipTier === "free" ? "neutral" : "gold"}>
                    {tierInfo.price}
                  </Badge>
                  {entitlements && entitlements.effectivePlanSlug !== "free" && (
                    <Badge tone="forest">
                      {entitlements.subscriptionStatus.replace("_", " ")}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-interlink-muted">
                  {tierInfo.summary}
                  {entitlements
                    ? ` · Platform fee: ${entitlements.commissionPercent}%`
                    : ""}
                </p>
              </div>
            </div>
            <Link
              href="/membership"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-interlink-border bg-interlink-surface px-4 text-xs font-semibold text-interlink-ink transition-colors hover:border-interlink-forest hover:text-interlink-forest"
            >
              Manage Plan &amp; Invoices
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </Card>

        {!isAdmin && (
          <Card className="overflow-hidden p-0">
            <button
              type="button"
              onClick={() => setPayoutOpen((prev) => !prev)}
              aria-expanded={payoutOpen}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-interlink-app-bg/40"
            >
              <div className="flex items-center gap-2.5">
                <Wallet className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-interlink-ink">
                    Mentor Earnings &amp; Payout Destination
                  </p>
                  <p className="text-[11px] text-interlink-muted">
                    Configure Stripe Connect, Paystack, or bank details &amp; review earnings
                  </p>
                </div>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-interlink-muted transition-transform ${
                  payoutOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {payoutOpen && (
              <div className="space-y-4 border-t border-interlink-border/60 bg-interlink-app-bg/25 p-4">
                {ledgerSummary && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-interlink-border bg-interlink-surface p-3">
                      <p className="text-[11px] text-interlink-muted">Available to Pay Out</p>
                      <p className="mt-1 text-base font-semibold text-interlink-forest">
                        {formatCurrencyFromCents(ledgerSummary.availableToPayoutCents, "USD")}
                      </p>
                    </div>
                    <div className="rounded-xl border border-interlink-border bg-interlink-surface p-3">
                      <p className="text-[11px] text-interlink-muted">Paid Out</p>
                      <p className="mt-1 text-base font-semibold text-interlink-ink">
                        {formatCurrencyFromCents(ledgerSummary.paidOutCents, "USD")}
                      </p>
                    </div>
                    <div className="rounded-xl border border-interlink-border bg-interlink-surface p-3">
                      <p className="text-[11px] text-interlink-muted">Awaiting Checkout</p>
                      <p className="mt-1 text-base font-semibold text-interlink-ink">
                        {formatCurrencyFromCents(ledgerSummary.pendingCheckoutCents, "USD")}
                      </p>
                    </div>
                  </div>
                )}

                <form onSubmit={savePayoutDestination} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-interlink-ink">
                      <Landmark className="h-3.5 w-3.5 text-interlink-forest" />
                      Payout Account Setup
                    </p>
                    {payoutAccount && (
                      <Badge tone={payoutAccount.payoutEnabled ? "forest" : "gold"}>
                        {payoutAccount.payoutEnabled ? "payout ready" : "saved (incomplete)"}
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-xs font-medium text-interlink-muted">
                      Rail
                      <select
                        value={payoutProvider}
                        onChange={(e) =>
                          setPayoutProvider(
                            e.target.value as
                              | "stripe_connect"
                              | "paystack_transfer"
                              | "bank_transfer",
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-surface px-3 py-2 text-xs text-interlink-ink"
                      >
                        <option value="stripe_connect">Stripe Connect</option>
                        <option value="paystack_transfer">Paystack Transfer</option>
                        <option value="bank_transfer">Direct Bank Transfer</option>
                      </select>
                    </label>
                    <Input
                      label="Currency"
                      maxLength={3}
                      value={payoutCurrency}
                      onChange={(e) => setPayoutCurrency(e.target.value.toUpperCase())}
                      required
                    />
                    <Input
                      label="Account Holder / Beneficiary"
                      value={accountHolderName}
                      onChange={(e) => setAccountHolderName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label="Stripe Connect Account ID (if Stripe)"
                      placeholder="acct_..."
                      value={stripeAccountId}
                      onChange={(e) => setStripeAccountId(e.target.value)}
                    />
                    <Input
                      label="Bank Code (for Paystack/Bank)"
                      placeholder="e.g., 058"
                      value={bankCode}
                      onChange={(e) => setBankCode(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label="Bank Name (optional)"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                    />
                    <Input
                      label="Account Number (last 4 digits stored)"
                      placeholder="e.g., 0123456789"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                    />
                  </div>

                  <Button type="submit" size="sm" loading={savingPayout}>
                    Save Payout Destination
                  </Button>
                </form>

                {payouts.length > 0 && (
                  <div className="space-y-1.5 border-t border-interlink-border/60 pt-3">
                    <p className="text-[11px] font-semibold text-interlink-muted">
                      Recent Payout Disbursements
                    </p>
                    {payouts.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-xl border border-interlink-border bg-interlink-surface px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-interlink-ink">
                          {formatCurrencyFromCents(p.netPayoutCents, p.currency)}
                        </span>
                        <Badge tone={p.status === "paid" ? "forest" : p.status === "failed" ? "danger" : "gold"}>
                          {p.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </section>

      {/* Category 2: Updates & Workspace Shortcuts */}
      <section aria-labelledby="cat-updates">
        <p
          id="cat-updates"
          className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-interlink-muted"
        >
          Updates &amp; Workspace
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {updateLinks.map((item) => {
            const Icon = item.icon;
            const inner = (
              <>
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-interlink-forest/10 text-interlink-forest">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-interlink-ink">
                      {item.label}
                    </p>
                    <p className="truncate text-[11px] text-interlink-muted">
                      {item.description}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-interlink-forest px-1.5 text-[11px] font-bold text-white">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-interlink-muted" aria-hidden="true" />
                </div>
              </>
            );

            const className =
              "flex w-full items-center justify-between gap-3 rounded-2xl bg-interlink-surface px-4 py-3 text-left shadow-subtle transition-all hover:bg-interlink-app-bg/70 hover:shadow-card";

            return item.href ? (
              <Link key={item.label} href={item.href} className={className}>
                {inner}
              </Link>
            ) : (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={className}
              >
                {inner}
              </button>
            );
          })}
        </div>
      </section>

      {/* Category 3: Account & Appearance */}
      <section aria-labelledby="cat-account-appearance" className="space-y-3">
        <p
          id="cat-account-appearance"
          className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-interlink-muted"
        >
          Account &amp; Appearance
        </p>

        <Card className="divide-y divide-interlink-border/60 overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
              )}
              <div>
                <p className="text-sm font-semibold text-interlink-ink">Appearance</p>
                <p className="text-[11px] text-interlink-muted">
                  Switch between light and dark theme
                </p>
              </div>
            </div>
            <div className="inline-flex rounded-full border border-interlink-border bg-interlink-app-bg p-0.5">
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                  theme === "light"
                    ? "bg-interlink-forest text-white"
                    : "text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                  theme === "dark"
                    ? "bg-interlink-forest text-white"
                    : "text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                Dark
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div>
              <p className="text-sm font-semibold text-interlink-ink">Email Verification</p>
              <p className="text-[11px] text-interlink-muted">
                {user.emailVerifiedAt
                  ? `Verified on ${formatDate(user.emailVerifiedAt)}`
                  : "Verify your email to unlock full workspace alerts."}
              </p>
            </div>
            {user.emailVerifiedAt ? (
              <Badge tone="success">Verified</Badge>
            ) : (
              <Button variant="outline" size="sm" onClick={resendVerification} loading={saving}>
                Send Link
              </Button>
            )}
          </div>

          {devVerifyUrl && (
            <div className="bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              <Link href={devVerifyUrl} className="font-semibold text-interlink-forest underline">
                Click here to verify email now &rarr;
              </Link>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => setAccountEditOpen((prev) => !prev)}
              aria-expanded={accountEditOpen}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-interlink-app-bg/40"
            >
              <div>
                <p className="text-sm font-semibold text-interlink-ink">Account Identity</p>
                <p className="text-[11px] text-interlink-muted">
                  Update your name, email status, and sign-in username
                </p>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-interlink-muted transition-transform ${
                  accountEditOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {accountEditOpen && (
              <div className="border-t border-interlink-border/60 bg-interlink-app-bg/25 p-4">
                {error && (
                  <div className="mb-3">
                    <ErrorAlert message={error} />
                  </div>
                )}
                <form onSubmit={saveAccount} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label="First Name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      required
                    />
                    <Input
                      label="Last Name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input label="Email Address" value={user.email} disabled />
                    <Input
                      label="Username (optional)"
                      placeholder="e.g., ada.mentor"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </div>
                  <Button type="submit" size="sm" loading={saving}>
                    Save Account Details
                  </Button>
                </form>
              </div>
            )}
          </div>
        </Card>
      </section>

      {/* Category 4: Notifications & Devices */}
      <section aria-labelledby="cat-notifications">
        <p
          id="cat-notifications"
          className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-interlink-muted"
        >
          Notifications &amp; Devices
        </p>
        <PushNotificationsManager compact />
      </section>

      {/* Category 5: Privacy & Session */}
      <section aria-labelledby="cat-privacy-session" className="space-y-3">
        <p
          id="cat-privacy-session"
          className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-interlink-muted"
        >
          Privacy &amp; Session
        </p>

        <Card className="divide-y divide-interlink-border/60 overflow-hidden p-0">
          <div>
            <button
              type="button"
              onClick={() => setBlockedOpen((prev) => !prev)}
              aria-expanded={blockedOpen}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-interlink-app-bg/40"
            >
              <div className="flex items-center gap-2.5">
                <UserX className="h-4 w-4 text-interlink-muted" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-interlink-ink">
                    Blocked Users ({blockedList.length})
                  </p>
                  <p className="text-[11px] text-interlink-muted">
                    Manage members you have blocked
                  </p>
                </div>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-interlink-muted transition-transform ${
                  blockedOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {blockedOpen && (
              <div className="border-t border-interlink-border/60 bg-interlink-app-bg/25 p-4">
                {blockedList.length === 0 ? (
                  <p className="text-xs text-interlink-muted">
                    You have not blocked any users.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {blockedList.map((b) => (
                      <li
                        key={b.blockedUserId}
                        className="flex items-center justify-between rounded-xl border border-interlink-border bg-interlink-surface px-3.5 py-2 text-xs"
                      >
                        <span className="font-medium text-interlink-ink">
                          {b.firstName} {b.lastName}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => unblock(b.blockedUserId)}
                        >
                          Unblock
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-4 w-4 text-red-600" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Deactivate Account
                </p>
                <p className="text-[11px] text-interlink-muted">
                  Signs you out and hides your profile from discovery
                </p>
              </div>
            </div>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setDeactivateOpen(true)}
            >
              Deactivate
            </Button>
          </div>
        </Card>

        <Button
          type="button"
          variant="outline"
          onClick={handleSignOut}
          loading={signingOut}
          className="w-full rounded-2xl border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </Button>
      </section>

      <ConfirmDialog
        open={deactivateOpen}
        onClose={() => setDeactivateOpen(false)}
        onConfirm={deactivateAccount}
        title="Deactivate your Interlink account?"
        description="Your profile will no longer be visible and all active sessions will be signed out."
        confirmLabel="Deactivate Account"
        destructive
        loading={saving}
      />
    </div>
  );
}
