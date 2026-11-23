import Link from "next/link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/Feedback";
import { getGroupPreviewByInviteCode } from "@/features/groups/infrastructure/groupQueries";
import { JoinGroupInviteClient } from "@/features/groups/ui/JoinGroupInviteClient";
import { getCurrentUser } from "@/lib/auth/session";

export default async function JoinGroupByInvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const { code } = await params;
  const preview = await getGroupPreviewByInviteCode(code, user.id);

  if (!preview) {
    return (
      <div className="mx-auto max-w-md py-12">
        <EmptyState
          title="Invite link not found"
          description="This mentorship group invite link may have been regenerated or expired."
          action={
            <Link
              href="/mentorships"
              className="inline-flex items-center rounded-full bg-interlink-forest px-5 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
            >
              Browse Groups
            </Link>
          }
        />
      </div>
    );
  }

  return <JoinGroupInviteClient inviteCode={code} group={preview} />;
}
