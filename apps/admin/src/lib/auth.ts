import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  auditLogs,
  authSessions,
  getDb,
  isDatabaseConfigured,
  userRoles,
  users,
} from "@interlink/database";
import { ADMIN_ROLES, type UserRole } from "@interlink/types";

export const SESSION_COOKIE_NAME = "interlink_session";
const SCRYPT_KEY_LEN = 64;

export interface AdminSessionUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  roles: UserRole[];
  isAdmin: boolean;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;

  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, salt, SCRYPT_KEY_LEN);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export async function createAdminAuthSession(
  userId: string,
  userAgent?: string | null,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);

  await getDb().insert(authSessions).values({
    userId,
    tokenHash,
    userAgent: userAgent ?? null,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function getAdminSessionUser(): Promise<AdminSessionUser | null> {
  if (!isDatabaseConfigured()) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const db = getDb();
  const tokenHash = hashSessionToken(token);
  const now = new Date();

  const [row] = await db
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      status: users.status,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row || row.status !== "active") return null;

  const roleRows = await db
    .select({ roleKey: userRoles.roleKey })
    .from(userRoles)
    .where(eq(userRoles.userId, row.userId));

  const roles = roleRows.map((r) => r.roleKey);
  const isAdmin = roles.some((role) => ADMIN_ROLES.includes(role));

  return {
    id: row.userId,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    roles,
    isAdmin,
  };
}

export async function requireAdminApiUser(): Promise<
  { user: AdminSessionUser; error: null } | { user: null; error: NextResponse }
> {
  if (!isDatabaseConfigured()) {
    return {
      user: null,
      error: NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 }),
    };
  }

  const user = await getAdminSessionUser();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  if (!user.isAdmin) {
    return {
      user: null,
      error: NextResponse.json({ error: "Administrator privileges required." }, { status: 403 }),
    };
  }

  return { user, error: null };
}

export async function recordAdminAuditLog(input: {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}) {
  await getDb().insert(auditLogs).values({
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: input.metadata ?? {},
  });
}
