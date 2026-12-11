import { notFound, redirect } from "next/navigation";
import { getMentorshipWorkspaceData } from "@/features/mentorships/infrastructure/mentorshipQueries";
import { MentorshipWorkspaceClient } from "@/features/mentorships/ui/MentorshipWorkspaceClient";
import { getSinglePartnershipStreakForParticipant } from "@/features/streaks/infrastructure/streakService";
import { getCurrentUser } from "@/lib/auth/session";

export default async function MentorshipWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const { id } = await params;
  const workspace = await getMentorshipWorkspaceData(id, user.id);

  if (!workspace) {
    notFound();
  }

  const partnershipStreak = await getSinglePartnershipStreakForParticipant(
    id,
    user.id,
  ).catch(() => null);

  return (
    <MentorshipWorkspaceClient
      currentUserId={user.id}
      partnershipStreak={partnershipStreak}
      mentorship={{
        id: workspace.mentorship.id,
        mentorId: workspace.mentorship.mentorId,
        menteeId: workspace.mentorship.menteeId,
        status: workspace.mentorship.status,
        agreedExpectations: workspace.mentorship.agreedExpectations,
        completionSummary: workspace.mentorship.completionSummary,
        startDate: workspace.mentorship.startDate.toISOString(),
      }}
      mentor={workspace.mentor}
      mentee={workspace.mentee}
      originRequest={workspace.originRequest}
      initialGoals={workspace.goals.map((g) => ({
        ...g,
        targetDate: g.targetDate ? g.targetDate.toISOString() : null,
        milestones: g.milestones.map((m) => ({
          ...m,
          dueDate: m.dueDate ? m.dueDate.toISOString() : null,
        })),
        updates: g.updates.map((u) => ({
          ...u,
          createdAt: u.createdAt.toISOString(),
        })),
      }))}
      initialSessions={workspace.sessions.map((s) => ({
        ...s,
        startTime: s.startTime.toISOString(),
        endTime: s.endTime.toISOString(),
      }))}
      conversationId={workspace.conversation?.id ?? null}
      initialMessages={workspace.messages.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString(),
      }))}
      initialResources={workspace.resources.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      }))}
      hasSubmittedReview={workspace.reviews.some((r) => r.reviewerId === user.id)}
    />
  );
}
