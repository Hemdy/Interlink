export const USER_ROLES = [
  "mentee",
  "mentor",
  "admin",
  "super_admin",
  "community_manager",
  "programme_coordinator",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ["active", "suspended", "deactivated"] as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  "registered",
  "reviewed",
  "verified",
  "rejected",
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const SESSION_PREFERENCES = ["online", "in_person", "hybrid"] as const;

export type SessionPreference = (typeof SESSION_PREFERENCES)[number];

export const AVAILABILITY_STATUSES = ["accepting", "paused", "full"] as const;

export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const REQUEST_STATUSES = [
  "pending",
  "info_requested",
  "accepted",
  "rejected",
  "cancelled",
  "expired",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const MENTORSHIP_STATUSES = [
  "active",
  "paused",
  "completed",
  "terminated",
] as const;

export type MentorshipStatus = (typeof MENTORSHIP_STATUSES)[number];

export const GOAL_STATUSES = [
  "not_started",
  "in_progress",
  "submitted_for_review",
  "under_review",
  "completed",
  "overdue",
  "cancelled",
] as const;

export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const MILESTONE_STATUSES = ["pending", "in_progress", "completed"] as const;

export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const SESSION_STATUSES = [
  "proposed",
  "confirmed",
  "rescheduled",
  "completed",
  "cancelled",
  "missed",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SKILL_TYPES = ["existing", "development_priority", "expertise"] as const;

export type SkillType = (typeof SKILL_TYPES)[number];

export const REPORT_REASONS = [
  "harassment",
  "discrimination",
  "fraud",
  "impersonation",
  "misrepresentation",
  "solicitation",
  "unprofessional_conduct",
  "suspicious_message",
  "unsafe_behaviour",
  "inappropriate_content",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ["open", "under_review", "resolved", "dismissed"] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "registration",
  "email_verification",
  "request_received",
  "request_accepted",
  "request_rejected",
  "info_requested",
  "new_message",
  "session_scheduled",
  "session_rescheduled",
  "session_cancelled",
  "session_completed",
  "goal_created",
  "progress_submitted",
  "mentor_feedback",
  "relationship_paused",
  "relationship_completed",
  "verification_changed",
  "report_updated",
  "post_liked",
  "post_commented",
  "new_post",
  "streak_reminder_individual",
  "streak_at_risk_individual",
  "streak_milestone_individual",
  "streak_reminder_partnership",
  "streak_at_risk_partnership",
  "streak_week_completed",
  "streak_milestone_partnership",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const COMMUNITY_POST_TYPES = ["post", "resource", "opportunity", "question"] as const;

export type CommunityPostType = (typeof COMMUNITY_POST_TYPES)[number];

export const PUSH_DELIVERY_STATUSES = ["pending", "retry", "sent", "dead"] as const;

export type PushDeliveryStatus = (typeof PUSH_DELIVERY_STATUSES)[number];

export const RESOURCE_TYPES = ["article", "guide", "template", "video", "link"] as const;

export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const PROFILE_VISIBILITIES = ["public", "members_only", "private"] as const;

export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

export const MENTORSHIP_PRICING_MODES = ["free", "paid", "hybrid"] as const;

export type MentorshipPricingMode = (typeof MENTORSHIP_PRICING_MODES)[number];

export const BILLING_CADENCES = ["free", "hourly", "per_session", "monthly"] as const;

export type BillingCadence = (typeof BILLING_CADENCES)[number];

export const PAYMENT_STATUSES = [
  "not_required",
  "pending_checkout",
  "completed",
  "failed",
  "refunded",
  "cancelled",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const MEMBERSHIP_TIERS = ["free", "plus", "pro", "organisation"] as const;

export type MembershipTier = (typeof MEMBERSHIP_TIERS)[number];

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "cancelled",
  "expired",
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_BILLING_INTERVALS = ["month", "year", "custom"] as const;

export type SubscriptionBillingInterval = (typeof SUBSCRIPTION_BILLING_INTERVALS)[number];

export const MARKETPLACE_TRANSACTION_KINDS = [
  "one_on_one_session",
  "monthly_package",
  "group_mentorship",
  "paid_cohort",
  "subscription",
] as const;

export type MarketplaceTransactionKind = (typeof MARKETPLACE_TRANSACTION_KINDS)[number];

export const PAYOUT_STATUSES = [
  "pending",
  "processing",
  "paid",
  "failed",
  "reversed",
] as const;

export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const SUPPORTED_DISPLAY_CURRENCIES = [
  "USD",
  "NGN",
  "GBP",
  "EUR",
  "CAD",
  "KES",
  "GHS",
  "ZAR",
] as const;

export type SupportedDisplayCurrency = (typeof SUPPORTED_DISPLAY_CURRENCIES)[number];

export const FEATURE_ENTITLEMENT_KEYS = [
  "mentee.basic_discovery",
  "mentee.free_mentorship",
  "mentee.paid_booking",
  "mentee.advanced_matching",
  "mentee.priority_requests",
  "mentee.career_roadmaps",
  "mentee.premium_communities",
  "mentee.exclusive_resources",
  "mentee.workshops",
  "mentee.progress_tracking",
  "mentor.earn_paid_mentorship",
  "mentor.enhanced_profile",
  "mentor.featured_eligible",
  "mentor.advanced_analytics",
  "mentor.mentorship_packages",
  "mentor.booking_management",
  "mentor.group_mentorship_tools",
  "mentor.revenue_insights",
  "mentor.reduced_commission",
  "org.employee_mentorship",
  "org.private_communities",
  "org.programme_management",
  "org.reporting",
] as const;

export type FeatureEntitlementKey = (typeof FEATURE_ENTITLEMENT_KEYS)[number];

export const BASIC_COMMISSION_BPS = 1500;
export const PRO_COMMISSION_BPS = 1200;
export const FREE_COMMISSION_BPS = 0;

export const INTERLINK_COMMISSION_RATE = 0.15;
export const MENTOR_PAYOUT_RATE = 0.85;

export function calculateCommissionSplit(
  grossCents: number,
  commissionBps = BASIC_COMMISSION_BPS,
): {
  grossCents: number;
  platformFeeCents: number;
  mentorPayoutCents: number;
  commissionBps: number;
} {
  const gross = Math.max(0, Math.round(grossCents));
  const safeBps = Math.max(0, Math.min(5000, Math.round(commissionBps)));
  if (gross === 0 || safeBps === 0) {
    return {
      grossCents: gross,
      platformFeeCents: 0,
      mentorPayoutCents: gross,
      commissionBps: 0,
    };
  }
  const platformFeeCents = Math.round((gross * safeBps) / 10_000);
  const mentorPayoutCents = gross - platformFeeCents;
  return {
    grossCents: gross,
    platformFeeCents,
    mentorPayoutCents,
    commissionBps: safeBps,
  };
}

export function calculateMentorshipSplit(
  grossAmountNgn: number,
  commissionBps = BASIC_COMMISSION_BPS,
): {
  grossAmountNgn: number;
  platformFeeNgn: number;
  mentorPayoutNgn: number;
} {
  const split = calculateCommissionSplit(grossAmountNgn, commissionBps);
  return {
    grossAmountNgn: split.grossCents,
    platformFeeNgn: split.platformFeeCents,
    mentorPayoutNgn: split.mentorPayoutCents,
  };
}

export interface SubscriptionPlanDefinition {
  slug: MembershipTier;
  name: string;
  tagline: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  commissionBps: number;
  isCustomPricing: boolean;
  isActive: boolean;
  features: string[];
  entitlementKeys: FeatureEntitlementKey[];
}

export const DEFAULT_SUBSCRIPTION_PLANS: readonly SubscriptionPlanDefinition[] = [
  {
    slug: "free",
    name: "Basic",
    tagline: "Core global community & mentorship marketplace access",
    description:
      "Professional profiles, social feed, messaging, mentor discovery, free mentorship, and paid booking access.",
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: "USD",
    commissionBps: BASIC_COMMISSION_BPS,
    isCustomPricing: false,
    isActive: true,
    features: [
      "Professional profile & social feed (posts, likes, comments)",
      "Direct messaging, voice/video calls & public communities",
      "Mentor discovery, mentorship requests & paid bookings",
      "Mentors can earn on paid sessions without Pro (15% commission)",
    ],
    entitlementKeys: [
      "mentee.basic_discovery",
      "mentee.free_mentorship",
      "mentee.paid_booking",
      "mentor.earn_paid_mentorship",
    ],
  },
  {
    slug: "plus",
    name: "Interlink Plus",
    tagline: "For mentees and career-focused members",
    description:
      "Accelerate growth with intelligent mentor matching, priority requests, guided career roadmaps, and workshops.",
    monthlyPriceCents: 499,
    annualPriceCents: 4999,
    currency: "USD",
    commissionBps: BASIC_COMMISSION_BPS,
    isCustomPricing: false,
    isActive: true,
    features: [
      "Advanced mentor matching & compatibility insights",
      "Priority mentorship requests queue placement",
      "Structured career roadmaps & progress tracking",
      "Premium communities, exclusive resources & live workshops",
    ],
    entitlementKeys: [
      "mentee.basic_discovery",
      "mentee.free_mentorship",
      "mentee.paid_booking",
      "mentee.advanced_matching",
      "mentee.priority_requests",
      "mentee.career_roadmaps",
      "mentee.premium_communities",
      "mentee.exclusive_resources",
      "mentee.workshops",
      "mentee.progress_tracking",
      "mentor.earn_paid_mentorship",
    ],
  },
  {
    slug: "pro",
    name: "Interlink Pro",
    tagline: "For mentors and professional creators",
    description:
      "Lower 12% marketplace commission, featured mentor eligibility, mentorship packages, group cohorts, and analytics.",
    monthlyPriceCents: 999,
    annualPriceCents: 9999,
    currency: "USD",
    commissionBps: PRO_COMMISSION_BPS,
    isCustomPricing: false,
    isActive: true,
    features: [
      "Reduced 12% commission (keep 88% of paid sessions, packages & cohorts)",
      "Enhanced mentor profile & featured mentor eligibility",
      "Mentorship packages, booking management & group cohort tools",
      "Advanced analytics, revenue insights & all Plus mentee benefits",
    ],
    entitlementKeys: [
      "mentee.basic_discovery",
      "mentee.free_mentorship",
      "mentee.paid_booking",
      "mentee.advanced_matching",
      "mentee.priority_requests",
      "mentee.career_roadmaps",
      "mentee.premium_communities",
      "mentee.exclusive_resources",
      "mentee.workshops",
      "mentee.progress_tracking",
      "mentor.earn_paid_mentorship",
      "mentor.enhanced_profile",
      "mentor.featured_eligible",
      "mentor.advanced_analytics",
      "mentor.mentorship_packages",
      "mentor.booking_management",
      "mentor.group_mentorship_tools",
      "mentor.revenue_insights",
      "mentor.reduced_commission",
    ],
  },
  {
    slug: "organisation",
    name: "Organisations",
    tagline: "Custom enterprise & institutional mentorship programmes",
    description:
      "Employee mentorship, private communities, cohort programme management, and executive outcomes reporting.",
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: "USD",
    commissionBps: PRO_COMMISSION_BPS,
    isCustomPricing: true,
    isActive: true,
    features: [
      "Dedicated employee & institutional mentorship matching",
      "Private branded communities & cohort spaces",
      "Programme administration, seat management & SLA",
      "Executive participation & outcome reporting",
    ],
    entitlementKeys: [
      "mentee.basic_discovery",
      "mentee.free_mentorship",
      "mentee.paid_booking",
      "mentee.advanced_matching",
      "mentee.priority_requests",
      "mentee.career_roadmaps",
      "mentee.premium_communities",
      "mentee.exclusive_resources",
      "mentee.workshops",
      "mentee.progress_tracking",
      "mentor.earn_paid_mentorship",
      "mentor.enhanced_profile",
      "mentor.featured_eligible",
      "mentor.advanced_analytics",
      "mentor.mentorship_packages",
      "mentor.booking_management",
      "mentor.group_mentorship_tools",
      "mentor.revenue_insights",
      "mentor.reduced_commission",
      "org.employee_mentorship",
      "org.private_communities",
      "org.programme_management",
      "org.reporting",
    ],
  },
];

export interface ResolvedUserEntitlements {
  userId: string;
  roles: UserRole[];
  canActAsMentor: boolean;
  canActAsMentee: boolean;
  effectivePlanSlug: MembershipTier;
  effectivePlanName: string;
  subscriptionStatus: SubscriptionStatus | "free";
  billingInterval: SubscriptionBillingInterval | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  hasPaidAccess: boolean;
  commissionBps: number;
  mentorSharePercent: number;
  commissionPercent: number;
  organisation: {
    id: string;
    name: string;
    role: string;
  } | null;
  features: FeatureEntitlementKey[];
}

export const ADMIN_ROLES: readonly UserRole[] = [
  "admin",
  "super_admin",
  "community_manager",
  "programme_coordinator",
];

export interface SessionUser {
  id: string;
  email: string;
  username: string | null;
  firstName: string;
  lastName: string;
  profileImage: string | null;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  roles: UserRole[];
  primaryRole: UserRole;
  onboardingCompleted: boolean;
}

export type MentorConnectionState =
  | "available"
  | "pending_request"
  | "connected"
  | "capacity_reached"
  | "unavailable"
  | "self";

export const MENTOR_CONNECTION_TOASTS = {
  pending_request: "Mentorship request already sent. Awaiting acceptance.",
  connected: "This is your mentor.",
  capacity_reached: "This mentor has reached their maximum mentee capacity.",
  unavailable: "This mentor is not currently accepting new mentorship requests.",
  self: "You cannot send a mentorship request to yourself.",
} as const;

export function resolveMentorConnectionState(params: {
  viewerUserId?: string | null;
  mentorUserId: string;
  availabilityStatus: string;
  activeMenteeCount: number;
  maximumMentees: number;
  isPendingRequest: boolean;
  isConnected: boolean;
}): MentorConnectionState {
  if (params.viewerUserId && params.viewerUserId === params.mentorUserId) {
    return "self";
  }
  if (params.isConnected) {
    return "connected";
  }
  if (params.isPendingRequest) {
    return "pending_request";
  }
  if (params.availabilityStatus !== "accepting") {
    return "unavailable";
  }
  if (params.activeMenteeCount >= params.maximumMentees) {
    return "capacity_reached";
  }
  return "available";
}

export interface PublicMentorSummary {
  userId: string;
  firstName: string;
  lastName: string;
  profileImage: string | null;
  currentPosition: string;
  organisation: string | null;
  industryName: string | null;
  industryId: string | null;
  yearsOfExperience: number;
  biography: string;
  expertiseTags: string[];
  mentorshipInterests?: string[];
  mentorshipApproach?: string | null;
  mentorshipGoals?: string | null;
  targetMenteeTypes?: string[];
  expectedMenteeOutcomes?: string | null;
  languages: string[];
  availabilityStatus: AvailabilityStatus;
  verificationStatus: VerificationStatus;
  sessionPreference: SessionPreference;
  maximumMentees: number;
  activeMenteeCount: number;
  pricingMode: MentorshipPricingMode;
  offersFreeMentorship: boolean;
  pricingCurrency?: string;
  hourlyRateCents?: number | null;
  sessionRateCents?: number | null;
  monthlyRateCents?: number | null;
  hourlyRateNgn: number | null;
  sessionRateNgn: number | null;
  monthlyRateNgn: number | null;
  isFeaturedMentor?: boolean;
  mentorPlanSlug?: MembershipTier;
  profileCompletion: number;
  location: string | null;
  updatedAt: string;
  isSaved?: boolean;
  connectionState?: MentorConnectionState;
  connectedMentorshipId?: string | null;
  matchScore?: number;
  matchReasons?: string[];
}

export const EVENT_CATEGORIES = ["workshop", "event", "opportunity", "promotion"] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface MentorReelItem {
  id: string;
  mentorId: string | null;
  mentorName: string;
  profession: string;
  careerPath: string;
  title: string;
  summary: string;
  videoUrl: string;
  posterImageUrl: string | null;
  durationLabel: string;
  topicTag: string;
  createdAt: string;
}

export interface PlatformEventItem {
  id: string;
  title: string;
  category: EventCategory;
  summary: string;
  imageUrl: string;
  eventDate: string | null;
  locationOrFormat: string;
  ctaLabel: string;
  ctaUrl: string | null;
  isFeatured: boolean;
  registrationCount?: number;
  isRegistered?: boolean;
}

export interface MentorshipGroupSummary {
  id: string;
  mentorId: string;
  mentorName: string;
  mentorImage: string | null;
  name: string;
  description: string;
  topic: string;
  groupKind?: "community" | "cohort";
  isPaid?: boolean;
  priceCents?: number;
  currency?: string;
  isPremiumOnly?: boolean;
  inviteCode?: string | null;
  isDiscoverable: boolean;
  requireApproval: boolean;
  maxMembers: number;
  activeMemberCount: number;
  pendingMemberCount: number;
  viewerRole: "admin" | "member" | null;
  viewerStatus: "active" | "pending" | null;
  activeCallRoomUrl: string | null;
  activeCallTitle: string | null;
  activeCallScheduledFor: string | null;
  activeCallStartedAt: string | null;
  updatedAt: string;
}

export const STREAK_SCOPES = ["individual", "partnership"] as const;
export type StreakScope = (typeof STREAK_SCOPES)[number];

export const STREAK_HEALTH_STATES = [
  "new",
  "active",
  "at_risk",
  "paused",
  "ended",
  "expired",
] as const;
export type StreakHealthState = (typeof STREAK_HEALTH_STATES)[number];

export const INDIVIDUAL_STREAK_ACTIVITY_TYPES = [
  "learning_task_completed",
  "personal_goal_completed",
  "learning_reflection_submitted",
  "learning_module_completed",
  "progress_update_submitted",
  "educational_activity_completed",
] as const;
export type IndividualStreakActivityType =
  (typeof INDIVIDUAL_STREAK_ACTIVITY_TYPES)[number];

export const PARTNERSHIP_MENTOR_ACTIVITY_TYPES = [
  "assignment_reviewed",
  "assignment_feedback_provided",
  "mentorship_session_completed",
  "mentee_progress_reviewed",
  "milestone_approved",
] as const;
export type PartnershipMentorActivityType =
  (typeof PARTNERSHIP_MENTOR_ACTIVITY_TYPES)[number];

export const PARTNERSHIP_MENTEE_ACTIVITY_TYPES = [
  "assignment_submitted",
  "mentorship_session_attended",
  "progress_update_submitted",
  "feedback_reflection_submitted",
  "milestone_completed",
] as const;
export type PartnershipMenteeActivityType =
  (typeof PARTNERSHIP_MENTEE_ACTIVITY_TYPES)[number];

export const PARTNERSHIP_STREAK_ACTIVITY_TYPES = [
  ...PARTNERSHIP_MENTOR_ACTIVITY_TYPES,
  ...PARTNERSHIP_MENTEE_ACTIVITY_TYPES,
] as const;
export type PartnershipStreakActivityType =
  (typeof PARTNERSHIP_STREAK_ACTIVITY_TYPES)[number];

export interface StreakMilestoneDefinition {
  key: string;
  scope: StreakScope;
  threshold: number;
  unit: "days" | "weeks";
  title: string;
  description: string;
}

export const INDIVIDUAL_STREAK_MILESTONES: readonly StreakMilestoneDefinition[] = [
  {
    key: "ind_3d",
    scope: "individual",
    threshold: 3,
    unit: "days",
    title: "Getting Started",
    description: "Completed 3 consecutive days of intentional learning.",
  },
  {
    key: "ind_7d",
    scope: "individual",
    threshold: 7,
    unit: "days",
    title: "Consistency Starter",
    description: "Sustained a full 7-day personal growth streak.",
  },
  {
    key: "ind_14d",
    scope: "individual",
    threshold: 14,
    unit: "days",
    title: "Growth Mindset",
    description: "Built two consecutive weeks of daily development.",
  },
  {
    key: "ind_30d",
    scope: "individual",
    threshold: 30,
    unit: "days",
    title: "Dedicated Learner",
    description: "Maintained 30 straight days of verified learning.",
  },
  {
    key: "ind_60d",
    scope: "individual",
    threshold: 60,
    unit: "days",
    title: "Growth Champion",
    description: "Reached 60 consecutive days of structured progress.",
  },
  {
    key: "ind_100d",
    scope: "individual",
    threshold: 100,
    unit: "days",
    title: "Unstoppable",
    description: "Logged 100 consecutive calendar days of growth.",
  },
  {
    key: "ind_365d",
    scope: "individual",
    threshold: 365,
    unit: "days",
    title: "Legendary Growth",
    description: "Completed an entire year of unbroken daily learning.",
  },
];

export const PARTNERSHIP_STREAK_MILESTONES: readonly StreakMilestoneDefinition[] = [
  {
    key: "part_1w",
    scope: "partnership",
    threshold: 1,
    unit: "weeks",
    title: "First Connection",
    description: "Both mentor and mentee contributed in the same week.",
  },
  {
    key: "part_2w",
    scope: "partnership",
    threshold: 2,
    unit: "weeks",
    title: "Building Momentum",
    description: "Completed 2 consecutive weeks of shared mentorship momentum.",
  },
  {
    key: "part_4w",
    scope: "partnership",
    threshold: 4,
    unit: "weeks",
    title: "Consistent Partners",
    description: "Maintained 4 consecutive weeks of mutual accountability.",
  },
  {
    key: "part_8w",
    scope: "partnership",
    threshold: 8,
    unit: "weeks",
    title: "Growth Partners",
    description: "Sustained 8 weeks of active mentor–mentee collaboration.",
  },
  {
    key: "part_12w",
    scope: "partnership",
    threshold: 12,
    unit: "weeks",
    title: "Strong Connection",
    description: "Completed a full 12-week mentorship cycle together.",
  },
  {
    key: "part_26w",
    scope: "partnership",
    threshold: 26,
    unit: "weeks",
    title: "Exceptional Partnership",
    description: "Reached 26 consecutive weeks of shared progress.",
  },
  {
    key: "part_52w",
    scope: "partnership",
    threshold: 52,
    unit: "weeks",
    title: "Year of Growth",
    description: "Completed 52 consecutive weeks of dedicated mentorship.",
  },
];

export interface StreakAchievementItem {
  id: string;
  scope: StreakScope;
  mentorshipId: string | null;
  milestoneKey: string;
  title: string;
  threshold: number;
  achievedAt: string;
  partnerName?: string | null;
}

export interface IndividualStreakSummary {
  currentStreak: number;
  longestStreak: number;
  totalQualifiedDays: number;
  timezone: string;
  completedToday: boolean;
  todayDateKey: string;
  todayActivityCount: number;
  lastQualifiedDate: string | null;
  lastActivityAt: string | null;
  status: StreakHealthState;
  statusExplanation: string;
  nextMilestone: StreakMilestoneDefinition | null;
  progressToNextPercent: number;
}

export interface PartnershipWeekSummary {
  weekStartDate: string;
  weekEndDate: string;
  mentorContributed: boolean;
  menteeContributed: boolean;
  weekCompleted: boolean;
  isPausedWeek: boolean;
  mentorFirstActivityAt: string | null;
  menteeFirstActivityAt: string | null;
  completedAt: string | null;
}

export interface PartnershipStreakSummary {
  mentorshipId: string;
  mentorshipStatus: MentorshipStatus;
  viewerRole: "mentor" | "mentee";
  partnerId: string;
  partnerName: string;
  partnerImage: string | null;
  timezone: string;
  currentStreak: number;
  longestStreak: number;
  totalCompletedWeeks: number;
  lastCompletedWeekStart: string | null;
  lastActivityAt: string | null;
  status: StreakHealthState;
  statusExplanation: string;
  currentWeek: PartnershipWeekSummary;
  nextMilestone: StreakMilestoneDefinition | null;
  progressToNextPercent: number;
  recentWeeks: PartnershipWeekSummary[];
}

export interface StreakActivityItem {
  id: string;
  scope: StreakScope;
  mentorshipId: string | null;
  participantRole: "self" | "mentor" | "mentee";
  activityType: string;
  sourceEntityType: string;
  sourceEntityId: string | null;
  periodKey: string;
  occurredAt: string;
  label: string;
  partnerName?: string | null;
}

export interface StreakNotificationSettingsItem {
  timezone: string;
  individualRemindersEnabled: boolean;
  individualAtRiskEnabled: boolean;
  individualMilestoneEnabled: boolean;
  partnershipRemindersEnabled: boolean;
  partnershipAtRiskEnabled: boolean;
  partnershipCompletedEnabled: boolean;
  partnershipMilestoneEnabled: boolean;
  reminderHourLocal: number;
}

export interface StreakCalendarDay {
  dateKey: string;
  count: number;
  qualified: boolean;
}

export interface StreakDashboardSummary {
  individual: IndividualStreakSummary;
  featuredPartnership: PartnershipStreakSummary | null;
  activePartnershipsCount: number;
  totalPartnershipsCount: number;
}

export interface StreakDetailsPayload {
  individual: IndividualStreakSummary;
  partnerships: PartnershipStreakSummary[];
  calendarDays: StreakCalendarDay[];
  activities: StreakActivityItem[];
  achievements: StreakAchievementItem[];
  settings: StreakNotificationSettingsItem;
}
