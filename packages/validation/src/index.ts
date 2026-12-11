import { z } from "zod";
import {
  ACCOUNT_STATUSES,
  AVAILABILITY_STATUSES,
  BILLING_CADENCES,
  COMMUNITY_POST_TYPES,
  FEATURE_ENTITLEMENT_KEYS,
  GOAL_STATUSES,
  MARKETPLACE_TRANSACTION_KINDS,
  MEMBERSHIP_TIERS,
  MENTORSHIP_PRICING_MODES,
  MENTORSHIP_STATUSES,
  MILESTONE_STATUSES,
  NOTIFICATION_TYPES,
  PAYOUT_STATUSES,
  PROFILE_VISIBILITIES,
  REPORT_REASONS,
  REPORT_STATUSES,
  RESOURCE_TYPES,
  SESSION_PREFERENCES,
  SESSION_STATUSES,
  SUBSCRIPTION_BILLING_INTERVALS,
  SUBSCRIPTION_STATUSES,
  SUPPORTED_DISPLAY_CURRENCIES,
  USER_ROLES,
  VERIFICATION_STATUSES,
} from "@interlink/types";

export const userRoleSchema = z.enum(USER_ROLES);
export const communityPostTypeSchema = z.enum(COMMUNITY_POST_TYPES);
export const publicRegistrationRoleSchema = z.enum(["mentee", "mentor"]);
export const accountStatusSchema = z.enum(ACCOUNT_STATUSES);
export const verificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const sessionPreferenceSchema = z.enum(SESSION_PREFERENCES);
export const availabilityStatusSchema = z.enum(AVAILABILITY_STATUSES);
export const mentorshipStatusSchema = z.enum(MENTORSHIP_STATUSES);
export const pricingModeSchema = z.enum(MENTORSHIP_PRICING_MODES);
export const billingCadenceSchema = z.enum(BILLING_CADENCES);
export const membershipTierSchema = z.enum(MEMBERSHIP_TIERS);
export const subscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);
export const subscriptionBillingIntervalSchema = z.enum(SUBSCRIPTION_BILLING_INTERVALS);
export const marketplaceTransactionKindSchema = z.enum(MARKETPLACE_TRANSACTION_KINDS);
export const payoutStatusSchema = z.enum(PAYOUT_STATUSES);
export const displayCurrencySchema = z.enum(SUPPORTED_DISPLAY_CURRENCIES);
export const entitlementKeySchema = z.enum(FEATURE_ENTITLEMENT_KEYS);
export const goalStatusSchema = z.enum(GOAL_STATUSES);
export const milestoneStatusSchema = z.enum(MILESTONE_STATUSES);
export const sessionStatusSchema = z.enum(SESSION_STATUSES);
export const reportReasonSchema = z.enum(REPORT_REASONS);
export const reportStatusSchema = z.enum(REPORT_STATUSES);
export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export const resourceTypeSchema = z.enum(RESOURCE_TYPES);
export const profileVisibilitySchema = z.enum(PROFILE_VISIBILITIES);

export const emailSchema = z
  .string()
  .trim()
  .email("Please enter a valid email address.")
  .max(320)
  .transform((email) => email.toLowerCase());

export const uuidSchema = z.string().uuid();

export const mediaReferenceSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (val) =>
      val.startsWith("/api/v1/storage/file?key=") ||
      val.startsWith("/images/") ||
      /^https?:\/\/.+/i.test(val),
    "Provide an uploaded file or valid http(s) URL.",
  );

export const databaseUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith("postgres://") || value.startsWith("postgresql://"), {
    message: "Expected a PostgreSQL connection URL",
  });

export const databaseEnvironmentSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
});

export const objectStorageEnvironmentSchema = z.object({
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_ENDPOINT_URL_S3: z.string().url(),
  AWS_REGION: z.string().min(1),
});

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be 128 characters or fewer.");

export const registerSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required.").max(100),
    lastName: z.string().trim().min(1, "Last name is required.").max(100),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    role: publicRegistrationRoleSchema.default("mentee"),
    acceptPolicies: z.boolean().optional().default(true),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Email or username is required.").max(320),
  password: z.string().min(1, "Password is required.").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(10, "Invalid reset token."),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(10, "Invalid verification token."),
});

