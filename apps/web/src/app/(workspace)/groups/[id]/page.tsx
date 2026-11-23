import { notFound, redirect } from "next/navigation";
import { getMentorshipGroupDetail } from "@/features/groups/infrastructure/groupQueries";
import { GroupRoomClient } from "@/features/groups/ui/GroupRoomClient";
import { getCurrentUser } from "@/lib/auth/session";

export default async function MentorshipGroupRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const { id } = await params;
  const detail = await getMentorshipGroupDetail(id, user.id);

  if (!detail) {
    notFound();
  }

  return (
    <GroupRoomClient
      currentUser={{
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImage: user.profileImage,
      }}
      initialGroup={detail.group}
      initialMembers={detail.members}
      initialMessages={detail.messages}
    />
  );
}
