"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrencyFromCents, formatDateTime } from "@interlink/utils";
import {
  MEMBERSHIP_TIERS,
  SUBSCRIPTION_STATUSES,
  type MembershipTier,
  type SubscriptionPlanDefinition,
  type SubscriptionStatus,
} from "@interlink/types";
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  CreditCard,
  DollarSign,
  Landmark,
  LogOut,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import type { AdminSessionUser } from "@/lib/auth";

type OverviewData = Awaited<ReturnType<typeof import("@/lib/admin-data").loadAdminOverviewData>>;

type AdminTab =
  | "analytics"
  | "plans"
  | "users"
  | "organisations"
  | "transactions"
  | "payouts"
  | "moderation";

export function AdminDashboardClient({
  adminUser,
  initialData,
  webAppUrl,
}: {
  adminUser: AdminSessionUser;
  initialData: OverviewData;
  webAppUrl: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<OverviewData>(initialData);
  const [activeTab, setActiveTab] = useState<AdminTab>("analytics");
  const [darkMode, setDarkMode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Plans editing state
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlanDefinition | null>(null);
  const [planMonthlyUsd, setPlanMonthlyUsd] = useState("");
  const [planAnnualUsd, setPlanAnnualUsd] = useState("");
  const [planCommissionPct, setPlanCommissionPct] = useState("");
  const [planDescription, setPlanDescription] = useState("");
  const [planFeaturesText, setPlanFeaturesText] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);

  // Users / Subscriptions search
  const [userSearch, setUserSearch] = useState("");

  // Organisations form + member assign
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgEmail, setNewOrgEmail] = useState("");
  const [newOrgPriceUsd, setNewOrgPriceUsd] = useState("2400");
  const [newOrgSeats, setNewOrgSeats] = useState("50");
  const [newOrgNotes, setNewOrgNotes] = useState("");
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [memberEmailByOrg, setMemberEmailByOrg] = useState<Record<string, string>>({});

  // Refund dialog state
  const [refundTxId, setRefundTxId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [processingRefund, setProcessingRefund] = useState(false);

  // Category creation
  const [newCategory, setNewCategory] = useState("");

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
  }

  async function refreshOverview() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.ok) {
        setData((await res.json()) as OverviewData);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/sign-in");
    router.refresh();
  }

  function openPlanEditor(plan: SubscriptionPlanDefinition) {
    setEditingPlan(plan);
    setPlanMonthlyUsd((plan.monthlyPriceCents / 100).toFixed(2));
    setPlanAnnualUsd((plan.annualPriceCents / 100).toFixed(2));
    setPlanCommissionPct(String(Math.round(plan.commissionBps / 100)));
    setPlanDescription(plan.description);
    setPlanFeaturesText(plan.features.join("\n"));
  }

  async function savePlanEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPlan) return;
    setSavingPlan(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/plans/${editingPlan.slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: planDescription.trim(),
          monthlyPriceCents: Math.max(0, Math.round((Number.parseFloat(planMonthlyUsd) || 0) * 100)),
          annualPriceCents: Math.max(0, Math.round((Number.parseFloat(planAnnualUsd) || 0) * 100)),
          commissionBps: Math.max(0, Math.round((Number.parseFloat(planCommissionPct) || 0) * 100)),
          features: planFeaturesText
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Unable to update plan." });
        return;
      }
      setNotice({ kind: "ok", text: `Updated ${editingPlan.name} plan settings.` });
      setEditingPlan(null);
      await refreshOverview();
    } finally {
      setSavingPlan(false);
    }
  }

  async function updateUserSubscription(
    userId: string,
    planSlug: MembershipTier,
    status: SubscriptionStatus,
  ) {
    setNotice(null);
    const res = await fetch("/api/admin/subscriptions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        planSlug,
        status,
        billingInterval: "month",
        periodDays: 30,
        cancelAtPeriodEnd: status === "cancelled",
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice({ kind: "err", text: json.error || "Could not update user subscription." });
      return;
    }
    setNotice({ kind: "ok", text: "User subscription updated." });
    await refreshOverview();
  }

  async function updateUserAccount(
    userId: string,
    patch: { status?: "active" | "suspended" | "deactivated"; isFeaturedMentor?: boolean },
  ) {
    const res = await fetch(`/api/admin/users/${userId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setNotice({ kind: "err", text: "Failed to update user record." });
      return;
    }
    setNotice({ kind: "ok", text: "Account updated." });
    await refreshOverview();
  }

  async function createOrganisation(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrg(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/organisations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newOrgName.trim(),
          contactEmail: newOrgEmail.trim(),
          customPriceCents: Math.max(0, Math.round((Number.parseFloat(newOrgPriceUsd) || 0) * 100)),
          billingInterval: "year",
          currency: "USD",
          seatLimit: Math.max(1, Number.parseInt(newOrgSeats, 10) || 25),
          status: "active",
          contractNotes: newOrgNotes.trim() || null,
          privateCommunitiesEnabled: true,
          programmeReportingEnabled: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Unable to create organisation." });
        return;
      }
      setNotice({ kind: "ok", text: `Created organisation ${newOrgName}.` });
      setNewOrgName("");
      setNewOrgEmail("");
      setNewOrgNotes("");
      await refreshOverview();
    } finally {
      setCreatingOrg(false);
    }
  }

  async function updateOrgStatus(orgId: string, status: SubscriptionStatus) {
    const res = await fetch(`/api/admin/organisations/${orgId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setNotice({ kind: "err", text: "Failed to update organisation status." });
      return;
    }
    setNotice({ kind: "ok", text: "Organisation updated." });
    await refreshOverview();
  }

  async function assignOrgMember(orgId: string) {
    const userEmail = (memberEmailByOrg[orgId] ?? "").trim();
    if (!userEmail) return;
    const res = await fetch(`/api/admin/organisations/${orgId}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userEmail, role: "member" }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice({ kind: "err", text: json.error || "Unable to add organisation member." });
      return;
    }
    setMemberEmailByOrg((prev) => ({ ...prev, [orgId]: "" }));
    setNotice({ kind: "ok", text: `Assigned ${userEmail} to organisation.` });
    await refreshOverview();
  }

  async function removeOrgMember(orgId: string, userId: string) {
    await fetch(`/api/admin/organisations/${orgId}/members?userId=${userId}`, {
      method: "DELETE",
    });
    await refreshOverview();
  }

  async function submitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTxId) return;
    setProcessingRefund(true);
    try {
      const res = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionId: refundTxId, reason: refundReason.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Refund request failed." });
        return;
      }
      setNotice({ kind: "ok", text: "Verified refund issued cleanly." });
      setRefundTxId(null);
      setRefundReason("");
      await refreshOverview();
    } finally {
      setProcessingRefund(false);
    }
  }

  async function triggerMentorPayout(mentorId: string, transactionIds: string[]) {
    setNotice(null);
    const res = await fetch("/api/admin/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mentorId, transactionIds }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice({ kind: "err", text: json.error || "Payout batch failed." });
      return;
    }
    setNotice({ kind: "ok", text: "Mentor payout batch processed." });
    await refreshOverview();
  }

  async function updateVerification(id: string, verificationStatus: "verified" | "rejected") {
    const res = await fetch(`/api/admin/verifications/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verificationStatus }),
    });
    if (res.ok) {
      setNotice({ kind: "ok", text: `Verification marked ${verificationStatus}.` });
      await refreshOverview();
    }
  }

  async function resolveReport(id: string, status: "resolved" | "dismissed") {
    const res = await fetch(`/api/admin/reports/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setNotice({ kind: "ok", text: `Report ${status}.` });
      await refreshOverview();
    }
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategory.trim()) return;
    const res = await fetch("/api/admin/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newCategory.trim() }),
    });
    if (res.ok) {
      setNewCategory("");
      setNotice({ kind: "ok", text: "Industry category added." });
      await refreshOverview();
    }
  }

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.planSlug.includes(q),
    );
  }, [data.users, userSearch]);

  // Group eligible unsettled completed transactions by mentor for payouts runner
  const unsettledByMentor = useMemo(() => {
    const groups = new Map<
      string,
      { mentorId: string; mentorName: string; currency: string; totalCents: number; txIds: string[] }
    >();
    for (const tx of data.transactions) {
      if (tx.status === "completed" && !tx.payoutId) {
        const key = `${tx.mentorId}:${tx.currency}`;
        const existing = groups.get(key) ?? {
          mentorId: tx.mentorId,
          mentorName: tx.mentorName,
          currency: tx.currency,
          totalCents: 0,
          txIds: [],
        };
        existing.totalCents += tx.mentorPayoutCents;
        existing.txIds.push(tx.id);
        groups.set(key, existing);
      }
    }
    return Array.from(groups.values());
  }, [data.transactions]);

  const metrics = data.revenueMetrics;

  return (
    <div className="min-h-screen bg-interlink-app-bg text-interlink-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-interlink-border bg-interlink-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-interlink-forest text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-interlink-ink">
                Interlink Operations &amp; Revenue Admin
              </h1>
              <p className="text-xs text-interlink-muted">
                Signed in as {adminUser.firstName} {adminUser.lastName} ({adminUser.email})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={webAppUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-interlink-border px-3.5 py-1.5 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
            >
              Open Web App <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={refreshOverview}
              className="inline-flex items-center gap-1.5 rounded-full border border-interlink-border px-3.5 py-1.5 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-interlink-border text-interlink-ink hover:border-interlink-forest"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>

        {/* Nav Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {(
            [
              { id: "analytics", label: "Revenue Analytics", icon: BarChart3 },
              { id: "plans", label: "Plans & Pricing", icon: Sparkles },
              { id: "users", label: "Subscriptions & Users", icon: Users },
              { id: "organisations", label: "Organisations", icon: Building2 },
              { id: "transactions", label: "Transactions & Refunds", icon: CreditCard },
              { id: "payouts", label: "Mentor Payouts", icon: Landmark },
              { id: "moderation", label: "Trust & Governance", icon: ShieldAlert },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-interlink-forest text-interlink-forest"
                    : "border-transparent text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.kind === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-500"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* TAB 1: ANALYTICS */}
        {activeTab === "analytics" && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: "Monthly Recurring Revenue (MRR)",
                  val: formatCurrencyFromCents(metrics.mrrUsdCents, "USD"),
                  sub: `ARR: ${formatCurrencyFromCents(metrics.arrUsdCents, "USD")}`,
                },
                {
                  label: "Marketplace GMV (Settled)",
                  val: formatCurrencyFromCents(metrics.totalMarketplaceGmvCents, "USD"),
                  sub: `Commissions: ${formatCurrencyFromCents(metrics.totalPlatformCommissionCents, "USD")}`,
                },
                {
                  label: "Pending Payout Liability",
                  val: formatCurrencyFromCents(metrics.pendingPayoutLiabilityCents, "USD"),
                  sub: `Disbursed: ${formatCurrencyFromCents(metrics.totalPaidOutCents, "USD")}`,
                },
                {
                  label: "Paid Invoices & Refunds",
                  val: formatCurrencyFromCents(metrics.totalSubscriptionRevenueCents, "USD"),
                  sub: `Refunded: ${formatCurrencyFromCents(metrics.refundedCents, "USD")}`,
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
                    {kpi.label}
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold text-interlink-ink">
                    {kpi.val}
                  </p>
                  <p className="mt-1 text-xs text-interlink-muted">{kpi.sub}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
                <h2 className="font-display text-base font-semibold text-interlink-ink">
                  Subscription Statuses &amp; Plan Mix
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                  {Object.entries(metrics.subscriptionStatusCounts).map(([status, total]) => (
                    <div
                      key={status}
                      className="rounded-xl border border-interlink-border bg-interlink-app-bg p-3 text-center"
                    >
                      <p className="text-lg font-bold text-interlink-ink">{total}</p>
                      <p className="capitalize text-interlink-muted">{status.replace("_", " ")}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-interlink-muted">
                  <span>Gateway Status:</span>
                  <strong className="text-interlink-ink">
                    Stripe: {data.providers.stripe ? "Configured" : "Not configured"}
                  </strong>
                  <strong className="text-interlink-ink">
                    Paystack: {data.providers.paystack ? "Configured" : "Not configured"}
                  </strong>
                </div>
              </div>

              <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
                <h2 className="font-display text-base font-semibold text-interlink-ink">
                  Revenue Breakdown by Format
                </h2>
                {metrics.byTransactionKind.length === 0 ? (
                  <p className="mt-3 text-xs text-interlink-muted">
                    No settled paid mentorship transactions yet.
                  </p>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {metrics.byTransactionKind.map((row) => (
                      <div
                        key={row.kind}
                        className="flex items-center justify-between rounded-xl border border-interlink-border bg-interlink-app-bg px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold capitalize text-interlink-ink">
                            {row.kind.replace(/_/g, " ")} ({row.count})
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-interlink-ink">
                            {formatCurrencyFromCents(row.gmvCents, "USD")} GMV
                          </p>
                          <p className="text-interlink-forest">
                            {formatCurrencyFromCents(row.commissionCents, "USD")} Commission
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLANS & PRICING */}
        {activeTab === "plans" && (
          <div className="space-y-6">
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {data.plans.map((plan) => (
                <div
                  key={plan.slug}
                  className="flex flex-col justify-between rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-interlink-forest">
                        {plan.slug}
                      </span>
                      <span className="rounded-full bg-interlink-app-bg px-2.5 py-0.5 text-[11px] font-semibold">
                        {Math.round(plan.commissionBps / 100)}% fee
                      </span>
                    </div>
                    <h3 className="mt-2 font-display text-lg font-semibold text-interlink-ink">
                      {plan.name}
                    </h3>
                    <p className="mt-1 text-sm font-semibold text-interlink-ink">
                      {plan.isCustomPricing
                        ? "Custom Enterprise Pricing"
                        : `${formatCurrencyFromCents(plan.monthlyPriceCents, "USD")}/mo · ${formatCurrencyFromCents(plan.annualPriceCents, "USD")}/yr`}
                    </p>
                    <p className="mt-2 text-xs text-interlink-muted">{plan.description}</p>
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-[11px] text-interlink-muted">
                      {plan.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => openPlanEditor(plan)}
                    className="mt-4 w-full rounded-full border border-interlink-border py-2 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
                  >
                    Edit Price, Commission &amp; Features
                  </button>
                </div>
              ))}
            </div>

            {editingPlan && (
              <form
                onSubmit={savePlanEdits}
                className="space-y-4 rounded-2xl border border-interlink-forest/30 bg-interlink-surface p-6 shadow-card"
              >
                <h3 className="font-display text-base font-semibold text-interlink-ink">
                  Editing Plan: {editingPlan.name} ({editingPlan.slug})
                </h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="text-xs font-semibold text-interlink-ink">
                    Monthly Price (USD)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={planMonthlyUsd}
                      onChange={(e) => setPlanMonthlyUsd(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-interlink-ink">
                    Annual Price (USD)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={planAnnualUsd}
                      onChange={(e) => setPlanAnnualUsd(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-interlink-ink">
                    Commission (%)
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="50"
                      value={planCommissionPct}
                      onChange={(e) => setPlanCommissionPct(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-interlink-ink">
                  Plan Description
                  <textarea
                    rows={2}
                    value={planDescription}
                    onChange={(e) => setPlanDescription(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
                  />
                </label>

                <label className="block text-xs font-semibold text-interlink-ink">
                  Features List (one per line)
                  <textarea
                    rows={4}
                    value={planFeaturesText}
                    onChange={(e) => setPlanFeaturesText(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
                  />
                </label>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPlan(null)}
                    className="rounded-full border border-interlink-border px-4 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPlan}
                    className="rounded-full bg-interlink-forest px-5 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
                  >
                    {savingPlan ? "Saving..." : "Save Plan Configuration"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: SUBSCRIPTIONS & USERS */}
        {activeTab === "users" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold">
                Accounts, Plans &amp; Featured Mentors ({filteredUsers.length})
              </h2>
              <input
                type="search"
                placeholder="Search by name, email, or tier..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="w-full max-w-xs rounded-full border border-interlink-border bg-interlink-surface px-4 py-2 text-xs"
              />
            </div>

            <div className="overflow-x-auto rounded-2xl border border-interlink-border bg-interlink-surface shadow-subtle">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-interlink-border text-interlink-muted">
                    <th className="p-3 font-semibold">Member</th>
                    <th className="p-3 font-semibold">Roles</th>
                    <th className="p-3 font-semibold">Plan</th>
                    <th className="p-3 font-semibold">Sub Status</th>
                    <th className="p-3 font-semibold">Mentor Spot</th>
                    <th className="p-3 font-semibold">Account</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-interlink-border/60">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="p-3">
                        <p className="font-semibold text-interlink-ink">
                          {u.firstName} {u.lastName}
                        </p>
                        <p className="text-[11px] text-interlink-muted">{u.email}</p>
                      </td>
                      <td className="p-3 text-interlink-muted">{u.roles.join(", ")}</td>
                      <td className="p-3">
                        <select
                          value={u.planSlug}
                          onChange={(e) =>
                            void updateUserSubscription(
                              u.id,
                              e.target.value as MembershipTier,
                              u.subscriptionStatus as SubscriptionStatus,
                            )
                          }
                          className="rounded-lg border border-interlink-border bg-interlink-app-bg px-2 py-1 text-xs"
                        >
                          {MEMBERSHIP_TIERS.map((tier) => (
                            <option key={tier} value={tier}>
                              {tier}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <select
                          value={u.subscriptionStatus}
                          onChange={(e) =>
                            void updateUserSubscription(
                              u.id,
                              u.planSlug as MembershipTier,
                              e.target.value as SubscriptionStatus,
                            )
                          }
                          className="rounded-lg border border-interlink-border bg-interlink-app-bg px-2 py-1 text-xs"
                        >
                          {SUBSCRIPTION_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        {u.isMentor ? (
                          <button
                            type="button"
                            onClick={() =>
                              void updateUserAccount(u.id, {
                                isFeaturedMentor: !u.isFeaturedMentor,
                              })
                            }
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                              u.isFeaturedMentor
                                ? "bg-amber-500/20 text-amber-600 dark:text-amber-300"
                                : "border border-interlink-border text-interlink-muted"
                            }`}
                          >
                            {u.isFeaturedMentor ? "Featured ★" : "Standard"}
                          </button>
                        ) : (
                          <span className="text-interlink-muted">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() =>
                            void updateUserAccount(u.id, {
                              status: u.status === "active" ? "suspended" : "active",
                            })
                          }
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            u.status === "active"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-500"
                          }`}
                        >
                          {u.status}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: ORGANISATIONS */}
        {activeTab === "organisations" && (
          <div className="space-y-6">
            <form
              onSubmit={createOrganisation}
              className="grid gap-4 rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle md:grid-cols-5"
            >
              <input
                type="text"
                required
                placeholder="Organisation Name"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Contact Email"
                value={newOrgEmail}
                onChange={(e) => setNewOrgEmail(e.target.value)}
                className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
              />
              <input
                type="number"
                required
                min={0}
                placeholder="Annual USD Price"
                value={newOrgPriceUsd}
                onChange={(e) => setNewOrgPriceUsd(e.target.value)}
                className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
              />
              <input
                type="number"
                required
                min={1}
                placeholder="Seat Limit"
                value={newOrgSeats}
                onChange={(e) => setNewOrgSeats(e.target.value)}
                className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={creatingOrg}
                className="rounded-full bg-interlink-forest px-4 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
              >
                {creatingOrg ? "Creating..." : "+ Add Organisation"}
              </button>
              <input
                type="text"
                placeholder="Programme / Contract Notes (optional)"
                value={newOrgNotes}
                onChange={(e) => setNewOrgNotes(e.target.value)}
                className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs md:col-span-5"
              />
            </form>

            <div className="space-y-4">
              {data.organisations.length === 0 ? (
                <p className="text-xs text-interlink-muted">No organisational accounts yet.</p>
              ) : (
                data.organisations.map((org) => (
                  <div
                    key={org.id}
                    className="space-y-4 rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-interlink-ink">
                          {org.name}
                        </h3>
                        <p className="text-xs text-interlink-muted">
                          {org.contactEmail} &middot;{" "}
                          {formatCurrencyFromCents(org.customPriceCents, org.currency)}/
                          {org.billingInterval} &middot; {org.members.length}/{org.seatLimit} seats
                        </p>
                        {org.contractNotes && (
                          <p className="mt-1 text-xs text-interlink-muted">{org.contractNotes}</p>
                        )}
                      </div>

                      <select
                        value={org.status}
                        onChange={(e) =>
                          void updateOrgStatus(org.id, e.target.value as SubscriptionStatus)
                        }
                        className="rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold"
                      >
                        {SUBSCRIPTION_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="email"
                        placeholder="Member user email to assign seat..."
                        value={memberEmailByOrg[org.id] ?? ""}
                        onChange={(e) =>
                          setMemberEmailByOrg((prev) => ({
                            ...prev,
                            [org.id]: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-[220px] rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void assignOrgMember(org.id)}
                        className="rounded-full bg-interlink-forest px-4 py-1.5 text-xs font-semibold text-white"
                      >
                        Assign Seat
                      </button>
                    </div>

                    {org.members.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {org.members.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center gap-2 rounded-full border border-interlink-border bg-interlink-app-bg px-3 py-1 text-xs"
                          >
                            {m.userName} ({m.userEmail})
                            <button
                              type="button"
                              onClick={() => void removeOrgMember(org.id, m.userId)}
                              className="font-bold text-rose-500 hover:text-rose-400"
                              aria-label="Remove member"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 5: TRANSACTIONS & REFUNDS */}
        {activeTab === "transactions" && (
          <div className="space-y-6">
            {refundTxId && (
              <form
                onSubmit={submitRefund}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/40 bg-interlink-surface p-4"
              >
                <DollarSign className="h-4 w-4 text-amber-500" />
                <input
                  type="text"
                  required
                  placeholder="Enter verified refund reason..."
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="flex-1 rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={processingRefund}
                  className="rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  {processingRefund ? "Refunding..." : "Execute Provider Refund"}
                </button>
                <button
                  type="button"
                  onClick={() => setRefundTxId(null)}
                  className="rounded-full border border-interlink-border px-3 py-2 text-xs"
                >
                  Cancel
                </button>
              </form>
            )}

            <div className="overflow-x-auto rounded-2xl border border-interlink-border bg-interlink-surface shadow-subtle">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-interlink-border text-interlink-muted">
                    <th className="p-3 font-semibold">Format</th>
                    <th className="p-3 font-semibold">Parties</th>
                    <th className="p-3 font-semibold">Gross</th>
                    <th className="p-3 font-semibold">Commission</th>
                    <th className="p-3 font-semibold">Mentor Net</th>
                    <th className="p-3 font-semibold">Status</th>
                    <th className="p-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-interlink-border/60">
                  {data.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="p-3 capitalize">
                        <p className="font-semibold text-interlink-ink">
                          {tx.transactionKind.replace(/_/g, " ")}
                        </p>
                        <p className="text-[11px] text-interlink-muted">
                          {tx.provider} {tx.providerReference ? `· ${tx.providerReference}` : ""}
                        </p>
                      </td>
                      <td className="p-3">
                        <p className="text-interlink-ink">Mentor: {tx.mentorName}</p>
                        <p className="text-[11px] text-interlink-muted">Mentee: {tx.menteeName}</p>
                      </td>
                      <td className="p-3 font-semibold">
                        {formatCurrencyFromCents(tx.grossAmountCents, tx.currency)}
                      </td>
                      <td className="p-3 text-interlink-forest">
                        {formatCurrencyFromCents(tx.platformFeeCents, tx.currency)} (
                        {Math.round(tx.commissionBps / 100)}%)
                      </td>
                      <td className="p-3">
                        {formatCurrencyFromCents(tx.mentorPayoutCents, tx.currency)}
                      </td>
                      <td className="p-3 font-semibold capitalize">{tx.status}</td>
                      <td className="p-3">
                        {tx.status === "completed" && (
                          <button
                            type="button"
                            onClick={() => setRefundTxId(tx.id)}
                            className="rounded-full border border-rose-500/30 px-3 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10"
                          >
                            Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: MENTOR PAYOUTS */}
        {activeTab === "payouts" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
              <h2 className="font-display text-base font-semibold">
                Eligible Settled Mentor Balances ({unsettledByMentor.length})
              </h2>
              {unsettledByMentor.length === 0 ? (
                <p className="mt-2 text-xs text-interlink-muted">
                  All settled marketplace transactions have already been paid out or none are due.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {unsettledByMentor.map((g) => (
                    <div
                      key={`${g.mentorId}:${g.currency}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-interlink-border bg-interlink-app-bg p-3.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-interlink-ink">{g.mentorName}</p>
                        <p className="text-interlink-muted">
                          {g.txIds.length} settled booking(s) &middot; Net due:{" "}
                          <strong>{formatCurrencyFromCents(g.totalCents, g.currency)}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void triggerMentorPayout(g.mentorId, g.txIds)}
                        className="rounded-full bg-interlink-forest px-4 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
                      >
                        Run Payout Batch
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
              <h3 className="mb-3 font-display text-sm font-semibold">
                Disbursement History ({data.payouts.length})
              </h3>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-interlink-border text-interlink-muted">
                    <th className="py-2 pr-4">Mentor</th>
                    <th className="py-2 pr-4">Net Payout</th>
                    <th className="py-2 pr-4">Rail</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-interlink-border/60">
                  {data.payouts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-4 font-semibold">{p.mentorName}</td>
                      <td className="py-2.5 pr-4 font-semibold">
                        {formatCurrencyFromCents(p.netAmountCents, p.currency)}
                      </td>
                      <td className="py-2.5 pr-4 text-interlink-muted">{p.provider}</td>
                      <td className="py-2.5 pr-4 capitalize">{p.status}</td>
                      <td className="py-2.5 text-interlink-muted">{formatDateTime(p.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 7: MODERATION & GOVERNANCE */}
        {activeTab === "moderation" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
              <h2 className="font-display text-base font-semibold">
                Pending Mentor Verifications ({data.pendingVerifications.length})
              </h2>
              <div className="mt-4 space-y-3">
                {data.pendingVerifications.length === 0 ? (
                  <p className="text-xs text-interlink-muted">No pending mentor reviews.</p>
                ) : (
                  data.pendingVerifications.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-interlink-border bg-interlink-app-bg p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-interlink-ink">
                          {v.firstName} {v.lastName}
                        </p>
                        <p className="text-interlink-muted">
                          {v.currentPosition} · {v.yearsOfExperience} yrs exp
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void updateVerification(v.id, "verified")}
                          className="rounded-full bg-interlink-forest px-3 py-1 font-semibold text-white"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateVerification(v.id, "rejected")}
                          className="rounded-full border border-rose-500/30 px-3 py-1 font-semibold text-rose-500"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
                <h2 className="font-display text-base font-semibold">
                  Open Safety Reports ({data.pendingReports.length})
                </h2>
                <div className="mt-4 space-y-3">
                  {data.pendingReports.length === 0 ? (
                    <p className="text-xs text-interlink-muted">No open reports.</p>
                  ) : (
                    data.pendingReports.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl border border-interlink-border bg-interlink-app-bg p-3 text-xs"
                      >
                        <p className="font-semibold capitalize text-interlink-ink">
                          {r.reason.replace("_", " ")}
                        </p>
                        <p className="mt-1 text-interlink-muted">{r.description}</p>
                        <div className="mt-2.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() => void resolveReport(r.id, "resolved")}
                            className="rounded-full bg-interlink-forest px-3 py-1 font-semibold text-white"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() => void resolveReport(r.id, "dismissed")}
                            className="rounded-full border border-interlink-border px-3 py-1 font-semibold"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
                <h2 className="font-display text-base font-semibold">
                  Industry Categories ({data.industries.length})
                </h2>
                <form onSubmit={addCategory} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="New industry (e.g., CleanTech)"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="flex-1 rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-full bg-interlink-forest px-4 py-1.5 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