export const accountUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9_.-]+$/, "Username may only contain letters, numbers, dots, underscores, and hyphens.")
    .optional()
    .nullable(),
  profileImage: z.string().trim().url().max(1000).optional().nullable(),
});

export const mentorProfileSchema = z
  .object({
    biography: z.string().trim().min(20, "Please write at least 20 characters about your experience.").max(3000),
    currentPosition: z.string().trim().min(2, "Current position is required.").max(150),
    organisation: z.string().trim().max(150).optional().nullable(),
    industryId: uuidSchema.optional().nullable(),
    yearsOfExperience: z.coerce.number().int().min(0).max(70),
    qualifications: z.string().trim().max(1000).optional().nullable(),
    expertiseAreas: z.array(z.string().trim().min(1).max(80)).min(1, "Select at least one area of expertise.").max(20),
    skills: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
    mentorshipInterests: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    languages: z.array(z.string().trim().min(1).max(50)).min(1, "Add at least one spoken language.").max(10),
    location: z.string().trim().max(120).optional().nullable(),
    linkedinUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
    portfolioUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
    mentorshipApproach: z.string().trim().max(2000).optional().nullable(),
    mentorshipGoals: z.string().trim().max(2000).optional().nullable(),
    targetMenteeTypes: z.array(z.string().trim().min(1).max(80)).max(15).default([]),
    expectedMenteeOutcomes: z.string().trim().max(2000).optional().nullable(),
    sessionPreference: sessionPreferenceSchema.default("online"),
    availabilityStatus: availabilityStatusSchema.default("accepting"),
    maximumMentees: z.coerce.number().int().min(1).max(25).default(3),
    pricingMode: pricingModeSchema.default("free"),
    offersFreeMentorship: z.boolean().default(true),
    pricingCurrency: displayCurrencySchema.default("USD"),
    hourlyRateCents: z.coerce.number().int().min(100).max(1000000).optional().nullable(),
    sessionRateCents: z.coerce.number().int().min(100).max(1000000).optional().nullable(),
    monthlyRateCents: z.coerce.number().int().min(100).max(5000000).optional().nullable(),
    hourlyRateNgn: z.coerce.number().int().min(1000).max(5000000).optional().nullable(),
    sessionRateNgn: z.coerce.number().int().min(1000).max(5000000).optional().nullable(),
    monthlyRateNgn: z.coerce.number().int().min(1000).max(10000000).optional().nullable(),
    visibility: profileVisibilitySchema.default("public"),
    onboardingCompleted: z.boolean().optional(),
    verificationNotes: z.string().trim().max(1000).optional().nullable(),
  })
  .refine(
    (data) => {
      if (data.pricingMode === "free") return true;
      return Boolean(
        data.hourlyRateCents ||
          data.sessionRateCents ||
          data.monthlyRateCents ||
          data.hourlyRateNgn ||
          data.sessionRateNgn ||
          data.monthlyRateNgn,
      );
    },
    {
      message: "Set at least one rate (hourly, per-session, or monthly) when paid mentorship is enabled.",
      path: ["sessionRateCents"],
    },
  );

export const menteeProfileSchema = z.object({
  education: z.string().trim().max(300).optional().nullable(),
  currentOccupation: z.string().trim().min(2, "Current occupation or study status is required.").max(150),
  industryInterestId: uuidSchema.optional().nullable(),
  careerInterests: z.array(z.string().trim().min(1).max(80)).min(1, "Select at least one career interest.").max(20),
  careerAspirations: z.string().trim().min(15, "Describe your career aspirations.").max(2000),
  existingSkills: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  skillsToDevelop: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  currentChallenges: z.string().trim().max(2000).optional().nullable(),
  mentorshipExpectations: z.string().trim().max(2000).optional().nullable(),
  learningObjectives: z.string().trim().max(2000).optional().nullable(),
  preferredLanguage: z.string().trim().min(2).max(50).default("English"),
  sessionPreference: sessionPreferenceSchema.default("online"),
  location: z.string().trim().max(120).optional().nullable(),
  visibility: profileVisibilitySchema.default("members_only"),
  onboardingCompleted: z.boolean().optional(),
});

export const mentorAvailabilitySlotSchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format."),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format."),
  timezone: z.string().trim().min(2).max(80).default("Africa/Lagos"),
  isActive: z.boolean().default(true),
});

export const mentorAvailabilityUpdateSchema = z.object({
  availabilityStatus: availabilityStatusSchema.optional(),
  maximumMentees: z.coerce.number().int().min(1).max(25).optional(),
  slots: z.array(mentorAvailabilitySlotSchema).max(21),
});

export const createMentorshipRequestSchema = z.object({
  mentorId: uuidSchema,
  introductionMessage: z.string().trim().min(20, "Please write a brief introduction (at least 20 characters).").max(2000),
  careerObjective: z.string().trim().min(10, "State your career objective.").max(1000),
  reasonForSelection: z.string().trim().min(10, "Explain why you selected this mentor.").max(1000),
  expectedOutcome: z.string().trim().min(10, "Describe your expected outcomes.").max(1000),
  preferredDuration: z.string().trim().min(2).max(80).default("3 months"),
  relevantBackground: z.string().trim().max(1500).optional().nullable(),
  sessionPreference: sessionPreferenceSchema.default("online"),
  billingCadence: billingCadenceSchema.default("free"),
  isPriorityRequest: z.boolean().default(false),
  selectedSlotSummary: z.string().trim().max(160).optional().nullable(),
});

export const membershipInterestSchema = z.object({
  tier: membershipTierSchema,
  email: emailSchema,
  fullName: z.string().trim().min(2, "Full name is required.").max(160),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const checkoutSettlementSchema = z.object({
  action: z.enum(["mark_completed", "cancel"]).default("mark_completed"),
  providerReference: z.string().trim().max(140).optional().nullable(),
});

export const respondMentorshipRequestSchema = z.object({
  notes: z.string().trim().max(1000).optional().nullable(),
  initialMessage: z.string().trim().max(3000).optional().nullable(),
});

export const updateMentorshipStatusSchema = z.object({
  status: mentorshipStatusSchema,
  completionSummary: z.string().trim().max(3000).optional().nullable(),
});

export const createGoalSchema = z.object({
  title: z.string().trim().min(3, "Goal title is required.").max(200),
  description: z.string().trim().min(5, "Goal description is required.").max(2000),
  expectedOutcome: z.string().trim().max(1000).optional().nullable(),
  targetDate: z.string().trim().optional().nullable(),
});

export const updateGoalSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().min(5).max(2000).optional(),
  expectedOutcome: z.string().trim().max(1000).optional().nullable(),
  targetDate: z.string().trim().optional().nullable(),
  status: goalStatusSchema.optional(),
  mentorFeedback: z.string().trim().max(2000).optional().nullable(),
});

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(2, "Milestone title is required.").max(200),
  description: z.string().trim().max(1000).optional().nullable(),
  dueDate: z.string().trim().optional().nullable(),
});

export const updateMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  dueDate: z.string().trim().optional().nullable(),
  status: milestoneStatusSchema.optional(),
  evidenceUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
});

export const createProgressUpdateSchema = z.object({
  milestoneId: uuidSchema.optional().nullable(),
  description: z.string().trim().min(5, "Describe your progress update.").max(2000),
  evidenceUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
});

export const createSessionSchema = z.object({
  mentorshipId: uuidSchema,
  title: z.string().trim().min(3, "Session title is required.").max(200),
  description: z.string().trim().max(1500).optional().nullable(),
  startTime: z.string().datetime({ message: "Valid ISO start date/time is required." }),
  endTime: z.string().datetime({ message: "Valid ISO end date/time is required." }),
  timezone: z.string().trim().min(2).max(80).default("Africa/Lagos"),
  sessionType: sessionPreferenceSchema.default("online"),
  meetingLink: z.string().trim().url("Enter a valid meeting URL.").max(500).optional().nullable().or(z.literal("")),
});

