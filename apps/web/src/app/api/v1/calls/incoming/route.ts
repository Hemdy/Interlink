import { and, desc, eq, inArray, or } from "drizzle-orm";
import { directCalls, getDb, users } from "@interlink/database";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  expireStaleRingingCalls,
  serializeDirectCall,
} from "@/features/messaging/infrastructure/conversationQueries";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const db = getDb();
    await expireStaleRingingCalls(db, user.id);

    const [ringingRow] = await db
      .select({
        call: directCalls,
        callerFirstName: users.firstName,
        callerLastName: users.lastName,
        callerProfileImage: users.profileImage,
      })
      .from(directCalls)
      .innerJoin(users, eq(directCalls.callerId, users.id))
      .where(and(eq(directCalls.calleeId, user.id), eq(directCalls.status, "ringing")))
      .orderBy(desc(directCalls.startedAt))
      .limit(1);

    const [activeRow] = await db
      .select()
      .from(directCalls)
      .where(
        and(
          inArray(directCalls.status, ["ringing", "active"]),
          or(eq(directCalls.callerId, user.id), eq(directCalls.calleeId, user.id)),
        ),
      )
      .orderBy(desc(directCalls.startedAt))
      .limit(1);

    return ok({
      incomingCall: ringingRow
        ? {
            ...serializeDirectCall(ringingRow.call),
            caller: {
              id: ringingRow.call.callerId,
              firstName: ringingRow.callerFirstName,
              lastName: ringingRow.callerLastName,
              profileImage: ringingRow.callerProfileImage,
            },
          }
        : null,
      activeCall: activeRow ? serializeDirectCall(activeRow) : null,
    });
  } catch (error) {
    return handleRouteError("calls/incoming/GET", error);
  }
}
