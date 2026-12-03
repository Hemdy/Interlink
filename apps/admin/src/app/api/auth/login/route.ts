import { NextResponse } from "next/server";
import { eq, or } from "drizzle-orm";
import { getDb, isDatabaseConfigured, userRoles, users } from "@interlink/database";
import { ADMIN_ROLES } from "@interlink/types";
import { loginSchema } from "@interlink/validation";
import {
  SESSION_COOKIE_NAME,
  createAdminAuthSession,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email/username or password." }, { status: 400 });
  }

  const identifier = parsed.data.identifier.trim().toLowerCase();
  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(or(eq(users.email, identifier), eq(users.username, identifier)))
    .limit(1);

  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json({ error: "Invalid email/username or password." }, { status: 401 });
  }

  if (user.status !== "active") {
    return NextResponse.json({ error: "Account is not active." }, { status: 403 });
  }

  const roleRows = await db
    .select({ roleKey: userRoles.roleKey })
    .from(userRoles)
    .where(eq(userRoles.userId, user.id));

  const roles = roleRows.map((r) => r.roleKey);
  if (!roles.some((r) => ADMIN_ROLES.includes(r))) {
    return NextResponse.json(
      { error: "Administrator, Super Admin, or Moderator privileges required." },
      { status: 403 },
    );
  }

  const { token, expiresAt } = await createAdminAuthSession(
    user.id,
    request.headers.get("user-agent"),
  );

  const response = NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles,
    },
  });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
