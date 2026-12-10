"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Plus } from "lucide-react";
import {
  MENTOR_CONNECTION_TOASTS,
  resolveMentorConnectionState,
  type MentorConnectionState,
  type PublicMentorSummary,
} from "@interlink/types";
import { useToast } from "@/components/ui/ToastProvider";

export function deriveClientConnectionState(
  mentor: Pick<
    PublicMentorSummary,
    | "userId"
    | "availabilityStatus"
    | "activeMenteeCount"
    | "maximumMentees"
    | "connectionState"
  >,
  viewerUserId?: string | null,
): MentorConnectionState {
  if (mentor.connectionState) return mentor.connectionState;
  return resolveMentorConnectionState({
    viewerUserId,
    mentorUserId: mentor.userId,
    availabilityStatus: mentor.availabilityStatus,
    activeMenteeCount: mentor.activeMenteeCount,
    maximumMentees: mentor.maximumMentees,
    isPendingRequest: false,
    isConnected: false,
  });
}

/**
 * Unified Connect / Status CTA across mentor cards, carousels, and discovery feeds.
 * Disables Connect when a request is already pending, prevents duplicate submissions,
 * and shows explicit toast guidance for pending, connected, and full mentors.
 */
export function ConnectMentorControl({
  mentor,
  viewerUserId,
  variant = "card",
  className = "",
}: {
  mentor: Pick<
    PublicMentorSummary,
    | "userId"
    | "availabilityStatus"
    | "activeMenteeCount"
    | "maximumMentees"
    | "connectionState"
    | "connectedMentorshipId"
  >;
  viewerUserId?: string | null;
  variant?: "card" | "carousel" | "feed" | "link";
  className?: string;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const state = deriveClientConnectionState(mentor, viewerUserId);

  if (state === "self") {
    return (
      <Link
        href="/profile"
        className={
          variant === "carousel"
            ? `mt-3 inline-flex w-full items-center justify-center rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 ${className}`
            : `rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 ${className}`
        }
      >
        Your Profile
      </Link>
    );
  }

  if (state === "pending_request") {
    return (
      <button
        type="button"
        disabled
        aria-disabled="true"
        title={MENTOR_CONNECTION_TOASTS.pending_request}
        className={
          variant === "carousel"
            ? `mt-3 inline-flex w-full cursor-not-allowed items-center justify-center gap-1 rounded-full bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 opacity-80 ${className}`
            : variant === "link"
              ? `inline-flex cursor-not-allowed items-center gap-1 text-xs font-semibold text-amber-600 opacity-80 dark:text-amber-300 ${className}`
              : variant === "feed"
                ? `inline-flex cursor-not-allowed items-center gap-1 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-200 opacity-80 ${className}`
                : `inline-flex cursor-not-allowed items-center gap-1 rounded-full bg-amber-500/25 px-3.5 py-2 text-xs font-semibold text-amber-100 opacity-85 ${className}`
        }
      >
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Pending</span>
      </button>
    );
  }

  if (state === "connected") {
    return (
      <button
        type="button"
        onClick={() => {
          pushToast({
            kind: "info",
            title: MENTOR_CONNECTION_TOASTS.connected,
          });
          if (mentor.connectedMentorshipId) {
            router.push(`/mentorships/${mentor.connectedMentorshipId}`);
          }
        }}
        className={
          variant === "carousel"
            ? `mt-3 inline-flex w-full items-center justify-center gap-1 rounded-full bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/35 ${className}`
            : variant === "link"
              ? `inline-flex items-center gap-1 text-xs font-semibold text-interlink-forest hover:underline ${className}`
              : variant === "feed"
                ? `inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-3 py-1 text-[11px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/35 ${className}`
                : `inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-3.5 py-2 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/35 ${className}`
        }
      >
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>My Mentor</span>
      </button>
    );
  }

  if (state === "capacity_reached" || state === "unavailable") {
    const message =
      state === "capacity_reached"
        ? MENTOR_CONNECTION_TOASTS.capacity_reached
        : MENTOR_CONNECTION_TOASTS.unavailable;

    return (
      <button
        type="button"
        onClick={() => {
          pushToast({
            kind: "info",
            title: message,
          });
        }}
        className={
          variant === "carousel"
            ? `mt-3 inline-flex w-full items-center justify-center rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white/85 transition-colors hover:bg-white/25 ${className}`
            : variant === "link"
              ? `text-xs font-semibold text-interlink-muted hover:text-interlink-ink ${className}`
              : variant === "feed"
                ? `rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white/85 transition-colors hover:bg-white/25 ${className}`
                : `inline-flex items-center gap-1 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25 ${className}`
        }
      >
        <span>{state === "capacity_reached" ? "Full" : "Unavailable"}</span>
      </button>
    );
  }

  return (
    <Link
      href={`/mentors/${mentor.userId}#request`}
      className={
        variant === "carousel"
          ? `mt-3 inline-flex w-full items-center justify-center rounded-full bg-interlink-forest px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-interlink-forest-hover ${className}`
          : variant === "link"
            ? `text-xs font-semibold text-interlink-muted hover:text-interlink-forest ${className}`
            : variant === "feed"
              ? `rounded-full bg-interlink-forest px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-interlink-forest-hover ${className}`
              : `inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0e1e15] shadow-[0_6px_18px_rgba(0,0,0,0.28)] transition-all hover:bg-emerald-50 active:scale-[0.97] focus-ring ${className}`
      }
    >
      <span>Connect</span>
      {variant === "card" && <Plus className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />}
    </Link>
  );
}
