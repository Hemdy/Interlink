import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";
import { loadAdminOverviewData } from "@/lib/admin-data";
import { getAdminSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const user = await getAdminSessionUser();
  if (!user) {
    redirect("/sign-in");
  }

  if (!user.isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-interlink-app-bg px-4">
        <div className="max-w-md rounded-2xl border border-interlink-border bg-interlink-surface p-8 text-center shadow-card">
          <h1 className="font-display text-xl font-semibold text-interlink-ink">
            Administrator Access Required
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-interlink-muted">
            Signed in as <strong>{user.email}</strong>, which does not have administrator or
            moderator permissions.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/sign-in"
              className="rounded-full bg-interlink-forest px-5 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
            >
              Sign in with Admin Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const initialData = await loadAdminOverviewData();
  const webAppUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  return (
    <AdminDashboardClient
      adminUser={user}
      initialData={initialData}
      webAppUrl={webAppUrl}
    />
  );
}
