import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  INDIVIDUAL_STREAK_MILESTONES,
  PARTNERSHIP_STREAK_MILESTONES,
} from "@interlink/types";
import {
  evaluateIndividualStreak,
  evaluatePartnershipStreak,
  getLocalDateKey,
  getLocalWeekStartDateKey,
  getUnlockedMilestones,
  pickFeaturedPartnership,
} from "../domain/streakEngine";

describe("Growth Streaks — Individual Streak Engine", () => {
  it("activates a 1-day individual streak on first qualifying activity", () => {
    const ref = new Date("2026-12-11T10:00:00Z");
    const result = evaluateIndividualStreak({
      qualifiedDateKeys: ["2026-12-11"],
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(result.currentStreak, 1);
    assert.equal(result.longestStreak, 1);
    assert.equal(result.completedToday, true);
    assert.equal(result.status, "active");
    assert.equal(result.nextMilestone?.key, "ind_3d");
  });

  it("increments across consecutive calendar days and unlocks milestones", () => {
    const ref = new Date("2026-12-11T15:00:00Z");
    const result = evaluateIndividualStreak({
      qualifiedDateKeys: ["2026-12-09", "2026-12-10", "2026-12-11"],
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(result.currentStreak, 3);
    assert.equal(result.longestStreak, 3);
    assert.equal(result.status, "active");
    const unlocked = getUnlockedMilestones(
      result.currentStreak,
      INDIVIDUAL_STREAK_MILESTONES,
    );
    assert.equal(unlocked.some((m) => m.key === "ind_3d"), true);
    assert.equal(result.nextMilestone?.key, "ind_7d");
  });

  it("counts multiple qualifying activities on the same day as exactly one streak day", () => {
    const ref = new Date("2026-12-11T18:00:00Z");
    const result = evaluateIndividualStreak({
      qualifiedDateKeys: ["2026-12-11", "2026-12-11", "2026-12-11", "2026-12-10", "2026-12-10"],
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(result.currentStreak, 2);
    assert.equal(result.totalQualifiedDays, 2);
  });

  it("marks streak at_risk when completed yesterday but not yet today", () => {
    const ref = new Date("2026-12-11T18:00:00Z");
    const result = evaluateIndividualStreak({
      qualifiedDateKeys: ["2026-12-09", "2026-12-10"],
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(result.currentStreak, 2);
    assert.equal(result.completedToday, false);
    assert.equal(result.status, "at_risk");
  });

  it("resets current streak after a missed calendar day while preserving longest streak", () => {
    const ref = new Date("2026-12-11T18:00:00Z");
    const expired = evaluateIndividualStreak({
      qualifiedDateKeys: [
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
        "2026-12-05",
      ],
      storedLongestStreak: 5,
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(expired.currentStreak, 0);
    assert.equal(expired.longestStreak, 5);
    assert.equal(expired.status, "expired");

    const restarted = evaluateIndividualStreak({
      qualifiedDateKeys: [
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
        "2026-12-05",
        "2026-12-11",
      ],
      storedLongestStreak: 5,
      timeZone: "UTC",
      referenceDate: ref,
    });
    assert.equal(restarted.currentStreak, 1);
    assert.equal(restarted.longestStreak, 5);
    assert.equal(restarted.status, "active");
  });

  it("respects IANA timezone boundaries cleanly", () => {
    // 2026-12-11T04:30:00Z is 2026-12-10 20:30 PST (America/Los_Angeles)
    // and 2026-12-11 13:30 JST (Asia/Tokyo)
    const instant = new Date("2026-12-11T04:30:00Z");
    assert.equal(getLocalDateKey(instant, "America/Los_Angeles"), "2026-12-10");
    assert.equal(getLocalDateKey(instant, "Asia/Tokyo"), "2026-12-11");

    // Sunday 2026-12-13 23:30 Lagos vs Monday 2026-12-14 07:30 Tokyo
    const weekBoundary = new Date("2026-12-13T22:30:00Z");
    assert.equal(getLocalWeekStartDateKey(weekBoundary, "Africa/Lagos"), "2026-12-07");
    assert.equal(getLocalWeekStartDateKey(weekBoundary, "Asia/Tokyo"), "2026-12-14");
  });
});

describe("Growth Streaks — Partnership Streak Engine", () => {
  it("activates a 1-week partnership streak only when both mentor and mentee contribute in the same Mon-Sun week", () => {
    const monday = new Date("2026-12-07T12:00:00Z");
    const wednesday = new Date("2026-12-09T12:00:00Z");

    const bothDone = evaluatePartnershipStreak({
      mentorshipStatus: "active",
      timeZone: "UTC",
      referenceDate: wednesday,
      weekRecords: [
        {
          weekStartDate: "2026-12-07",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: monday,
          menteeFirstActivityAt: wednesday,
          completedAt: wednesday,
        },
      ],
    });

    assert.equal(bothDone.currentStreak, 1);
    assert.equal(bothDone.longestStreak, 1);
    assert.equal(bothDone.status, "active");
    assert.equal(bothDone.currentWeek.weekCompleted, true);
    const unlocked = getUnlockedMilestones(
      bothDone.currentStreak,
      PARTNERSHIP_STREAK_MILESTONES,
    );
    assert.equal(unlocked.some((m) => m.key === "part_1w"), true);
  });

  it("does not complete week if mentor or mentee contribution is missing, and resets after week closes", () => {
    const midWeek = new Date("2026-12-09T12:00:00Z");
    const mentorOnly = evaluatePartnershipStreak({
      mentorshipStatus: "active",
      timeZone: "UTC",
      referenceDate: midWeek,
      weekRecords: [
        {
          weekStartDate: "2026-12-07",
          mentorQualified: true,
          menteeQualified: false,
          isPausedWeek: false,
          mentorFirstActivityAt: midWeek,
          menteeFirstActivityAt: null,
          completedAt: null,
        },
      ],
    });
    assert.equal(mentorOnly.currentStreak, 0);
    assert.equal(mentorOnly.currentWeek.weekCompleted, false);
    assert.equal(mentorOnly.status, "at_risk");

    const nextWeekAfterMissingMentee = evaluatePartnershipStreak({
      mentorshipStatus: "active",
      timeZone: "UTC",
      referenceDate: new Date("2026-12-16T12:00:00Z"),
      storedLongestStreak: 2,
      weekRecords: [
        {
          weekStartDate: "2026-11-23",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: new Date("2026-11-24T10:00:00Z"),
          menteeFirstActivityAt: new Date("2026-11-25T10:00:00Z"),
          completedAt: new Date("2026-11-25T10:00:00Z"),
        },
        {
          weekStartDate: "2026-11-30",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: new Date("2026-12-01T10:00:00Z"),
          menteeFirstActivityAt: new Date("2026-12-02T10:00:00Z"),
          completedAt: new Date("2026-12-02T10:00:00Z"),
        },
        {
          weekStartDate: "2026-12-07",
          mentorQualified: false,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: null,
          menteeFirstActivityAt: midWeek,
          completedAt: null,
        },
      ],
    });
    assert.equal(nextWeekAfterMissingMentee.currentStreak, 0);
    assert.equal(nextWeekAfterMissingMentee.longestStreak, 2);
    assert.equal(nextWeekAfterMissingMentee.status, "expired");
  });

  it("suspends streak penalties cleanly across paused weeks and resumes without reset", () => {
    const week1Done = new Date("2026-11-18T12:00:00Z");
    const resumedWeekDone = new Date("2026-12-09T12:00:00Z");

    // Paused for 2 weeks (2026-11-23 and 2026-11-30), then resumed 2026-12-07
    const resumed = evaluatePartnershipStreak({
      mentorshipStatus: "active",
      timeZone: "UTC",
      referenceDate: resumedWeekDone,
      weekRecords: [
        {
          weekStartDate: "2026-11-16",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: week1Done,
          menteeFirstActivityAt: week1Done,
          completedAt: week1Done,
        },
        {
          weekStartDate: "2026-11-23",
          mentorQualified: false,
          menteeQualified: false,
          isPausedWeek: true,
          mentorFirstActivityAt: null,
          menteeFirstActivityAt: null,
          completedAt: null,
        },
        {
          weekStartDate: "2026-11-30",
          mentorQualified: false,
          menteeQualified: false,
          isPausedWeek: true,
          mentorFirstActivityAt: null,
          menteeFirstActivityAt: null,
          completedAt: null,
        },
        {
          weekStartDate: "2026-12-07",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: resumedWeekDone,
          menteeFirstActivityAt: resumedWeekDone,
          completedAt: resumedWeekDone,
        },
      ],
    });

    assert.equal(resumed.currentStreak, 2);
    assert.equal(resumed.longestStreak, 2);
    assert.equal(resumed.status, "active");

    // Currently paused keeps streak protected
    const currentlyPaused = evaluatePartnershipStreak({
      mentorshipStatus: "paused",
      timeZone: "UTC",
      referenceDate: new Date("2026-12-16T12:00:00Z"),
      storedLongestStreak: 2,
      weekRecords: [
        {
          weekStartDate: "2026-11-16",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: week1Done,
          menteeFirstActivityAt: week1Done,
          completedAt: week1Done,
        },
        {
          weekStartDate: "2026-12-07",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: resumedWeekDone,
          menteeFirstActivityAt: resumedWeekDone,
          completedAt: resumedWeekDone,
        },
        {
          weekStartDate: "2026-11-23",
          mentorQualified: false,
          menteeQualified: false,
          isPausedWeek: true,
          mentorFirstActivityAt: null,
          menteeFirstActivityAt: null,
          completedAt: null,
        },
        {
          weekStartDate: "2026-11-30",
          mentorQualified: false,
          menteeQualified: false,
          isPausedWeek: true,
          mentorFirstActivityAt: null,
          menteeFirstActivityAt: null,
          completedAt: null,
        },
      ],
    });
    assert.equal(currentlyPaused.status, "paused");
    assert.equal(currentlyPaused.currentStreak, 2);
  });

  it("stops ended mentorships while preserving longest streak and prioritizes active featured partnership", () => {
    const endedEval = evaluatePartnershipStreak({
      mentorshipStatus: "completed",
      timeZone: "UTC",
      referenceDate: new Date("2026-12-11T12:00:00Z"),
      storedLongestStreak: 6,
      weekRecords: [
        {
          weekStartDate: "2026-12-07",
          mentorQualified: true,
          menteeQualified: true,
          isPausedWeek: false,
          mentorFirstActivityAt: new Date("2026-12-08T10:00:00Z"),
          menteeFirstActivityAt: new Date("2026-12-09T10:00:00Z"),
          completedAt: new Date("2026-12-09T10:00:00Z"),
        },
      ],
    });
    assert.equal(endedEval.status, "ended");
    assert.equal(endedEval.currentStreak, 0);
    assert.equal(endedEval.longestStreak, 6);

    const featured = pickFeaturedPartnership([
      {
        mentorshipId: "m-ended",
        mentorshipStatus: "completed",
        viewerRole: "mentee",
        partnerId: "u1",
        partnerName: "Ended Mentor",
        partnerImage: null,
        timezone: "UTC",
        ...endedEval,
        lastActivityAt: null,
      },
      {
        ...endedEval,
        mentorshipId: "m-active",
        mentorshipStatus: "active",
        viewerRole: "mentee",
        partnerId: "u2",
        partnerName: "Active Mentor",
        partnerImage: null,
        timezone: "UTC",
        currentStreak: 3,
        status: "active",
        lastActivityAt: "2026-12-10T10:00:00.000Z",
      },
    ]);
    assert.equal(featured?.mentorshipId, "m-active");
  });
});
