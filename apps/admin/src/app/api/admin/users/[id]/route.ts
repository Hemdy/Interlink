import { NextResponse } from "next/server";
import { uuidSchema } from "@interlink/validation";
import { loadAdminUserDetail } from "@/lib/admin-data";
import { requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const detail = await loadAdminUserDetail(id);
  if (!detail) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  return NextResponse.json(detail);
}
