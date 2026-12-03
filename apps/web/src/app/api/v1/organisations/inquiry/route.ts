import { inArray } from "drizzle-orm";
import { getDb, membershipTierInterests, userRoles } from "@interlink/database";
import { ADMIN_ROLES } from "@interlink/types";
import { organisationInquirySchema } from "@interlink/validation";
import { created, ensureDatabaseConfigured, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { createNotification } from "@/lib/notifications/service";

export async function POST(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  const parsed = await parseBody(request, organisationInquirySchema);
  if (parsed.error) return parsed.error;

  const db = getDb();
  const [inserted] = await db
    .insert(membershipTierInterests)
    .values({
      userId: user?.id ?? null,
      email: parsed.data.contactEmail,
      fullName: `${parsed.data.fullName} (${parsed.data.companyName})`.slice(0, 160),
      tier: "organisation",
      notes: `Team size: ${parsed.data.teamSize}. ${parsed.data.notes ?? ""}`.trim(),
    })
    .returning();

  const adminUsers = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(inArray(userRoles.roleKey, [...ADMIN_ROLES]));

  const uniqueAdmins = Array.from(new Set(adminUsers.map((a) => a.userId))).slice(0, 5);
  await Promise.all(
    uniqueAdmins.map((adminId) =>
      createNotification({
        userId: adminId,
        type: "request_received",
        title: `Organisation Plan Inquiry: ${parsed.data.companyName}`,
        message: `${parsed.data.fullName} (${parsed.data.teamSize} seats) requested a custom enterprise mentorship plan.`,
        relatedEntityId: inserted?.id ?? null,
        actionUrl: "/admin",
      }),
    ),
  );

  return created({ inquiry: inserted });
}
