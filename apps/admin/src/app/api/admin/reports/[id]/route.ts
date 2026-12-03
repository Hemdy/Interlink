import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, reports } from "@interlink/database";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const reportActionSchema = z.object({
  status: z.enum(["open", "under_review", "resolved", "dismissed"]),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = reportActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid report action." }, { status: 400 });
  }

  const [updated] = await getDb()
    .update(reports)
    .set({
      status: parsed.data.status,
      resolution: parsed.data.resolutionNotes ?? null,
      assignedTo: guard.user.id,
      resolvedAt:
        parsed.data.status === "resolved" || parsed.data.status === "dismissed"
          ? new Date()
          : null,
    })
    .where(eq(reports.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_report_updated",
    entityType: "report",
    entityId: updated.id,
    metadata: { status: updated.status },
  });

  return NextResponse.json({ report: updated });
}
