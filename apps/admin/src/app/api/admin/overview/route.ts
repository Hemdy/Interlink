import { NextResponse } from "next/server";
import { loadAdminOverviewData } from "@/lib/admin-data";
import { requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const data = await loadAdminOverviewData();
  return NextResponse.json(data);
}