export const updateSessionSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(1500).optional().nullable(),
  startTime: z.string().datetime().optional(),
  endTime: z.string().datetime().optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
  sessionType: sessionPreferenceSchema.optional(),
  meetingLink: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
  status: sessionStatusSchema.optional(),
  attendanceStatus: z.enum(["pending", "both_attended", "mentor_only", "mentee_only", "missed"]).optional(),
  summary: z.string().trim().max(3000).optional().nullable(),
});

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1, "Message cannot be empty.").max(4000),
  attachmentUrl: mediaReferenceSchema.optional().nullable().or(z.literal("")),
  replyToMessageId: uuidSchema.optional().nullable(),
});

export const createResourceSchema = z.object({
  mentorshipId: uuidSchema.optional().nullable(),
  title: z.string().trim().min(3, "Title is required.").max(200),
  description: z.string().trim().min(5, "Description is required.").max(1500),
  resourceType: resourceTypeSchema.default("article"),
  externalUrl: mediaReferenceSchema,
  category: z.string().trim().max(80).optional().nullable(),
});

export const createReviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().nullable(),
  visibility: z.enum(["private", "public"]).default("private"),
});

export const createReportSchema = z.object({
  reportedUserId: uuidSchema,
  relatedEntityId: uuidSchema.optional().nullable(),
  reason: reportReasonSchema,
  description: z.string().trim().min(10, "Please explain what happened.").max(2500),
});

export const resolveReportSchema = z.object({
  status: reportStatusSchema,
  resolution: z.string().trim().min(3).max(2000),
});

export const reviewVerificationSchema = z.object({
  status: verificationStatusSchema,
  reviewNotes: z.string().trim().max(1500).optional().nullable(),
});

export const adminUpdateUserStatusSchema = z.object({
  status: accountStatusSchema,
  reason: z.string().trim().max(500).optional().nullable(),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
});

export const createMentorReelSchema = z.object({
  mentorName: z.string().trim().min(2, "Mentor name is required.").max(160),
  profession: z.string().trim().min(2, "Profession is required.").max(160),
  careerPath: z.string().trim().min(4, "Career path is required.").max(240),
  title: z.string().trim().min(3, "Title is required.").max(200),
  summary: z.string().trim().min(10, "Summary is required.").max(1000),
  videoUrl: mediaReferenceSchema,
  posterImageUrl: mediaReferenceSchema.optional().nullable().or(z.literal("")),
  durationLabel: z.string().trim().min(2).max(20).default("0:45"),
  topicTag: z.string().trim().min(2).max(80).default("Career Growth"),
});

export const createPlatformEventSchema = z.object({
  title: z.string().trim().min(3, "Event title is required.").max(200),
  category: z.enum(["workshop", "event", "opportunity", "promotion"]).default("workshop"),
  summary: z.string().trim().min(10, "Summary is required.").max(1200),
  imageUrl: z.string().trim().min(1, "Image URL or path is required.").max(800),
  eventDate: z.string().datetime().optional().nullable().or(z.literal("")),
  locationOrFormat: z.string().trim().min(2, "Location or format is required.").max(160),
  ctaLabel: z.string().trim().min(2).max(80).default("Reserve Seat"),
  ctaUrl: z.string().trim().max(800).optional().nullable().or(z.literal("")),
  isFeatured: z.boolean().default(false),
});

export const registerEventSchema = z.object({
  eventId: z.string().trim().min(1, "Event ID is required.").max(120),
  attendeeName: z.string().trim().min(2, "Your name is required.").max(160),
  attendeeEmail: z.string().trim().email("A valid email address is required.").max(320),
});

export const createPostSchema = z.object({
  postType: communityPostTypeSchema.default("post"),
  topic: z.string().trim().min(2, "Topic is required.").max(80).default("Community"),
  title: z.string().trim().max(200).optional().nullable().or(z.literal("")),
  body: z.string().trim().min(3, "Write something to share with the community.").max(4000),
  mediaUrl: mediaReferenceSchema.optional().nullable().or(z.literal("")),
  mediaType: z.enum(["image", "video", "document"]).optional().nullable(),
  externalLink: z.string().trim().url("Enter a valid https:// URL.").max(800).optional().nullable().or(z.literal("")),
});

