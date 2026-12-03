import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, industries } from "@interlink/database";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export async function POST(request: Request) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Industry name is required." }, { status: 400 });
  }

  const name = parsed.data.name;

  const [created] = await getDb()
    .insert(industries)
    .values({ name, isActive: true })
    .returning();

  if (created) {
    await recordAdminAuditLog({
      actorId: guard.user.id,
      action: "admin_industry_created",
      entityType: "industry",
      entityId: created.id,
      metadata: { name },
    });
  }

  return NextResponse.json({ industry: created }, { status: 201 });
}
