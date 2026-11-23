import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import {
  getDb,
  isDatabaseConfigured,
  menteeProfiles,
  mentorProfiles,
} from "@interlink/database";
import { MentorOnboardingWizard } from "@/features/profiles/ui/MentorOnboardingWizard";
import { ProfileEditorClient } from "@/features/profiles/ui/ProfileEditorClient";
import { listActiveIndustries } from "@/features/discovery/infrastructure/mentorQueries";
import { getCurrentUser } from "@/lib/auth/session";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const role = user.roles.includes("mentor") ? "mentor" : "mentee";
  const db = isDatabaseConfigured() ? getDb() : null;

  const [industryList, initialMentor, initialMentee] = db
    ? await Promise.all([
        listActiveIndustries(),
        role === "mentor"
          ? db
              .select()
              .from(mentorProfiles)
              .where(eq(mentorProfiles.userId, user.id))
              .limit(1)
              .then((r) => r[0] ?? null)
          : Promise.resolve(null),
        role === "mentee"
          ? db
              .select()
              .from(menteeProfiles)
              .where(eq(menteeProfiles.userId, user.id))
              .limit(1)
              .then((r) => r[0] ?? null)
          : Promise.resolve(null),
      ])
    : [[], null, null];

  if (role === "mentor") {
    return (
      <MentorOnboardingWizard
        industries={industryList}
        initialMentor={initialMentor}
        userFirstName={user.firstName}
        userLastName={user.lastName}
        initialProfileImage={user.profileImage}
      />
    );
  }

  return (
    <ProfileEditorClient
      role={role}
      industries={industryList}
      initialMentor={initialMentor}
      initialMentee={initialMentee}
      isOnboarding
      userFirstName={user.firstName}
      userLastName={user.lastName}
      initialProfileImage={user.profileImage}
    />
  );
}