export const createPostCommentSchema = z.object({
  content: z.string().trim().min(1, "Comment cannot be empty.").max(1500),
});

export const updatePostSchema = z.object({
  postType: communityPostTypeSchema.optional(),
  topic: z.string().trim().min(2, "Topic is required.").max(80).optional(),
  title: z.string().trim().max(200).optional().nullable().or(z.literal("")),
  body: z.string().trim().min(3, "Write something to share with the community.").max(4000).optional(),
  mediaUrl: mediaReferenceSchema.optional().nullable().or(z.literal("")),
  mediaType: z.enum(["image", "video", "document"]).optional().nullable(),
  externalLink: z.string().trim().url("Enter a valid https:// URL.").max(800).optional().nullable().or(z.literal("")),
});

export const updatePostCommentSchema = z.object({
  content: z.string().trim().min(1, "Comment cannot be empty.").max(1500),
});

export const updateResourceSchema = z.object({
  title: z.string().trim().min(3, "Title is required.").max(200).optional(),
  description: z.string().trim().min(5, "Description is required.").max(1500).optional(),
  resourceType: resourceTypeSchema.optional(),
  externalUrl: mediaReferenceSchema.optional(),
  category: z.string().trim().max(80).optional().nullable(),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().trim().url("Valid push endpoint URL is required.").max(2000),
  keys: z.object({
    p256dh: z.string().trim().min(10).max(500),
    auth: z.string().trim().min(10).max(500),
  }),
  deviceLabel: z.string().trim().max(120).optional().nullable(),
  platform: z.enum(["android", "ios", "desktop", "other"]).default("other"),
});

export const updateNotificationPreferencesSchema = z.object({
  preferences: z.array(
    z.object({
      notificationType: notificationTypeSchema,
      inAppEnabled: z.boolean(),
      emailEnabled: z.boolean(),
      pushEnabled: z.boolean().default(true),
    }),
  ),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(3, "Group name must be at least 3 characters.").max(140),
  description: z.string().trim().min(10, "Describe your group purpose (min 10 characters).").max(1500),
  topic: z.string().trim().min(2).max(80).default("Mentorship"),
  groupKind: z.enum(["community", "cohort"]).default("community"),
  isPaid: z.boolean().default(false),
  priceCents: z.coerce.number().int().min(0).max(5000000).default(0),
  currency: displayCurrencySchema.default("USD"),
  isPremiumOnly: z.boolean().default(false),
  isDiscoverable: z.boolean().default(true),
  requireApproval: z.boolean().default(false),
  maxMembers: z.coerce.number().int().min(2).max(200).default(25),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(3).max(140).optional(),
  description: z.string().trim().min(10).max(1500).optional(),
  topic: z.string().trim().min(2).max(80).optional(),
  groupKind: z.enum(["community", "cohort"]).optional(),
  isPaid: z.boolean().optional(),
  priceCents: z.coerce.number().int().min(0).max(5000000).optional(),
  currency: displayCurrencySchema.optional(),
  isPremiumOnly: z.boolean().optional(),
  isDiscoverable: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  maxMembers: z.coerce.number().int().min(2).max(200).optional(),
  regenerateInvite: z.boolean().optional(),
  callAction: z.enum(["start", "schedule", "end"]).optional(),
  callTitle: z.string().trim().min(2).max(160).optional().nullable(),
  callRoomUrl: z.string().trim().url("Enter a valid meeting link URL.").max(800).optional().nullable().or(z.literal("")),
  callScheduledFor: z.string().datetime().optional().nullable().or(z.literal("")),
});

export const sendGroupMessageSchema = z.object({
  content: z.string().trim().min(1, "Message cannot be empty.").max(4000),
  attachmentUrl: mediaReferenceSchema.optional().nullable().or(z.literal("")),
  replyToMessageId: uuidSchema.optional().nullable(),
});

