"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Users } from "lucide-react";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";

export function JoinGroupInviteClient({
  inviteCode,
  group,
}: {
  inviteCode: string;
  group: {
    id: string;
    name: string;
    topic: string;
    description: string;
    mentorName: string;
    activeMemberCount: number;
    maxMembers: number;
    alreadyMember: boolean;
  };
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [joining, setJoining] = useState(false);

  async function handleAcceptInvite() {
    if (group.alreadyMember) {
      router.push(`/groups/${group.id}`);
      return;
    }
    setJoining(true);
    try {
      const res = await fetch("/api/v1/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode }),
      });
      const json = (await res.json()) as {
        data?: { groupId: string };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.groupId) {
        pushToast({ kind: "error", title: json.error?.message ?? "Unable to join group" });
        return;
      }
      pushToast({ kind: "success", title: `Joined ${group.name}!` });
      router.push(`/groups/${json.data.groupId}`);
    } catch {
      pushToast({ kind: "error", title: "Network error joining group" });
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-10">
      <Card elevated className="space-y-4 p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-interlink-forest/12 text-interlink-forest">
          <Users className="h-7 w-7" aria-hidden="true" />
        </div>
        <div>
          <Badge tone="forest">{group.topic}</Badge>
          <h1 className="mt-2 font-display text-2xl font-semibold text-interlink-ink">
            {group.name}
          </h1>
          <p className="mt-1 text-xs text-interlink-muted">
            Hosted by {group.mentorName} &middot; {group.activeMemberCount}/{group.maxMembers} members
          </p>
          <p className="mt-3 text-sm leading-relaxed text-interlink-muted">
            {group.description}
          </p>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <Button type="button" loading={joining} onClick={() => void handleAcceptInvite()}>
            {group.alreadyMember ? "Enter Group Room" : "Accept Invite & Enter Room"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Link
            href="/mentorships"
            className="text-xs font-medium text-interlink-muted hover:text-interlink-ink"
          >
            Back to Mentorships &amp; Groups
          </Link>
        </div>
      </Card>
    </div>
  );
}
