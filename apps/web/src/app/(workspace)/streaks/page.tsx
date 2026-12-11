import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getStreakDetailsForUser } from "@/features/streaks/infrastructure/streakService";
import { StreaksHubClient } from "@/features/streaks/ui/StreaksHubClient";

export const dynamic = "force-dynamic";

export default async function StreaksPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/sign-in?next=/streaks");
  }

  const initialData = await getStreakDetailsForUser(user.id).catch(() => null);

  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-interlink-surface" />}>
      <StreaksHubClient initialData={initialData} />
    </Suspense>
  );
}