export const joinGroupByInviteSchema = z.object({
  inviteCode: z.string().trim().min(4).max(64),
});

export const openConversationSchema = z
  .object({
    mentorshipId: uuidSchema.optional(),
    partnerId: uuidSchema.optional(),
  })
  .refine((data) => Boolean(data.mentorshipId || data.partnerId), {
    message: "Either mentorshipId or partnerId is required.",
  });

const callSdpSchema = z.object({
  type: z.string().trim().min(1).max(32),
  sdp: z.string().min(1).max(65000),
});

const callCandidateSchema = z.object({
  candidate: z.string().max(4000),
  sdpMid: z.string().max(120).optional().nullable(),
  sdpMLineIndex: z.number().int().min(0).max(128).optional().nullable(),
  usernameFragment: z.string().max(255).optional().nullable(),
});

export const startDirectCallSchema = z.object({
  callType: z.enum(["audio", "video"]).default("audio"),
  offerSdp: callSdpSchema.optional().nullable(),
  replaceStale: z.boolean().optional().default(true),
});

export const updateDirectCallSchema = z.object({
  action: z.enum(["offer", "answer", "candidate", "decline", "cancel", "end"]),
  sdp: callSdpSchema.optional().nullable(),
  candidate: callCandidateSchema.optional().nullable(),
  candidates: z.array(callCandidateSchema).max(60).optional().nullable(),
});

export const paymentProviderSchema = z.enum(["stripe", "paystack"]);

export const createSubscriptionCheckoutSchema = z.object({
  planSlug: z.enum(["plus", "pro"]),
  billingInterval: z.enum(["month", "year"]).default("month"),
  provider: paymentProviderSchema.default("stripe"),
  displayCurrency: displayCurrencySchema.default("USD"),
});

export const manageSubscriptionSchema = z.object({
  action: z.enum(["upgrade", "downgrade", "cancel", "resume", "switch_interval"]),
  targetPlanSlug: z.enum(["free", "plus", "pro"]).optional(),
  billingInterval: z.enum(["month", "year"]).optional(),
  provider: paymentProviderSchema.optional(),
});

export const verifyPaymentSchema = z.object({
  provider: paymentProviderSchema,
  sessionId: z.string().trim().max(240).optional(),
  reference: z.string().trim().max(240).optional(),
});

export const createMarketplaceCheckoutSchema = z.object({
  kind: z.enum(["one_on_one_session", "monthly_package", "group_mentorship", "paid_cohort"]),
  transactionId: uuidSchema.optional(),
  groupId: uuidSchema.optional(),
  provider: paymentProviderSchema.default("stripe"),
  displayCurrency: displayCurrencySchema.default("USD"),
});

export const mentorPayoutAccountSchema = z.object({
  provider: z.enum(["stripe_connect", "paystack_transfer", "bank_transfer"]).default("stripe_connect"),
  currency: displayCurrencySchema.default("USD"),
  accountHolderName: z.string().trim().min(2, "Account holder name is required.").max(160),
  bankName: z.string().trim().max(140).optional().nullable(),
  accountNumber: z.string().trim().min(4).max(34).optional().nullable(),
  bankCode: z.string().trim().max(40).optional().nullable(),
  stripeAccountId: z.string().trim().max(160).optional().nullable(),
});

export const organisationInquirySchema = z.object({
  companyName: z.string().trim().min(2, "Organisation name is required.").max(180),
  contactEmail: emailSchema,
  fullName: z.string().trim().min(2, "Contact name is required.").max(160),
  teamSize: z.coerce.number().int().min(5).max(50000).default(25),
  notes: z.string().trim().max(1500).optional().nullable(),
});

