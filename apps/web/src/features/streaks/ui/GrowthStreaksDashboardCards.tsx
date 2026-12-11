"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  PauseCircle,
  Users,
} from "lucide-react";
import type {
  StreakDashboardSummary,
  StreakHealthState,
} from "@interlink/types";
import { UserAvatar } from "@/components/ui/UserAvatar";

function getStatusPill(status: StreakHealthState): {
  label: string;
  className: string;
} {
  switch (status) {
    case "active":
      return {
        label: "Active",
        className: "bg-emerald-500/20 text-emerald-300",
      };
    case "at_risk":
      return {
        label: "At Risk",
        className: "bg-amber-500/20 text-amber-300",
      };
    case "paused":
      return {
        label: "Paused",
        className: "bg-sky-500/20 text-sky-300",
      };
    case "ended":
      return {
        label: "Ended",
        className: "bg-white/10 text-emerald-100/75",
      };
    case "expired":
      return {
        label: "Reset",
        className: "bg-rose-500/20 text-rose-300",
      };
    default:
      return {
        label: "Start Today",
        className: "bg-white/10 text-emerald-200",
      };
  }
}

export function GrowthStreaksDashboardCards({
  summary,
}: {
  summary?: StreakDashboardSummary | null;
}) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState<0 | 1>(0);

  if (!summary) return null;

  const { individual, featuredPartnership, activePartnershipsCount } = summary;
  const indPill = getStatusPill(individual.status);
  const partPill = featuredPartnership
    ? getStatusPill(featuredPartnership.status)
    : null;

  function scrollToCard(index: 0 | 1) {
    const el = railRef.current;
    if (!el) return;
    const card = el.children.item(index) as HTMLElement | null;
    if (card) {
      el.scrollTo({
        left: index === 0 ? 0 : card.offsetLeft - el.offsetLeft,
        behavior: "smooth",
      });
    }
    setActiveIndex(index);
  }

  function handleRailScroll() {
    const el = railRef.current;
    if (!el || el.clientWidth <= 0) return;
    const midpoint = el.scrollLeft + el.clientWidth * 0.45;
    const secondCard = el.children.item(1) as HTMLElement | null;
    if (secondCard) {
      setActiveIndex(midpoint >= secondCard.offsetLeft - el.offsetLeft ? 1 : 0);
    }
  }

  return (
    <section aria-label="Growth Streaks" className="space-y-2">
      <div className="flex items-center justify-between px-0.5 text-[11px] text-emerald-100/70">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollToCard(0)}
            className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
              activeIndex === 0
                ? "bg-emerald-500/20 text-emerald-200"
                : "text-emerald-100/60 hover:text-white"
            }`}
          >
            My Growth
          </button>
          <button
            type="button"
            onClick={() => scrollToCard(1)}
            className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
              activeIndex === 1
                ? "bg-emerald-500/20 text-emerald-200"
                : "text-emerald-100/60 hover:text-white"
            }`}
          >
            Our Growth
          </button>
        </div>

        <div className="hidden items-center gap-1 sm:flex">
          <button
            type="button"
            onClick={() => scrollToCard(0)}
            aria-label="Show My Growth card"
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.06] text-emerald-100 transition-colors hover:bg-white/15 ${
              activeIndex === 0 ? "opacity-45" : "opacity-100"
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollToCard(1)}
            aria-label="Show Our Growth card"
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.06] text-emerald-100 transition-colors hover:bg-white/15 ${
              activeIndex === 1 ? "opacity-45" : "opacity-100"
            }`}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        ref={railRef}
        onScroll={handleRailScroll}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto px-4 scroll-smooth sm:mx-0 sm:px-0"
      >
        {/* MY GROWTH (Individual Streak Card) */}
        <div className="flex w-[86%] shrink-0 snap-start flex-col justify-between rounded-2xl bg-[#10261b] p-4 text-[#edf6f1] ring-1 ring-white/[0.08] sm:w-[76%]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Flame className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-200/80">
                  My Growth
                </span>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${indPill.className}`}
              >
                {indPill.label}
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-2xl font-semibold text-white">
                  {individual.currentStreak}
                </span>
                <span className="text-xs text-emerald-100/70">
                  {individual.currentStreak === 1 ? "day" : "days"}
                </span>
              </div>
              <span className="text-[11px] text-emerald-100/65">
                Best: <strong className="text-emerald-200">{individual.longestStreak}d</strong>
              </span>
            </div>

            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[11px] text-emerald-100/75">
                <span className="inline-flex items-center gap-1">
                  {individual.completedToday ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                      Today complete ({individual.todayActivityCount})
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                      1 activity needed today
                    </>
                  )}
                </span>
                <span>{individual.progressToNextPercent}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
                  style={{ width: `${individual.progressToNextPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 text-[11px]">
            <span className="inline-flex min-w-0 items-center gap-1 truncate text-emerald-100/75">
              <Award className="h-3.5 w-3.5 shrink-0 text-interlink-gold" aria-hidden="true" />
              <span className="truncate">
                {individual.nextMilestone
                  ? `Next: ${individual.nextMilestone.title} (${individual.nextMilestone.threshold}d)`
                  : "All milestones unlocked"}
              </span>
            </span>
            <Link
              href="/streaks"
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-300 transition-colors hover:text-white"
            >
              Details
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* OUR GROWTH (Partnership Streak Card) */}
        <div className="flex w-[86%] shrink-0 snap-start flex-col justify-between rounded-2xl bg-[#10261b] p-4 text-[#edf6f1] ring-1 ring-white/[0.08] sm:w-[76%]">
          {featuredPartnership && partPill ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                      <Flame className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-200/80">
                      Our Growth
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${partPill.className}`}
                  >
                    {partPill.label}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-2xl font-semibold text-white">
                      {featuredPartnership.currentStreak}
                    </span>
                    <span className="text-xs text-emerald-100/70">
                      {featuredPartnership.currentStreak === 1 ? "week" : "weeks"}
                    </span>
                  </div>

                  <div className="flex min-w-0 items-center gap-1.5">
                    <UserAvatar
                      src={featuredPartnership.partnerImage}
                      firstName={featuredPartnership.partnerName}
                      lastName=""
                      size="sm"
                      className="h-5 w-5 border-0"
                    />
                    <span className="max-w-[120px] truncate text-[11px] font-medium text-emerald-100/90">
                      {featuredPartnership.partnerName}
                    </span>
                    {activePartnershipsCount > 1 && (
                      <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-emerald-200">
                        +{activePartnershipsCount - 1}
                      </span>
                    )}
                  </div>
                </div>

                {/* Mentor & Mentee weekly contribution status */}
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                  <div
                    className={`flex items-center justify-between rounded-lg px-2 py-1 ${
                      featuredPartnership.currentWeek.mentorContributed
                        ? "bg-emerald-500/15 text-emerald-200"
                        : "bg-white/[0.05] text-emerald-100/65"
                    }`}
                  >
                    <span>Mentor</span>
                    {featuredPartnership.currentWeek.mentorContributed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    ) : featuredPartnership.status === "paused" ? (
                      <PauseCircle className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    )}
                  </div>
                  <div
                    className={`flex items-center justify-between rounded-lg px-2 py-1 ${
                      featuredPartnership.currentWeek.menteeContributed
                        ? "bg-emerald-500/15 text-emerald-200"
                        : "bg-white/[0.05] text-emerald-100/65"
                    }`}
                  >
                    <span>Mentee</span>
                    {featuredPartnership.currentWeek.menteeContributed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    ) : featuredPartnership.status === "paused" ? (
                      <PauseCircle className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 text-[11px]">
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-emerald-100/75">
                  <Award className="h-3.5 w-3.5 shrink-0 text-interlink-gold" aria-hidden="true" />
                  <span className="truncate">
                    {featuredPartnership.nextMilestone
                      ? `Next: ${featuredPartnership.nextMilestone.title} (${featuredPartnership.nextMilestone.threshold}w)`
                      : "All milestones unlocked"}
                  </span>
                </span>
                <Link
                  href={`/streaks?tab=partnership&mentorshipId=${featuredPartnership.mentorshipId}`}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-300 transition-colors hover:text-white"
                >
                  Details
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                      <Users className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-200/80">
                      Our Growth
                    </span>
                  </div>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                    Partnership
                  </span>
                </div>
                <p className="mt-3 text-sm font-semibold text-white">
                  No active mentorship streak yet
                </p>
                <p className="mt-1 text-xs leading-relaxed text-emerald-100/70">
                  Pair with a mentor or mentee and log one qualifying action each Mon–Sun week to grow together.
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 text-[11px]">
                <Link
                  href="/mentorships"
                  className="font-semibold text-emerald-200 hover:text-white"
                >
                  Open Workspaces
                </Link>
                <Link
                  href="/streaks?tab=partnership"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-300 transition-colors hover:text-white"
                >
                  Details
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Swipe pagination dots */}
      <div className="flex items-center justify-center gap-1.5 pt-0.5">
        {([0, 1] as const).map((idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => scrollToCard(idx)}
            aria-label={idx === 0 ? "Go to My Growth card" : "Go to Our Growth card"}
            className={`h-1.5 rounded-full transition-all ${
              activeIndex === idx ? "w-5 bg-emerald-400" : "w-1.5 bg-white/20 hover:bg-white/35"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
