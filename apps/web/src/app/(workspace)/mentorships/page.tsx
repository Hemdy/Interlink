import { redirect } from "next/navigation";
import { desc, eq, inArray, or } from "drizzle-orm";
import { getDb, isDatabaseConfigured, mentorships, users } from "@interlink/database";
import { EmptyState } from "@/components/ui/Feedback";
import { listMentorshipGroupsForUser } from "@/features/groups/infrastructure/groupQueries";
import { MentorshipsAndGroupsClient } from "@/features/groups/ui/MentorshipsAndGroupsClient";
import { getCurrentUser } from "@/lib/auth/session";

export default async function MentorshipsListPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const db = isDatabaseConfigured() ? getDb() : null;
  if (!db) {
    return (
      <EmptyState
        title="Database connection unavailable"
        description="Set DATABASE_URL to view your mentorships and groups."
      />
    );
  }

  const [rows, groupsData] = await Promise.all([
    db
      .select()
      .from(mentorships)
      .where(or(eq(mentorships.mentorId, user.id), eq(mentorships.menteeId, user.id)))
      .orderBy(desc(mentorships.lastActivityAt)),
    listMentorshipGroupsForUser(user.id).catch(() => ({
      myGroups: [],
      discoverableGroups: [],
    })),
  ]);

  const userIds = Array.from(new Set(rows.flatMap((r) => [r.mentorId, r.menteeId])));
  const relatedUsers =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImage: users.profileImage,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];

  const userMap = new Map(relatedUsers.map((u) => [u.id, u]));
  const isMentor = user.roles.includes("mentor");

  const mentorshipCards = rows.map((m) => {
    const partnerId = m.mentorId === user.id ? m.menteeId : m.mentorId;
    const partner = userMap.get(partnerId);
    return {
      id: m.id,
      status: m.status,
      roleLabel: m.mentorId === user.id ? "Mentee" : "Mentor",
      partnerName: partner ? `${partner.firstName} ${partner.lastName}` : "Participant",
      partnerImage: partner?.profileImage ?? null,
      agreedExpectations: m.agreedExpectations,
      startDate: m.startDate.toISOString(),
    };
  });

  return (
    <MentorshipsAndGroupsClient
      isMentor={isMentor}
      mentorshipsList={mentorshipCards}
      initialMyGroups={groupsData.myGroups}
      initialDiscoverableGroups={groupsData.discoverableGroups}
    />
  );
}