export const adminUpdatePlanSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(240).optional(),
  description: z.string().trim().max(1500).optional(),
  monthlyPriceCents: z.coerce.number().int().min(0).max(500000).optional(),
  annualPriceCents: z.coerce.number().int().min(0).max(5000000).optional(),
  commissionBps: z.coerce.number().int().min(0).max(5000).optional(),
  isCustomPricing: z.boolean().optional(),
  isActive: z.boolean().optional(),
  features: z.array(z.string().trim().min(1).max(240)).max(20).optional(),
  entitlementKeys: z.array(entitlementKeySchema).optional(),
  stripeMonthlyPriceId: z.string().trim().max(160).optional().nullable(),
  stripeAnnualPriceId: z.string().trim().max(160).optional().nullable(),
  paystackMonthlyPlanCode: z.string().trim().max(160).optional().nullable(),
  paystackAnnualPlanCode: z.string().trim().max(160).optional().nullable(),
});

export const adminManageUserSubscriptionSchema = z.object({
  userId: uuidSchema,
  planSlug: membershipTierSchema,
  status: subscriptionStatusSchema,
  billingInterval: subscriptionBillingIntervalSchema.default("month"),
  periodDays: z.coerce.number().int().min(1).max(3650).default(30),
  cancelAtPeriodEnd: z.boolean().default(false),
});

export const adminCreateOrganisationSchema = z.object({
  name: z.string().trim().min(2, "Organisation name is required.").max(180),
  contactEmail: emailSchema,
  customPriceCents: z.coerce.number().int().min(0).max(100000000).default(0),
  billingInterval: subscriptionBillingIntervalSchema.default("year"),
  currency: displayCurrencySchema.default("USD"),
  seatLimit: z.coerce.number().int().min(1).max(50000).default(25),
  status: subscriptionStatusSchema.default("active"),
  contractNotes: z.string().trim().max(2000).optional().nullable(),
  privateCommunitiesEnabled: z.boolean().default(true),
  programmeReportingEnabled: z.boolean().default(true),
});

export const adminUpdateOrganisationSchema = adminCreateOrganisationSchema.partial();

export const adminAssignOrganisationMemberSchema = z.object({
  userEmail: emailSchema,
  role: z.enum(["admin", "mentor", "member"]).default("member"),
});

export const adminRefundTransactionSchema = z.object({
  transactionId: uuidSchema,
  amountCents: z.coerce.number().int().min(1).optional(),
  reason: z.string().trim().min(3, "Refund reason is required.").max(500),
});

export const adminCreatePayoutSchema = z.object({
  mentorId: uuidSchema,
  transactionIds: z.array(uuidSchema).min(1, "Select at least one settled transaction."),
  provider: z.enum(["stripe_connect", "paystack_transfer", "bank_transfer"]).optional(),
});

export const adminUpdatePayoutSchema = z.object({
  status: payoutStatusSchema,
  providerTransferReference: z.string().trim().max(160).optional().nullable(),
  failureReason: z.string().trim().max(500).optional().nullable(),
});

export function isValidIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .refine(isValidIanaTimezone, "Invalid IANA timezone identifier.");

export const updateStreakPreferencesSchema = z.object({
  timezone: ianaTimezoneSchema.optional(),
  individualRemindersEnabled: z.boolean().optional(),
  individualAtRiskEnabled: z.boolean().optional(),
  individualMilestoneEnabled: z.boolean().optional(),
  partnershipRemindersEnabled: z.boolean().optional(),
  partnershipAtRiskEnabled: z.boolean().optional(),
  partnershipCompletedEnabled: z.boolean().optional(),
  partnershipMilestoneEnabled: z.boolean().optional(),
  reminderHourLocal: z.coerce.number().int().min(5).max(22).optional(),
});

export const submitStreakActivitySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("learning_reflection"),
    title: z.string().trim().min(3, "Reflection title must be at least 3 characters.").max(140),
    reflectionText: z
      .string()
      .trim()
      .min(20, "Write at least 20 characters describing what you learned or applied.")
      .max(2000),
    mentorshipId: uuidSchema.optional().nullable(),
    goalId: uuidSchema.optional().nullable(),
  }),
  z.object({
    kind: z.literal("learning_module_completed"),
    moduleSlug: z.string().trim().min(3).max(120),
    moduleTitle: z.string().trim().min(3).max(180),
    takeaway: z
      .string()
      .trim()
      .min(12, "Summarize one key takeaway (at least 12 characters).")
      .max(1000),
  }),
]);
