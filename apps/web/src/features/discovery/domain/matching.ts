import type { PublicMentorSummary } from "@interlink/types";

interface MenteePreferences {
  industryInterestId: string | null;
  careerInterests: string[];
  skillsToDevelop: string[];
  careerAspirations: string;
  currentChallenges?: string | null;
  mentorshipExpectations?: string | null;
  learningObjectives?: string | null;
  currentOccupation?: string | null;
  education?: string | null;
  preferredLanguage: string;
  sessionPreference: string;
}

const STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "into",
  "from",
  "that",
  "this",
  "have",
  "want",
  "help",
  "work",
  "build",
  "grow",
  "your",
  "their",
  "over",
  "more",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function inferMenteeStageKeywords(mentee: MenteePreferences): string[] {
  const combined = [
    mentee.currentOccupation ?? "",
    mentee.education ?? "",
    mentee.careerAspirations,
    mentee.currentChallenges ?? "",
  ]
    .join(" ")
    .toLowerCase();

  const tags: string[] = [];
  if (/(student|undergrad|grad|university|college|intern|fresh)/.test(combined)) {
    tags.push("student", "graduate", "recent");
  }
  if (/(entry|junior|early|beginner|starting|associate)/.test(combined)) {
    tags.push("early", "junior", "entry");
  }
  if (/(switch|transition|pivot|chang|new field|break into)/.test(combined)) {
    tags.push("switch", "transition", "pivot");
  }
  if (/(mid|senior|lead|manager|staff|principal|architect)/.test(combined)) {
    tags.push("mid", "senior", "lead");
  }
  if (/(founder|startup|entrepreneur|business owner|ceo)/.test(combined)) {
    tags.push("founder", "entrepreneur", "startup");
  }
  return tags;
}

export function scoreMentorCompatibility(
  mentor: PublicMentorSummary,
  mentee: MenteePreferences | null,
): { score: number; reasons: string[] } {
  if (!mentee) {
    return { score: 0, reasons: [] };
  }

  let score = 0;
  const reasons: string[] = [];

  // 1. Industry alignment (20%)
  if (mentee.industryInterestId && mentor.industryId === mentee.industryInterestId) {
    score += 20;
    if (mentor.industryName) {
      reasons.push(`Matches your target industry (${mentor.industryName})`);
    }
  }

  // 2. Specialization, expertise & mentorship interests alignment (25%)
  const menteeTopics = [...mentee.careerInterests, ...mentee.skillsToDevelop].map((i) =>
    i.toLowerCase(),
  );
  const mentorSpecializations = [
    ...mentor.expertiseTags,
    ...(mentor.mentorshipInterests ?? []),
  ];
  const overlappingExpertise = Array.from(
    new Set(
      mentorSpecializations.filter((area) =>
        menteeTopics.some(
          (interest) =>
            area.toLowerCase().includes(interest) || interest.includes(area.toLowerCase()),
        ),
      ),
    ),
  );
  if (overlappingExpertise.length > 0) {
    const ratio = Math.min(1, overlappingExpertise.length / Math.max(1, mentee.careerInterests.length));
    score += Math.round(13 + ratio * 12);
    reasons.push(`Specializes in ${overlappingExpertise.slice(0, 2).join(", ")}`);
  }

  // 3. Mentorship goals, expected outcomes, & mentee aspirations/challenges alignment (25%)
  const menteeNarrative = [
    mentee.careerAspirations,
    mentee.currentChallenges ?? "",
    mentee.mentorshipExpectations ?? "",
    mentee.learningObjectives ?? "",
  ].join(" ");
  const mentorNarrative = [
    mentor.mentorshipGoals ?? "",
    mentor.expectedMenteeOutcomes ?? "",
    mentor.mentorshipApproach ?? "",
    mentor.biography,
    mentor.currentPosition,
  ].join(" ");

  const goalTokens = new Set(tokenize(menteeNarrative));
  const mentorTokens = Array.from(new Set(tokenize(mentorNarrative)));
  const goalOverlap = mentorTokens.filter((token) => goalTokens.has(token));
  if (goalOverlap.length > 0) {
    score += Math.min(25, goalOverlap.length * 5);
    if (mentor.mentorshipGoals || mentor.expectedMenteeOutcomes) {
      reasons.push("Mentorship goals & expected outcomes align with your needs");
    } else {
      reasons.push("Background aligns with your career aspirations");
    }
  }

  // 4. Target mentee types & stage alignment (15%)
  const targetTypes = (mentor.targetMenteeTypes ?? []).map((t) => t.toLowerCase());
  if (targetTypes.length > 0) {
    const stageKeywords = inferMenteeStageKeywords(mentee);
    const matchedTypes = (mentor.targetMenteeTypes ?? []).filter((rawType) => {
      const lower = rawType.toLowerCase();
      return (
        stageKeywords.some((kw) => lower.includes(kw)) ||
        menteeTopics.some((topic) => lower.includes(topic) || topic.includes(lower))
      );
    });
    if (matchedTypes.length > 0) {
      score += 15;
      reasons.push(`Tailored for ${matchedTypes[0]}`);
    } else if (targetTypes.some((t) => t.includes("all") || t.includes("any"))) {
      score += 8;
    }
  } else {
    // Baseline 5 points when skills to develop align closely even without explicit targetMenteeTypes
    const skillOverlap = mentee.skillsToDevelop.some((s) =>
      mentor.expertiseTags.some((a) => a.toLowerCase().includes(s.toLowerCase())),
    );
    if (skillOverlap) score += 8;
  }

  // 5. Language, session format & active accepting capacity (15%)
  const speaksLanguage = mentor.languages.some(
    (lang) => lang.toLowerCase() === mentee.preferredLanguage.toLowerCase(),
  );
  if (speaksLanguage) score += 5;

  if (
    mentor.sessionPreference === mentee.sessionPreference ||
    mentor.sessionPreference === "hybrid"
  ) {
    score += 5;
  }

  if (
    mentor.availabilityStatus === "accepting" &&
    mentor.activeMenteeCount < mentor.maximumMentees
  ) {
    score += 5;
    reasons.push("Currently accepting new mentees");
  }

  return { score: Math.min(100, score), reasons };
}
