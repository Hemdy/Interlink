import { redirect } from "next/navigation";
import {
  getConfiguredPaymentProviders,
  hasEntitlement,
  resolveUserEntitlements,
} from "@interlink/billing";
import { isDatabaseConfigured } from "@interlink/database";
import { EmptyState } from "@/components/ui/Feedback";
import { listMentorshipGroupsForUser } from "@/features/groups/infrastructure/groupQueries";
import { MentorshipsAndGroupsClient } from "@/features/groups/ui/MentorshipsAndGroupsClient";
import { getCurrentUser } from "@/lib/auth/session";

export default async function MentorshipGroupsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  if (!isDatabaseConfigured()) {
    return (
      <EmptyState
        title="Database connection unavailable"
        description="Set DATABASE_URL to view mentorship groups."
      />
    );
  }

  const [groupsData, entitlements] = await Promise.all([
    listMentorshipGroupsForUser(user.id).catch(() => ({
      myGroups: [],
      discoverableGroups: [],
    })),
    resolveUserEntitlements(user.id),
  ]);
  const isMentor = user.roles.includes("mentor");

  return (
    <MentorshipsAndGroupsClient
      isMentor={isMentor}
      mentorshipsList={[]}
      initialMyGroups={groupsData.myGroups}
      initialDiscoverableGroups={groupsData.discoverableGroups}
      section="groups"
      canCreatePaidGroups={hasEntitlement(entitlements, "mentor.group_mentorship_tools")}
      canJoinPremiumCommunities={hasEntitlement(entitlements, "mentee.premium_communities")}
      providers={getConfiguredPaymentProviders()}
    />
  );
}
