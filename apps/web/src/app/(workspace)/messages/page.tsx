import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured, messages } from "@interlink/database";
import { MessagesHubClient } from "@/features/messaging/ui/MessagesHubClient";
import type { ChatMessageItem } from "@/features/messaging/ui/ConversationChatPanel";
import { listCanonicalUserThreads } from "@/features/messaging/infrastructure/conversationQueries";
import { getCurrentUser } from "@/lib/auth/session";

export default async function MessagesPage({
  searchParams,
}: {
  searchParams?: Promise<{ chat?: string; mentorship?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const resolvedParams = searchParams ? await searchParams : {};
  const requestedChatId = resolvedParams.chat?.trim() || "";
  const requestedMentorshipId = resolvedParams.mentorship?.trim() || "";

  const db = isDatabaseConfigured() ? getDb() : null;
  const { threads, mentorshipToConversation } = await listCanonicalUserThreads(user.id);

  const mappedConvFromMentorship = requestedMentorshipId
    ? mentorshipToConversation.get(requestedMentorshipId) ?? ""
    : "";

  const matchedThread =
    threads.find(
      (t) =>
        (requestedChatId && t.conversationId === requestedChatId) ||
        (mappedConvFromMentorship && t.conversationId === mappedConvFromMentorship) ||
        (requestedMentorshipId && t.mentorshipId === requestedMentorshipId),
    ) ?? threads[0];

  const initialMessagesByConversation: Record<string, ChatMessageItem[]> = {};
  if (db && matchedThread?.conversationId) {
    const initialRows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, matchedThread.conversationId))
      .orderBy(asc(messages.createdAt));

    initialMessagesByConversation[matchedThread.conversationId] = initialRows.map((m) => ({
      id: m.id,
      senderId: m.senderId,
      replyToMessageId: m.replyToMessageId ?? null,
      content: m.content,
      attachmentUrl: m.attachmentUrl,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  return (
    <MessagesHubClient
      currentUser={{
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImage: user.profileImage,
      }}
      initialThreads={threads}
      initialMessagesByConversation={initialMessagesByConversation}
      initialSelectedId={matchedThread?.conversationId}
      focusedChatMode={Boolean(requestedChatId || requestedMentorshipId)}
    />
  );
}
