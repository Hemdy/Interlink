import { eq } from "drizzle-orm";
import {
  getDb,
  isDatabaseConfigured,
  menteeProfiles,
  mentorProfiles,
  organisationMembers,
  organisations,
  subscriptionPlans,
  userRoles,
  userSubscriptions,
} from "@interlink/database";
import {
  BASIC_COMMISSION_BPS,
  DEFAULT_SUBSCRIPTION_PLANS,
  PRO_COMMISSION_BPS,
  type FeatureEntitlementKey,
  type MembershipTier,
  type ResolvedUserEntitlements,
  type SubscriptionBillingInterval,
  type SubscriptionPlanDefinition,
  type SubscriptionStatus,
  type UserRole,
} from "@interlink/types";

export interface PlanRecord extends SubscriptionPlanDefinition {
  id: string;
  stripeMonthlyPriceId: string | null;
  stripeAnnualPriceId: string | null;
  paystackMonthlyPlanCode: string | null;
  paystackAnnualPlanCode: string | null;
  updatedAt: string;
}

const PLAN_ORDER: Record<MembershipTier, number> = {
  free: 0,
  plus: 1,
  pro: 2,
  organisation: 3,
};

function defaultPlanRecords(): PlanRecord[] {
  return DEFAULT_SUBSCRIPTION_PLANS.map((p) => ({
    ...p,
    id: p.slug,
    stripeMonthlyPriceId: null,
    stripeAnnualPriceId: null,
    paystackMonthlyPlanCode: null,
    paystackAnnualPlanCode: null,
    updatedAt: new Date(0).toISOString(),
  }));
}

export async function listSubscriptionPlans(): Promise<PlanRecord[]> {
  if (!isDatabaseConfigured()) {
    return defaultPlanRecords();
  }

  try {
    const db = getDb();
    let rows = await db.select().from(subscriptionPlans);

    if (rows.length === 0) {
      await db
        .insert(subscriptionPlans)
        .values(
          DEFAULT_SUBSCRIPTION_PLANS.map((plan) => ({
            slug: plan.slug,
            name: plan.name,
            tagline: plan.tagline,
            description: plan.description,
            monthlyPriceCents: plan.monthlyPriceCents,
            annualPriceCents: plan.annualPriceCents,
            currency: plan.currency,
            commissionBps: plan.commissionBps,
            isCustomPricing: plan.isCustomPricing,
            isActive: plan.isActive,
            featuresJson: plan.features,
            entitlementKeys: plan.entitlementKeys,
          })),
        )
        .onConflictDoNothing();
      rows = await db.select().from(subscriptionPlans);
    }

    return rows
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        tagline: r.tagline,
        description: r.description,
        monthlyPriceCents: r.monthlyPriceCents,
        annualPriceCents: r.annualPriceCents,
        currency: r.currency,
        commissionBps: r.commissionBps,
        isCustomPricing: r.isCustomPricing,
        isActive: r.isActive,
        features: r.featuresJson,
        entitlementKeys: r.entitlementKeys as FeatureEntitlementKey[],
        stripeMonthlyPriceId: r.stripeMonthlyPriceId,
        stripeAnnualPriceId: r.stripeAnnualPriceId,
        paystackMonthlyPlanCode: r.paystackMonthlyPlanCode,
        paystackAnnualPlanCode: r.paystackAnnualPlanCode,
        updatedAt: r.updatedAt.toISOString(),
      }))
      .sort((a, b) => (PLAN_ORDER[a.slug] ?? 99) - (PLAN_ORDER[b.slug] ?? 99));
  } catch (err) {
    console.warn(
      "listSubscriptionPlans falling back to default plans:",
      err instanceof Error ? err.message : "unknown error",
    );
    return defaultPlanRecords();
  }
}

export async function getPlanBySlug(slug: MembershipTier): Promise<PlanRecord | null> {
  const plans = await listSubscriptionPlans();
  return plans.find((p) => p.slug === slug) ?? null;
}

export function isSubscriptionGrantingPaidAccess(params: {
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
}): boolean {
  const now = new Date();
  if (params.status === "active") {
    return !params.currentPeriodEnd || params.currentPeriodEnd > now;
  }
  if (params.status === "trialing") {
    if (params.trialEndsAt && params.trialEndsAt <= now) return false;
    return !params.currentPeriodEnd || params.currentPeriodEnd > now;
  }
  // Cancelled subscriptions preserve paid access until the end of the billing period
  if (params.status === "cancelled") {
    return Boolean(params.currentPeriodEnd && params.currentPeriodEnd > now);
  }
  return false;
}

function defaultFreeEntitlements(userId: string): ResolvedUserEntitlements {
  const defaultFree = DEFAULT_SUBSCRIPTION_PLANS[0]!;
  return {
    userId,
    roles: ["mentee"],
    canActAsMentor: false,
    canActAsMentee: true,
    effectivePlanSlug: "free",
    effectivePlanName: defaultFree.name,
    subscriptionStatus: "free",
    billingInterval: null,
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
    trialEndsAt: null,
    hasPaidAccess: false,
    commissionBps: BASIC_COMMISSION_BPS,
    mentorSharePercent: 85,
    commissionPercent: 15,
    organisation: null,
    features: [...defaultFree.entitlementKeys],
  };
}

