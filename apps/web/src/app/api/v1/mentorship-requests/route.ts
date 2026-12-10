import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, or } from "drizzle-orm";
import {
  getDb,
  mentorProfiles,
  mentorshipRequestHistory,
  mentorshipRequests,
  mentorshipTransactions,
  mentorships,
  userBlocks,
  users,
} from "@interlink/database";
import { hasEntitlement, resolveMentorCommissionBps, resolveUserEntitlements } from "@interlink/billing";
import { calculateCommissionSplit, MENTOR_CONNECTION_TOASTS } from "@interlink/types";
import { convertCentsBetweenCurrencies, formatCurrencyFromCents } from "@interlink/utils";
import { createMentorshipRequestSchema } from "@interlink/validation";
import { apiError, created, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { createNotification } from "@/lib/notifications/service";

export async function GET() {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const db = getDb();
  const rows = await db
    .select()
    .from(mentorshipRequests)
    .where(
      or(
        eq(mentorshipRequests.menteeId, user.id),
        eq(mentorshipRequests.mentorId, user.id),
      ),
    )
    .orderBy(desc(mentorshipRequests.createdAt));

  const userIds = Array.from(
    new Set(rows.flatMap((r) => [r.menteeId, r.mentorId])),
  );

  const relatedUsers =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImage: users.profileImage,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];

  const userMap = new Map(relatedUsers.map((u) => [u.id, u]));

  const requests = rows.map((r) => ({
    ...r,
    mentee: userMap.get(r.menteeId) ?? null,
    mentor: userMap.get(r.mentorId) ?? null,
  }));

  return ok({ requests });
}

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, createMentorshipRequestSchema);
  if (parsed.error) return parsed.error;

  const data = parsed.data;
  if (data.mentorId === user.id) {
    return apiError(MENTOR_CONNECTION_TOASTS.self, 400);
  }

  const db = getDb();

  // Parallel guard checks: block list, mentor profile, existing relationship, existing pending request, active capacity
  const [[blocked], [mentorProfile], [existingRelationship], [existingPending], [activeCapacityRow]] =
    await Promise.all([
      db
        .select({ blockerId: userBlocks.blockerId })
        .from(userBlocks)
        .where(
          or(
            and(eq(userBlocks.blockerId, data.mentorId), eq(userBlocks.blockedUserId, user.id)),
            and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedUserId, data.mentorId)),
          ),
        )
        .limit(1),
      db
        .select()
        .from(mentorProfiles)
        .where(eq(mentorProfiles.userId, data.mentorId))
        .limit(1),
      db
        .select({ id: mentorships.id })
        .from(mentorships)
        .where(
          and(
            eq(mentorships.menteeId, user.id),
            eq(mentorships.mentorId, data.mentorId),
            inArray(mentorships.status, ["active", "paused"]),
          ),
        )
        .limit(1),
      db
        .select({ id: mentorshipRequests.id })
        .from(mentorshipRequests)
        .where(
          and(
            eq(mentorshipRequests.menteeId, user.id),
            eq(mentorshipRequests.mentorId, data.mentorId),
            inArray(mentorshipRequests.status, ["pending", "info_requested"]),
          ),
        )
        .limit(1),
      db
        .select({ total: count() })
        .from(mentorships)
        .where(and(eq(mentorships.mentorId, data.mentorId), eq(mentorships.status, "active"))),
    ]);

  if (blocked) {
    return apiError("Unable to send a mentorship request to this user.", 403);
  }

  if (!mentorProfile) {
    return apiError("Selected mentor profile was not found.", 404);
  }

  if (existingRelationship) {
    return apiError(MENTOR_CONNECTION_TOASTS.connected, 409);
  }

  if (existingPending) {
    return apiError(MENTOR_CONNECTION_TOASTS.pending_request, 409);
  }

  if (mentorProfile.availabilityStatus !== "accepting") {
    return apiError(MENTOR_CONNECTION_TOASTS.unavailable, 409);
  }

  if (Number(activeCapacityRow?.total ?? 0) >= mentorProfile.maximumMentees) {
    return apiError(MENTOR_CONNECTION_TOASTS.capacity_reached, 409);
  }

  const billingCadence = data.billingCadence ?? "free";
  const menteeEntitlements = await resolveUserEntitlements(user.id);
  const grantedPriority = Boolean(
    data.isPriorityRequest && hasEntitlement(menteeEntitlements, "mentee.priority_requests"),
  );

  let agreedAmountNgn = 0;
  let agreedAmountCents = 0;
  let currency = (mentorProfile.pricingCurrency || "USD").toUpperCase();

  if (billingCadence === "free") {
    if (mentorProfile.pricingMode === "paid" && !mentorProfile.offersFreeMentorship) {
      return apiError(
        "This mentor currently accepts paid mentorship packages only. Choose one of their paid options.",
        400,
      );
    }
  } else {
    if (mentorProfile.pricingMode === "free") {
      return apiError("This mentor only offers free mentorship.", 400);
    }
    const rateCentsMap = {
      hourly: mentorProfile.hourlyRateCents,
      per_session: mentorProfile.sessionRateCents,
      monthly: mentorProfile.monthlyRateCents,
    } as const;
    const rateNgnMap = {
      hourly: mentorProfile.hourlyRateNgn,
      per_session: mentorProfile.sessionRateNgn,
      monthly: mentorProfile.monthlyRateNgn,
    } as const;

    const configuredCents = rateCentsMap[billingCadence];
    const configuredNgn = rateNgnMap[billingCadence];

    if (configuredCents && configuredCents > 0) {
      agreedAmountCents = configuredCents;
      const ngnMinor = convertCentsBetweenCurrencies(configuredCents, currency, "NGN");
      agreedAmountNgn = Math.round(ngnMinor / 100);
    } else if (configuredNgn && configuredNgn > 0) {
      currency = "NGN";
      agreedAmountNgn = configuredNgn;
      agreedAmountCents = configuredNgn * 100;
    } else {
      return apiError(`This mentor has not configured a ${billingCadence.replace("_", " ")} rate.`, 400);
    }
  }

  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const [createdReq] = await db
    .insert(mentorshipRequests)
    .values({
      menteeId: user.id,
      mentorId: data.mentorId,
      introductionMessage: data.introductionMessage,
      careerObjective: data.careerObjective,
      reasonForSelection: data.reasonForSelection,
      expectedOutcome: data.expectedOutcome,
      preferredDuration: data.preferredDuration,
      relevantBackground: data.relevantBackground || null,
      sessionPreference: data.sessionPreference,
      billingCadence,
      agreedAmountNgn,
      currency,
      agreedAmountCents,
      isPriorityRequest: grantedPriority,
      selectedSlotSummary: data.selectedSlotSummary || null,
      status: "pending",
      expiresAt,
    })
    .returning();

  if (!createdReq) {
    return apiError("Failed to create mentorship request.", 500);
  }

  // Race-condition safety: if two concurrent requests slipped through simultaneously,
  // retain only the earliest open request and reject the duplicate before any payment row is created.
  const openRows = await db
    .select({ id: mentorshipRequests.id })
    .from(mentorshipRequests)
    .where(
      and(
        eq(mentorshipRequests.menteeId, user.id),
        eq(mentorshipRequests.mentorId, data.mentorId),
        inArray(mentorshipRequests.status, ["pending", "info_requested"]),
      ),
    )
    .orderBy(asc(mentorshipRequests.createdAt));

  if (openRows.length > 1 && openRows[0]?.id !== createdReq.id) {
    await db.delete(mentorshipRequests).where(eq(mentorshipRequests.id, createdReq.id));
    return apiError(MENTOR_CONNECTION_TOASTS.pending_request, 409);
  }

  let createdTransaction = null;
  if (agreedAmountCents > 0 && billingCadence !== "free") {
    const commissionBps = await resolveMentorCommissionBps(data.mentorId);
    const splitCents = calculateCommissionSplit(agreedAmountCents, commissionBps);
    const splitNgn = calculateCommissionSplit(agreedAmountNgn, commissionBps);
    const reference = `ILK-PAY-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const [tx] = await db
      .insert(mentorshipTransactions)
      .values({
        requestId: createdReq.id,
        mentorId: data.mentorId,
        menteeId: user.id,
        transactionKind: billingCadence === "monthly" ? "monthly_package" : "one_on_one_session",
        billingCadence,
        commissionBps,
        grossAmountCents: splitCents.grossCents,
        platformFeeCents: splitCents.platformFeeCents,
        mentorPayoutCents: splitCents.mentorPayoutCents,
        grossAmountNgn: splitNgn.grossCents,
        platformFeeNgn: splitNgn.platformFeeCents,
        mentorPayoutNgn: splitNgn.mentorPayoutCents,
        currency,
        provider: currency === "NGN" ? "paystack" : "stripe",
        providerReference: reference,
        status: "pending_checkout",
      })
      .returning();
    createdTransaction = tx ?? null;
  }

  const formattedPrice =
    agreedAmountCents > 0 ? formatCurrencyFromCents(agreedAmountCents, currency) : null;

  await db.insert(mentorshipRequestHistory).values({
    requestId: createdReq.id,
    actorId: user.id,
    previousStatus: null,
    newStatus: "pending",
    notes:
      formattedPrice
        ? `Paid mentorship request submitted (${formattedPrice} · ${billingCadence.replace("_", " ")}).`
        : "Mentorship request submitted.",
  });

  await createNotification({
    userId: data.mentorId,
    type: "request_received",
    title: grantedPriority ? "Priority Mentorship Request" : "New Mentorship Request",
    message:
      formattedPrice
        ? `${user.firstName} ${user.lastName} requested a paid mentorship (${billingCadence.replace("_", " ")} · ${formattedPrice}).`
        : `${user.firstName} ${user.lastName} sent you a structured mentorship request.`,
    relatedEntityId: createdReq.id,
    actionUrl: "/requests",
  });

  return created({ request: createdReq, transaction: createdTransaction });
}
