import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getConfiguredPaymentProviders, listSubscriptionPlans } from "@interlink/billing";
import {
  auditLogs,
  communityPosts,
  getDb,
  industries,
  isDatabaseConfigured,
  menteeProfiles,
  mentorPayoutAccounts,
  mentorPayouts,
  mentorProfiles,
  mentorReels,
  mentorships,
  mentorshipTransactions,
  organisationMembers,
  organisations,
  paymentInvoices,
  reports,
  resources,
  userRoles,
  userSubscriptions,
  users,
} from "@interlink/database";

export interface AdminModerationContentItem {
  id: string;
  contentType: "post" | "reel" | "resource";
  authorId: string;
  authorName: string;
  authorEmail: string;
  authorRoles: string[];
  authorStatus: string;
  kindLabel: string;
  topic: string;
  title: string | null;
  body: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | "document" | null;
  externalLink: string | null;
  likesCount: number;
  commentsCount: number;
  createdAt: string;
}

export interface AdminModerationLogItem {
  id: string;
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  targetLabel: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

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
      publishedContent: [] as AdminModerationContentItem[],
      moderationLogs: [] as AdminModerationLogItem[],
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

  const [allUsers, allRoles, allMentorProfiles, allMenteeProfiles, allSubscriptions] =
    await runBatch(() =>
      Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)).limit(250),
        db.select().from(userRoles),
        db.select().from(mentorProfiles),
        db.select({ userId: menteeProfiles.userId }).from(menteeProfiles),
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

  const [recentPosts, recentReels, recentResources, recentAuditLogs] = await runBatch(() =>
    Promise.all([
      db
        .select()
        .from(communityPosts)
        .where(eq(communityPosts.isPublished, true))
        .orderBy(desc(communityPosts.createdAt))
        .limit(120),
      db
        .select()
        .from(mentorReels)
        .where(eq(mentorReels.isPublished, true))
        .orderBy(desc(mentorReels.createdAt))
        .limit(60),
      db
        .select()
        .from(resources)
        .where(isNull(resources.mentorshipId))
        .orderBy(desc(resources.createdAt))
        .limit(80),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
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
  const menteeUserIds = new Set(allMenteeProfiles.map((m) => m.userId));
  const subByUser = new Map(allSubscriptions.map((s) => [s.userId, s]));

  const postCountByUser = new Map<string, number>();
  for (const p of recentPosts) {
    postCountByUser.set(p.authorId, (postCountByUser.get(p.authorId) ?? 0) + 1);
  }
  for (const r of recentReels) {
    if (r.mentorId) {
      postCountByUser.set(r.mentorId, (postCountByUser.get(r.mentorId) ?? 0) + 1);
    }
  }
  for (const res of recentResources) {
    postCountByUser.set(res.createdBy, (postCountByUser.get(res.createdBy) ?? 0) + 1);
  }
  const reportCountByUser = new Map<string, number>();
  for (const rep of allReports) {
    reportCountByUser.set(
      rep.reportedUserId,
      (reportCountByUser.get(rep.reportedUserId) ?? 0) + 1,
    );
  }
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
      const userRoleList = rolesByUser.get(u.id) ?? [];
      return {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        username: u.username ?? null,
        profileImage: u.profileImage ?? null,
        status: u.status,
        roles: userRoleList,
        planSlug: sub?.planSlug ?? "free",
        subscriptionStatus: sub?.status ?? "active",
        isMentor: Boolean(mp) || userRoleList.includes("mentor"),
        isMentee: menteeUserIds.has(u.id) || userRoleList.includes("mentee"),
        isFeaturedMentor: mp?.isFeaturedMentor ?? false,
        verificationStatus: mp?.verificationStatus ?? null,
        headline: mp?.currentPosition ?? null,
        publishedPostsCount: postCountByUser.get(u.id) ?? 0,
        openReportsCount: reportCountByUser.get(u.id) ?? 0,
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
    publishedContent: [
      ...recentPosts.map((p): AdminModerationContentItem => {
        const u = userMap.get(p.authorId);
        const mType =
          p.mediaType === "image" || p.mediaType === "video" || p.mediaType === "document"
            ? p.mediaType
            : null;
        return {
          id: p.id,
          contentType: "post",
          authorId: p.authorId,
          authorName: u ? `${u.firstName} ${u.lastName}`.trim() : "Member",
          authorEmail: u?.email ?? "",
          authorRoles: rolesByUser.get(p.authorId) ?? [],
          authorStatus: u?.status ?? "active",
          kindLabel:
            mType === "video"
              ? "Video Post"
              : mType === "document"
                ? "Document Resource"
                : mType === "image"
                  ? "Image Post"
                  : p.postType === "resource"
                    ? "Written Resource"
                    : "Community Post",
          topic: p.topic,
          title: p.title,
          body: p.body,
          mediaUrl: p.mediaUrl,
          mediaType: mType,
          externalLink: p.externalLink,
          likesCount: p.likesCount,
          commentsCount: p.commentsCount,
          createdAt: p.createdAt.toISOString(),
        };
      }),
      ...recentReels.map((r): AdminModerationContentItem => {
        const u = r.mentorId ? userMap.get(r.mentorId) : undefined;
        return {
          id: r.id,
          contentType: "reel",
          authorId: r.mentorId ?? "",
          authorName: r.mentorName || (u ? `${u.firstName} ${u.lastName}`.trim() : "Mentor"),
          authorEmail: u?.email ?? "",
          authorRoles: r.mentorId ? (rolesByUser.get(r.mentorId) ?? ["mentor"]) : ["mentor"],
          authorStatus: u?.status ?? "active",
          kindLabel: `Spotlight Reel (${r.durationLabel})`,
          topic: r.topicTag,
          title: r.title,
          body: r.summary,
          mediaUrl: r.videoUrl,
          mediaType: "video",
          externalLink: null,
          likesCount: 0,
          commentsCount: 0,
          createdAt: r.createdAt.toISOString(),
        };
      }),
      ...recentResources.map((res): AdminModerationContentItem => {
        const u = userMap.get(res.createdBy);
        return {
          id: res.id,
          contentType: "resource",
          authorId: res.createdBy,
          authorName: u ? `${u.firstName} ${u.lastName}`.trim() : "Mentor",
          authorEmail: u?.email ?? "",
          authorRoles: rolesByUser.get(res.createdBy) ?? [],
          authorStatus: u?.status ?? "active",
          kindLabel: `Library ${res.resourceType}`,
          topic: res.category || "Learning Library",
          title: res.title,
          body: res.description,
          mediaUrl: res.externalUrl,
          mediaType:
            res.resourceType === "video"
              ? "video"
              : /\.pdf(\?|$)/i.test(res.externalUrl) ||
                  res.resourceType === "article" ||
                  res.resourceType === "guide" ||
                  res.resourceType === "template"
                ? "document"
                : null,
          externalLink: res.externalUrl,
          likesCount: 0,
          commentsCount: 0,
          createdAt: res.createdAt.toISOString(),
        };
      }),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    moderationLogs: recentAuditLogs.map((log): AdminModerationLogItem => {
      const actor = log.actorId ? userMap.get(log.actorId) : undefined;
      const meta = (log.metadata ?? {}) as Record<string, unknown>;
      return {
        id: log.id,
        actorId: log.actorId,
        actorName: actor ? `${actor.firstName} ${actor.lastName}`.trim() : "System Admin",
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        reason: typeof meta.reason === "string" ? meta.reason : null,
        targetLabel:
          typeof meta.targetName === "string"
            ? meta.targetName
            : typeof meta.title === "string"
              ? meta.title
              : typeof meta.authorName === "string"
                ? meta.authorName
                : null,
        metadata: meta,
        createdAt: log.createdAt.toISOString(),
      };
    }),
  };
}

export async function loadAdminUserDetail(userId: string) {
  if (!isDatabaseConfigured()) return null;
  const db = getDb();

  const [
    [userRow],
    roleRows,
    [mentorProfile],
    [menteeProfile],
    [subscription],
    userMentorships,
    userPosts,
    userReels,
    userResources,
    userReports,
    allAuditRows,
  ] = await Promise.all([
    db.select().from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(userRoles).where(eq(userRoles.userId, userId)),
    db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, userId)).limit(1),
    db.select().from(menteeProfiles).where(eq(menteeProfiles.userId, userId)).limit(1),
    db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, userId))
      .orderBy(desc(userSubscriptions.updatedAt))
      .limit(1),
    db
      .select({
        id: mentorships.id,
        mentorId: mentorships.mentorId,
        menteeId: mentorships.menteeId,
        status: mentorships.status,
      })
      .from(mentorships)
      .where(or(eq(mentorships.mentorId, userId), eq(mentorships.menteeId, userId))),
    db
      .select()
      .from(communityPosts)
      .where(and(eq(communityPosts.authorId, userId), eq(communityPosts.isPublished, true)))
      .orderBy(desc(communityPosts.createdAt)),
    db
      .select()
      .from(mentorReels)
      .where(and(eq(mentorReels.mentorId, userId), eq(mentorReels.isPublished, true)))
      .orderBy(desc(mentorReels.createdAt)),
    db
      .select()
      .from(resources)
      .where(and(eq(resources.createdBy, userId), isNull(resources.mentorshipId)))
      .orderBy(desc(resources.createdAt)),
    db
      .select()
      .from(reports)
      .where(eq(reports.reportedUserId, userId))
      .orderBy(desc(reports.createdAt))
      .limit(25),
    db
      .select()
      .from(auditLogs)
      .where(
        or(
          eq(auditLogs.entityId, userId),
          sql`${auditLogs.metadata}->>'authorId' = ${userId}`,
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(40),
  ]);

  if (!userRow) return null;

  const actorIds = Array.from(
    new Set(allAuditRows.map((a) => a.actorId).filter((id): id is string => Boolean(id))),
  );
  const actorRows =
    actorIds.length > 0
      ? await db
          .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
          .from(users)
          .where(inArray(users.id, actorIds))
      : [];
  const actorMap = new Map(
    actorRows.map((a) => [a.id, `${a.firstName} ${a.lastName}`.trim()]),
  );

  const roles = roleRows.map((r) => r.roleKey);
  const fullName = `${userRow.firstName} ${userRow.lastName}`.trim();

  const publishedContent: AdminModerationContentItem[] = [
    ...userPosts.map((p): AdminModerationContentItem => {
      const mType =
        p.mediaType === "image" || p.mediaType === "video" || p.mediaType === "document"
          ? p.mediaType
          : null;
      return {
        id: p.id,
        contentType: "post",
        authorId: userRow.id,
        authorName: fullName,
        authorEmail: userRow.email,
        authorRoles: roles,
        authorStatus: userRow.status,
        kindLabel:
          mType === "video"
            ? "Video Post"
            : mType === "document"
              ? "Document Resource"
              : mType === "image"
                ? "Image Post"
                : p.postType === "resource"
                  ? "Written Resource"
                  : "Community Post",
        topic: p.topic,
        title: p.title,
        body: p.body,
        mediaUrl: p.mediaUrl,
        mediaType: mType,
        externalLink: p.externalLink,
        likesCount: p.likesCount,
        commentsCount: p.commentsCount,
        createdAt: p.createdAt.toISOString(),
      };
    }),
    ...userReels.map((r): AdminModerationContentItem => ({
      id: r.id,
      contentType: "reel",
      authorId: userRow.id,
      authorName: r.mentorName || fullName,
      authorEmail: userRow.email,
      authorRoles: roles,
      authorStatus: userRow.status,
      kindLabel: `Spotlight Reel (${r.durationLabel})`,
      topic: r.topicTag,
      title: r.title,
      body: r.summary,
      mediaUrl: r.videoUrl,
      mediaType: "video",
      externalLink: null,
      likesCount: 0,
      commentsCount: 0,
      createdAt: r.createdAt.toISOString(),
    })),
    ...userResources.map((res): AdminModerationContentItem => ({
      id: res.id,
      contentType: "resource",
      authorId: userRow.id,
      authorName: fullName,
      authorEmail: userRow.email,
      authorRoles: roles,
      authorStatus: userRow.status,
      kindLabel: `Library ${res.resourceType}`,
      topic: res.category || "Learning Library",
      title: res.title,
      body: res.description,
      mediaUrl: res.externalUrl,
      mediaType:
        res.resourceType === "video"
          ? "video"
          : /\.pdf(\?|$)/i.test(res.externalUrl) ||
              res.resourceType === "article" ||
              res.resourceType === "guide" ||
              res.resourceType === "template"
            ? "document"
            : null,
      externalLink: res.externalUrl,
      likesCount: 0,
      commentsCount: 0,
      createdAt: res.createdAt.toISOString(),
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    user: {
      id: userRow.id,
      firstName: userRow.firstName,
      lastName: userRow.lastName,
      email: userRow.email,
      username: userRow.username,
      profileImage: userRow.profileImage,
      status: userRow.status,
      roles,
      emailVerifiedAt: userRow.emailVerifiedAt?.toISOString() ?? null,
      createdAt: userRow.createdAt.toISOString(),
      updatedAt: userRow.updatedAt.toISOString(),
    },
    subscription: subscription
      ? {
          planSlug: subscription.planSlug,
          status: subscription.status,
          billingInterval: subscription.billingInterval,
          provider: subscription.provider,
          currency: subscription.currency,
          currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
        }
      : null,
    mentorProfile: mentorProfile
      ? {
          currentPosition: mentorProfile.currentPosition,
          organisation: mentorProfile.organisation,
          yearsOfExperience: mentorProfile.yearsOfExperience,
          biography: mentorProfile.biography,
          expertiseAreas: mentorProfile.expertiseAreas,
          skills: mentorProfile.skills,
          pricingMode: mentorProfile.pricingMode,
          availabilityStatus: mentorProfile.availabilityStatus,
          verificationStatus: mentorProfile.verificationStatus,
          isFeaturedMentor: mentorProfile.isFeaturedMentor,
          location: mentorProfile.location,
          linkedinUrl: mentorProfile.linkedinUrl,
          portfolioUrl: mentorProfile.portfolioUrl,
          onboardingCompleted: mentorProfile.onboardingCompleted,
        }
      : null,
    menteeProfile: menteeProfile
      ? {
          currentOccupation: menteeProfile.currentOccupation,
          education: menteeProfile.education,
          careerAspirations: menteeProfile.careerAspirations,
          careerInterests: menteeProfile.careerInterests,
          existingSkills: menteeProfile.existingSkills,
          skillsToDevelop: menteeProfile.skillsToDevelop,
          location: menteeProfile.location,
          onboardingCompleted: menteeProfile.onboardingCompleted,
        }
      : null,
    activity: {
      mentorshipsAsMentorCount: userMentorships.filter((m) => m.mentorId === userId).length,
      mentorshipsAsMenteeCount: userMentorships.filter((m) => m.menteeId === userId).length,
      activeMentorshipsCount: userMentorships.filter((m) => m.status === "active").length,
      postsCount: userPosts.length,
      videosCount:
        userReels.length + userPosts.filter((p) => p.mediaType === "video").length,
      resourcesCount:
        userResources.length +
        userPosts.filter((p) => p.postType === "resource" || p.mediaType === "document")
          .length,
      totalLikesReceived: userPosts.reduce((sum, p) => sum + p.likesCount, 0),
      totalCommentsReceived: userPosts.reduce((sum, p) => sum + p.commentsCount, 0),
      openReportsCount: userReports.filter(
        (r) => r.status === "open" || r.status === "under_review",
      ).length,
    },
    publishedContent,
    reportsAgainstUser: userReports.map((r) => ({
      id: r.id,
      reason: r.reason,
      description: r.description,
      status: r.status,
      resolution: r.resolution,
      createdAt: r.createdAt.toISOString(),
    })),
    moderationHistory: allAuditRows.map((log): AdminModerationLogItem => {
      const meta = (log.metadata ?? {}) as Record<string, unknown>;
      return {
        id: log.id,
        actorId: log.actorId,
        actorName: log.actorId ? (actorMap.get(log.actorId) ?? "Admin") : "System",
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        reason: typeof meta.reason === "string" ? meta.reason : null,
        targetLabel:
          typeof meta.targetName === "string"
            ? meta.targetName
            : typeof meta.title === "string"
              ? meta.title
              : null,
        metadata: meta,
        createdAt: log.createdAt.toISOString(),
      };
    }),
  };
}