export async function resolveUserEntitlements(
  userId: string,
): Promise<ResolvedUserEntitlements> {
  const defaultFree = DEFAULT_SUBSCRIPTION_PLANS[0]!;
  if (!isDatabaseConfigured()) {
    return defaultFreeEntitlements(userId);
  }

  try {
    const db = getDb();
    const [roleRows, mentorProfileRows, menteeProfileRows, subRows, orgMembershipRows, plans] =
      await Promise.all([
      db
        .select({ roleKey: userRoles.roleKey })
        .from(userRoles)
        .where(eq(userRoles.userId, userId)),
      db
        .select({ id: mentorProfiles.id })
        .from(mentorProfiles)
        .where(eq(mentorProfiles.userId, userId))
        .limit(1),
      db
        .select({ id: menteeProfiles.id })
        .from(menteeProfiles)
        .where(eq(menteeProfiles.userId, userId))
        .limit(1),
      db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, userId))
        .limit(1),
      db
        .select({
          orgId: organisations.id,
          orgName: organisations.name,
          orgStatus: organisations.status,
          orgPeriodEnd: organisations.currentPeriodEnd,
          memberRole: organisationMembers.role,
        })
        .from(organisationMembers)
        .innerJoin(organisations, eq(organisationMembers.organisationId, organisations.id))
        .where(eq(organisationMembers.userId, userId)),
      listSubscriptionPlans(),
    ]);

  const roles = roleRows.map((r) => r.roleKey as UserRole);
  const canActAsMentor = roles.includes("mentor") || mentorProfileRows.length > 0;
  const canActAsMentee =
    roles.includes("mentee") || menteeProfileRows.length > 0 || !canActAsMentor;

  const activeOrg = orgMembershipRows.find((o) =>
    isSubscriptionGrantingPaidAccess({
      status: o.orgStatus,
      currentPeriodEnd: o.orgPeriodEnd,
      trialEndsAt: null,
    }),
  );

  const sub = subRows[0] ?? null;
  const subGrantsPaid = sub
    ? isSubscriptionGrantingPaidAccess({
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd,
        trialEndsAt: sub.trialEndsAt,
      })
    : false;

  let effectivePlanSlug: MembershipTier = "free";
  if (activeOrg) {
    effectivePlanSlug = "organisation";
  } else if (sub && subGrantsPaid && sub.planSlug !== "free") {
    effectivePlanSlug = sub.planSlug;
  }

  const effectivePlan =
    plans.find((p) => p.slug === effectivePlanSlug) ??
    plans.find((p) => p.slug === "free") ??
    defaultFree;

  const features = new Set<FeatureEntitlementKey>(effectivePlan.entitlementKeys);

  // Preserve free-tier marketplace participation for dual-role users regardless of primary role
  features.add("mentee.basic_discovery");
  features.add("mentee.free_mentorship");
  features.add("mentee.paid_booking");
  features.add("mentor.earn_paid_mentorship");

  const hasReducedCommission = features.has("mentor.reduced_commission");
  const commissionBps = hasReducedCommission
    ? Math.min(effectivePlan.commissionBps || PRO_COMMISSION_BPS, PRO_COMMISSION_BPS)
    : effectivePlan.commissionBps || BASIC_COMMISSION_BPS;
  const commissionPercent = Number((commissionBps / 100).toFixed(2));
  const mentorSharePercent = Number((100 - commissionPercent).toFixed(2));

  let subscriptionStatus: SubscriptionStatus | "free" = "free";
  if (activeOrg) {
    subscriptionStatus = activeOrg.orgStatus;
  } else if (sub && sub.planSlug !== "free") {
    if (
      (sub.status === "active" || sub.status === "trialing" || sub.status === "cancelled") &&
      !subGrantsPaid
    ) {
      subscriptionStatus = "expired";
    } else {
      subscriptionStatus = sub.status;
    }
  }

  return {
    userId,
    roles,
    canActAsMentor,
    canActAsMentee,
    effectivePlanSlug,
    effectivePlanName: effectivePlan.name,
    subscriptionStatus,
    billingInterval: (sub?.billingInterval as SubscriptionBillingInterval | undefined) ?? null,
    cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
    currentPeriodEnd:
      activeOrg?.orgPeriodEnd?.toISOString() ??
      sub?.currentPeriodEnd?.toISOString() ??
      null,
    trialEndsAt: sub?.trialEndsAt?.toISOString() ?? null,
    hasPaidAccess: Boolean(activeOrg || (sub && subGrantsPaid && sub.planSlug !== "free")),
    commissionBps,
    mentorSharePercent,
    commissionPercent,
      organisation: activeOrg
        ? {
            id: activeOrg.orgId,
            name: activeOrg.orgName,
            role: activeOrg.memberRole,
          }
        : null,
      features: Array.from(features),
    };
  } catch (err) {
    console.warn(
      "resolveUserEntitlements falling back to free tier:",
      err instanceof Error ? err.message : "unknown error",
    );
    return defaultFreeEntitlements(userId);
  }
}

export function hasEntitlement(
  entitlements: ResolvedUserEntitlements | null | undefined,
  key: FeatureEntitlementKey,
): boolean {
  if (!entitlements) return false;
  return entitlements.features.includes(key);
}

export async function resolveMentorCommissionBps(mentorUserId: string): Promise<number> {
  const entitlements = await resolveUserEntitlements(mentorUserId);
  return entitlements.commissionBps;
}
