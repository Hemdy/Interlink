import { desc, inArray } from "drizzle-orm";
import { getConfiguredPaymentProviders, listSubscriptionPlans } from "@interlink/billing";
import {
  getDb,
  industries,
  isDatabaseConfigured,
  mentorPayoutAccounts,
  mentorPayouts,
  mentorProfiles,
  mentorshipTransactions,
  organisationMembers,
  organisations,
  paymentInvoices,
  reports,
  userRoles,
  userSubscriptions,
  users,
} from "@interlink/database";

export async function loadAdminOverviewData() {
  const plans = await listSubscriptionPlans();
  const providers = getConfiguredPaymentProviders();

  if (!isDatabaseConfigured()) {
    return {
      plans,
      providers,
      revenueMetrics: {
        mrrUsdCents: 0,
        arrUsdCents: 0,
        totalSubscriptionRevenueCents: 0,
        totalMarketplaceGmvCents: 0,
        totalPlatformCommissionCents: 0,
        totalMentorPayoutCents: 0,
        pendingPayoutLiabilityCents: 0,
        totalPaidOutCents: 0,
        refundedCents: 0,
        subscriptionStatusCounts: {
          active: 0,
          trialing: 0,
          past_due: 0,
          cancelled: 0,
          expired: 0,
        },
        planCounts: { free: 0, plus: 0, pro: 0, organisation: 0 },
        byTransactionKind: [] as Array<{
          kind: string;
          count: number;
          gmvCents: number;
          commissionCents: number;
        }>,
      },
      subscriptions: [],
      users: [],
      organisations: [],
      transactions: [],
      invoices: [],
      payoutAccounts: [],
      payouts: [],
      pendingVerifications: [],
      pendingReports: [],
      industries: [],
    };
  }

  const db = getDb();

  const runBatch = async <T extends readonly unknown[]>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch {
      await new Promise((r) => setTimeout(r, 250));
      return fn();
    }
  };

  const [allUsers, allRoles, allMentorProfiles, allSubscriptions] = await runBatch(() =>
    Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)).limit(200),
      db.select().from(userRoles),
      db.select().from(mentorProfiles),
      db.select().from(userSubscriptions).orderBy(desc(userSubscriptions.updatedAt)),
    ]),
  );

  const [allOrganisations, allOrgMembers, allTransactions, allInvoices] = await runBatch(() =>
    Promise.all([
      db.select().from(organisations).orderBy(desc(organisations.createdAt)),
      db.select().from(organisationMembers),
      db
        .select()
        .from(mentorshipTransactions)
        .orderBy(desc(mentorshipTransactions.createdAt))
        .limit(200),
      db.select().from(paymentInvoices).orderBy(desc(paymentInvoices.issuedAt)).limit(200),
    ]),
  );

  const [allPayoutAccounts, allPayouts, allReports, allIndustries] = await runBatch(() =>
    Promise.all([
      db.select().from(mentorPayoutAccounts).orderBy(desc(mentorPayoutAccounts.updatedAt)),
      db.select().from(mentorPayouts).orderBy(desc(mentorPayouts.createdAt)).limit(100),
      db
        .select()
        .from(reports)
        .where(inArray(reports.status, ["open", "under_review"]))
        .orderBy(desc(reports.createdAt))
        .limit(100),
      db.select().from(industries),
    ]),
  );

  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const rolesByUser = new Map<string, string[]>();
  for (const r of allRoles) {
    const existing = rolesByUser.get(r.userId) ?? [];
    existing.push(r.roleKey);
    rolesByUser.set(r.userId, existing);
  }
  const mentorProfileByUser = new Map(allMentorProfiles.map((m) => [m.userId, m]));
  const subByUser = new Map(allSubscriptions.map((s) => [s.userId, s]));
  const orgMembersByOrg = new Map<string, typeof allOrgMembers>();
  for (const m of allOrgMembers) {
    const arr = orgMembersByOrg.get(m.organisationId) ?? [];
    arr.push(m);
    orgMembersByOrg.set(m.organisationId, arr);
  }

  // Revenue & Subscription Analytics
  const planMap = new Map(plans.map((p) => [p.slug, p]));
  const subscriptionStatusCounts = {
    active: 0,
    trialing: 0,
    past_due: 0,
    cancelled: 0,
    expired: 0,
  };
  const planCounts = { free: 0, plus: 0, pro: 0, organisation: 0 };
  let mrrUsdCents = 0;

  for (const s of allSubscriptions) {
    if (s.status in subscriptionStatusCounts) {
      subscriptionStatusCounts[s.status as keyof typeof subscriptionStatusCounts] += 1;
    }
    if (s.planSlug in planCounts) {
      planCounts[s.planSlug as keyof typeof planCounts] += 1;
    }
    if (s.status === "active" || s.status === "trialing" || s.status === "cancelled") {
      const stillValid = !s.currentPeriodEnd || s.currentPeriodEnd > new Date();
      if (stillValid && s.planSlug !== "free") {
        const plan = planMap.get(s.planSlug);
        const monthlyEq =
          s.billingInterval === "year"
            ? Math.round((s.unitAmountCents || plan?.annualPriceCents || 0) / 12)
            : s.unitAmountCents || plan?.monthlyPriceCents || 0;
        mrrUsdCents += monthlyEq;
      }
    }
  }

  for (const org of allOrganisations) {
    if (org.status === "active" && org.customPriceCents > 0) {
      mrrUsdCents +=
        org.billingInterval === "year"
          ? Math.round(org.customPriceCents / 12)
          : org.customPriceCents;
    }
  }

  const totalSubscriptionRevenueCents = allInvoices
    .filter((i) => i.kind === "subscription" && i.status === "paid")
    .reduce(
      (acc, i) => acc + (i.amountPaidCents > 0 ? i.amountPaidCents : i.netAmountCents),
      0,
    );

  let totalMarketplaceGmvCents = 0;
  let totalPlatformCommissionCents = 0;
  let totalMentorPayoutCents = 0;
  let pendingPayoutLiabilityCents = 0;
  let refundedCents = 0;
  const kindAccum = new Map<
    string,
    { kind: string; count: number; gmvCents: number; commissionCents: number }
  >();

  for (const tx of allTransactions) {
    const grossCents = tx.grossAmountCents > 0 ? tx.grossAmountCents : tx.grossAmountNgn * 100;
    const feeCents = tx.platformFeeCents > 0 ? tx.platformFeeCents : tx.platformFeeNgn * 100;
    const mentorCents =
      tx.mentorPayoutCents > 0 ? tx.mentorPayoutCents : tx.mentorPayoutNgn * 100;

    if (tx.status === "completed") {
      totalMarketplaceGmvCents += grossCents;
      totalPlatformCommissionCents += feeCents;
      totalMentorPayoutCents += mentorCents;
      if (!tx.payoutId) {
        pendingPayoutLiabilityCents += mentorCents;
      }
      const entry = kindAccum.get(tx.transactionKind) ?? {
        kind: tx.transactionKind,
        count: 0,
        gmvCents: 0,
        commissionCents: 0,
      };
      entry.count += 1;
      entry.gmvCents += grossCents;
      entry.commissionCents += feeCents;
      kindAccum.set(tx.transactionKind, entry);
    }

    if (tx.status === "refunded") {
      refundedCents += tx.refundedAmountCents > 0 ? tx.refundedAmountCents : grossCents;
    }
  }

  const totalPaidOutCents = allPayouts
    .filter((p) => p.status === "paid")
    .reduce((acc, p) => acc + p.netPayoutCents, 0);

  const pendingVerifications = allMentorProfiles
    .filter((m) => m.verificationStatus === "registered" || m.verificationStatus === "reviewed")
    .map((m) => {
      const u = userMap.get(m.userId);
      return {
        id: m.id,
        userId: m.userId,
        firstName: u?.firstName ?? "Mentor",
        lastName: u?.lastName ?? "",
        email: u?.email ?? "",
        currentPosition: m.currentPosition,
        organisation: m.organisation,
        yearsOfExperience: m.yearsOfExperience,
        verificationStatus: m.verificationStatus,
        updatedAt: m.updatedAt.toISOString(),
      };
    });

  return {
    plans,
    providers,
    revenueMetrics: {
      mrrUsdCents,
      arrUsdCents: mrrUsdCents * 12,
      totalSubscriptionRevenueCents,
      totalMarketplaceGmvCents,
      totalPlatformCommissionCents,
      totalMentorPayoutCents,
      pendingPayoutLiabilityCents,
      totalPaidOutCents,
      refundedCents,
      subscriptionStatusCounts,
      planCounts,
      byTransactionKind: Array.from(kindAccum.values()),
    },
    subscriptions: allSubscriptions.map((s) => {
      const u = userMap.get(s.userId);
      return {
        id: s.id,
        userId: s.userId,
        userName: u ? `${u.firstName} ${u.lastName}` : s.userId,
        userEmail: u?.email ?? "",
        planSlug: s.planSlug,
        status: s.status,
        billingInterval: s.billingInterval,
        provider: s.provider,
        currency: s.currency,
        amountCents: s.unitAmountCents,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
        currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
      };
    }),
    users: allUsers.map((u) => {
      const sub = subByUser.get(u.id);
      const mp = mentorProfileByUser.get(u.id);
      return {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        status: u.status,
        roles: rolesByUser.get(u.id) ?? [],
        planSlug: sub?.planSlug ?? "free",
        subscriptionStatus: sub?.status ?? "active",
        isMentor: Boolean(mp),
        isFeaturedMentor: mp?.isFeaturedMentor ?? false,
        verificationStatus: mp?.verificationStatus ?? null,
        createdAt: u.createdAt.toISOString(),
      };
    }),
    organisations: allOrganisations.map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      contactEmail: org.contactEmail,
      seatLimit: org.seatLimit,
      customPriceCents: org.customPriceCents,
      billingInterval: org.billingInterval,
      currency: org.currency,
      status: org.status,
      contractNotes: org.contractNotes,
      privateCommunitiesEnabled: org.privateCommunitiesEnabled,
      programmeReportingEnabled: org.programmeReportingEnabled,
      createdAt: org.createdAt.toISOString(),
      members: (orgMembersByOrg.get(org.id) ?? []).map((m) => {
        const u = userMap.get(m.userId);
        return {
          id: m.id,
          userId: m.userId,
          role: m.role,
          userName: u ? `${u.firstName} ${u.lastName}` : m.userId,
          userEmail: u?.email ?? "",
        };
      }),
    })),
    transactions: allTransactions.map((tx) => {
      const mentor = userMap.get(tx.mentorId);
      const mentee = userMap.get(tx.menteeId);
      return {
        id: tx.id,
        transactionKind: tx.transactionKind,
        billingCadence: tx.billingCadence,
        currency: tx.currency,
        commissionBps: tx.commissionBps,
        grossAmountCents:
          tx.grossAmountCents > 0 ? tx.grossAmountCents : tx.grossAmountNgn * 100,
        platformFeeCents:
          tx.platformFeeCents > 0 ? tx.platformFeeCents : tx.platformFeeNgn * 100,
        mentorPayoutCents:
          tx.mentorPayoutCents > 0 ? tx.mentorPayoutCents : tx.mentorPayoutNgn * 100,
        provider: tx.provider,
        providerReference: tx.providerReference,
        status: tx.status,
        payoutId: tx.payoutId,
        refundedAmountCents: tx.refundedAmountCents,
        failureReason: tx.failureReason,
        mentorId: tx.mentorId,
        mentorName: mentor ? `${mentor.firstName} ${mentor.lastName}` : tx.mentorId,
        menteeName: mentee ? `${mentee.firstName} ${mentee.lastName}` : tx.menteeId,
        createdAt: tx.createdAt.toISOString(),
        settledAt: tx.settledAt?.toISOString() ?? null,
      };
    }),
    invoices: allInvoices.map((inv) => {
      const u = userMap.get(inv.userId);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        userName: u ? `${u.firstName} ${u.lastName}` : inv.userId,
        userEmail: u?.email ?? "",
        kind: inv.kind,
        status: inv.status,
        currency: inv.currency,
        amountCents: inv.amountPaidCents > 0 ? inv.amountPaidCents : inv.netAmountCents,
        description: `${inv.kind.replace("_", " ")} via ${inv.provider}`,
        issuedAt: inv.issuedAt.toISOString(),
      };
    }),
    payoutAccounts: allPayoutAccounts.map((pa) => {
      const u = userMap.get(pa.userId);
      return {
        id: pa.id,
        userId: pa.userId,
        userName: u ? `${u.firstName} ${u.lastName}` : pa.userId,
        userEmail: u?.email ?? "",
        provider: pa.provider,
        currency: pa.currency,
        accountHolderName: pa.accountHolderName,
        bankName: pa.bankName,
        accountNumberLast4: pa.accountNumberLast4,
        recipientCode: pa.recipientCode,
        stripeAccountId: pa.stripeAccountId,
        payoutEnabled: pa.payoutEnabled,
      };
    }),
    payouts: allPayouts.map((p) => {
      const u = userMap.get(p.mentorId);
      return {
        id: p.id,
        mentorId: p.mentorId,
        mentorName: u ? `${u.firstName} ${u.lastName}` : p.mentorId,
        provider: p.provider,
        currency: p.currency,
        grossAmountCents: p.grossCents,
        feeDeductedCents: p.commissionCents,
        netAmountCents: p.netPayoutCents,
        status: p.status,
        providerTransferId: p.providerTransferReference,
        failureReason: p.failureReason,
        createdAt: p.createdAt.toISOString(),
        processedAt: p.processedAt?.toISOString() ?? null,
      };
    }),
    pendingVerifications,
    pendingReports: allReports.map((r) => ({
      id: r.id,
      reason: r.reason,
      description: r.description,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
    industries: allIndustries,
  };
}
