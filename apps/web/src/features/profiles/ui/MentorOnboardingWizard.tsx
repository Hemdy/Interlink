"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, Sparkles, Target, Users } from "lucide-react";
import { type MentorshipPricingMode } from "@interlink/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorAlert } from "@/components/ui/Feedback";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { AvatarUploadCard } from "@/features/profiles/ui/AvatarUploadCard";

interface IndustryOption {
  id: string;
  name: string;
}

const SPECIALIZATION_PRESETS = [
  "Software Engineering",
  "Product Management",
  "UI/UX Design",
  "Data Science & AI",
  "System Architecture",
  "Career Transition",
  "Leadership & Management",
  "Startup & Fundraising",
  "DevOps & Cloud",
  "Marketing & Growth",
];

const TARGET_MENTEE_OPTIONS = [
  "Students & Recent Graduates",
  "Early-Career Professionals",
  "Career Switchers",
  "Mid-Level Engineers & Builders",
  "Emerging Leaders & Managers",
  "Founders & Entrepreneurs",
];

export function MentorOnboardingWizard({
  industries,
  initialMentor,
  userFirstName,
  userLastName,
  initialProfileImage,
}: {
  industries: IndustryOption[];
  userFirstName: string;
  userLastName: string;
  initialProfileImage?: string | null;
  initialMentor?: {
    biography: string;
    currentPosition: string;
    organisation: string | null;
    industryId: string | null;
    yearsOfExperience: number;
    expertiseAreas: string[];
    skills: string[];
    mentorshipInterests?: string[];
    languages: string[];
    location: string | null;
    mentorshipApproach: string | null;
    mentorshipGoals?: string | null;
    targetMenteeTypes?: string[];
    expectedMenteeOutcomes?: string | null;
    sessionPreference: "online" | "in_person" | "hybrid";
    maximumMentees: number;
    pricingMode?: MentorshipPricingMode;
    visibility: "public" | "members_only" | "private";
  } | null;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Role & Specialization
  const [currentPosition, setCurrentPosition] = useState(initialMentor?.currentPosition ?? "");
  const [organisation, setOrganisation] = useState(initialMentor?.organisation ?? "");
  const [industryId, setIndustryId] = useState(initialMentor?.industryId ?? "");
  const [yearsOfExperience, setYearsOfExperience] = useState(
    String(initialMentor?.yearsOfExperience ?? 3),
  );
  const [selectedSpecializations, setSelectedSpecializations] = useState<string[]>(
    initialMentor?.expertiseAreas ?? [],
  );
  const [customSpecialization, setCustomSpecialization] = useState("");
  const [skillsText, setSkillsText] = useState(initialMentor?.skills.join(", ") ?? "");
  const [biography, setBiography] = useState(initialMentor?.biography ?? "");

  // Step 2: Mentorship Goals & Target Mentee Types
  const [mentorshipGoals, setMentorshipGoals] = useState(
    initialMentor?.mentorshipGoals ?? "",
  );
  const [targetMenteeTypes, setTargetMenteeTypes] = useState<string[]>(
    initialMentor?.targetMenteeTypes ?? [],
  );
  const [customMenteeType, setCustomMenteeType] = useState("");
  const [mentorshipInterestsText, setMentorshipInterestsText] = useState(
    initialMentor?.mentorshipInterests?.join(", ") ?? "",
  );

  // Step 3: Expected Outcomes, Approach & Availability
  const [expectedMenteeOutcomes, setExpectedMenteeOutcomes] = useState(
    initialMentor?.expectedMenteeOutcomes ?? "",
  );
  const [mentorshipApproach, setMentorshipApproach] = useState(
    initialMentor?.mentorshipApproach ?? "",
  );
  const [sessionPreference, setSessionPreference] = useState<"online" | "in_person" | "hybrid">(
    initialMentor?.sessionPreference ?? "online",
  );
  const [maximumMentees, setMaximumMentees] = useState(
    String(initialMentor?.maximumMentees ?? 3),
  );
  const [languagesText, setLanguagesText] = useState(
    initialMentor?.languages.join(", ") ?? "English",
  );
  const [location, setLocation] = useState(initialMentor?.location ?? "");

  function splitCsv(val: string): string[] {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function toggleChip(list: string[], setList: (next: string[]) => void, value: string) {
    if (list.includes(value)) {
      setList(list.filter((item) => item !== value));
    } else {
      setList([...list, value]);
    }
  }

  function addCustomItem(
    raw: string,
    setRaw: (v: string) => void,
    list: string[],
    setList: (next: string[]) => void,
  ) {
    const items = splitCsv(raw);
    if (items.length === 0) return;
    const merged = Array.from(new Set([...list, ...items]));
    setList(merged);
    setRaw("");
  }

  function validateStep(current: 1 | 2 | 3): string | null {
    if (current === 1) {
      if (currentPosition.trim().length < 2) return "Enter your current position or title.";
      const allSpecs = Array.from(
        new Set([...selectedSpecializations, ...splitCsv(customSpecialization)]),
      );
      if (allSpecs.length === 0) {
        return "Select or add at least one area of specialization & expertise.";
      }
      if (biography.trim().length < 20) {
        return "Please write at least 20 characters in your professional summary.";
      }
    }
    if (current === 2) {
      if (mentorshipGoals.trim().length < 10) {
        return "Describe your mentorship goals and objectives (at least 10 characters).";
      }
      const allTargets = Array.from(
        new Set([...targetMenteeTypes, ...splitCsv(customMenteeType)]),
      );
      if (allTargets.length === 0) {
        return "Select at least one type of mentee you intend to support.";
      }
    }
    if (current === 3) {
      if (expectedMenteeOutcomes.trim().length < 10) {
        return "Describe the outcomes you hope to achieve with your mentees.";
      }
      if (splitCsv(languagesText).length === 0) {
        return "Add at least one spoken language.";
      }
    }
    return null;
  }

  function goNext() {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    if (step === 1 && customSpecialization.trim()) {
      addCustomItem(
        customSpecialization,
        setCustomSpecialization,
        selectedSpecializations,
        setSelectedSpecializations,
      );
    }
    if (step === 2 && customMenteeType.trim()) {
      addCustomItem(customMenteeType, setCustomMenteeType, targetMenteeTypes, setTargetMenteeTypes);
    }
    setStep((prev) => (prev < 3 ? ((prev + 1) as 1 | 2 | 3) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const err = validateStep(3);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setSaving(true);

    const expertiseAreas = Array.from(
      new Set([...selectedSpecializations, ...splitCsv(customSpecialization)]),
    );
    const resolvedTargetTypes = Array.from(
      new Set([...targetMenteeTypes, ...splitCsv(customMenteeType)]),
    );

    try {
      const res = await fetch("/api/v1/mentors/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPosition: currentPosition.trim(),
          organisation: organisation.trim() || null,
          industryId: industryId || null,
          yearsOfExperience: Number.parseInt(yearsOfExperience, 10) || 0,
          expertiseAreas,
          skills: splitCsv(skillsText),
          mentorshipInterests: splitCsv(mentorshipInterestsText),
          biography: biography.trim(),
          mentorshipGoals: mentorshipGoals.trim(),
          targetMenteeTypes: resolvedTargetTypes,
          expectedMenteeOutcomes: expectedMenteeOutcomes.trim(),
          mentorshipApproach: mentorshipApproach.trim() || mentorshipGoals.trim(),
          sessionPreference,
          availabilityStatus: "accepting",
          maximumMentees: Number.parseInt(maximumMentees, 10) || 3,
          languages: splitCsv(languagesText),
          location: location.trim() || null,
          pricingMode: initialMentor?.pricingMode ?? "free",
          offersFreeMentorship: true,
          visibility: initialMentor?.visibility ?? "public",
          onboardingCompleted: true,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Unable to save mentor onboarding details.");
        return;
      }

      pushToast({
        kind: "success",
        title: "Mentor onboarding complete!",
        description: "Intelligent mentee matching is now active for your profile.",
      });
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error saving mentor onboarding.");
    } finally {
      setSaving(false);
    }
  }

  const stepsMeta = [
    { id: 1 as const, label: "Expertise", icon: Sparkles },
    { id: 2 as const, label: "Goals & Mentees", icon: Users },
    { id: 3 as const, label: "Outcomes", icon: Target },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      <Card className="bg-gradient-to-br from-interlink-forest/[0.08] via-interlink-surface to-interlink-surface">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-interlink-forest/12 px-3 py-1 text-[11px] font-semibold text-interlink-forest">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Mentor Onboarding
            </span>
            <h1 className="mt-2 font-display text-2xl font-semibold text-interlink-ink">
              Tailor Your Mentorship Profile
            </h1>
            <p className="mt-1 text-xs text-interlink-muted">
              Tell us who you mentor, your areas of expertise, and the outcomes you drive so we can
              match you intelligently with the right mentees.
            </p>
          </div>
          <AvatarUploadCard
            firstName={userFirstName}
            lastName={userLastName}
            initialProfileImage={initialProfileImage}
            compact
          />
        </div>

        {/* Step Indicator */}
        <div className="mt-5 grid grid-cols-3 gap-2">
          {stepsMeta.map((s) => {
            const Icon = s.icon;
            const isCurrent = step === s.id;
            const isDone = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step) setStep(s.id);
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-xs font-semibold transition-all ${
                  isCurrent
                    ? "bg-interlink-forest text-white shadow-subtle"
                    : isDone
                      ? "bg-interlink-forest/15 text-interlink-forest"
                      : "bg-interlink-app-bg text-interlink-muted"
                }`}
              >
                {isDone ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {error && <ErrorAlert message={error} />}

      <form onSubmit={handleSubmit} className="space-y-5">
        {step === 1 && (
          <Card className="space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                1. Specialization &amp; Areas of Expertise
              </h2>
              <p className="mt-0.5 text-xs text-interlink-muted">
                Highlight your domain experience so compatible mentees discover you first.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Current Position / Role"
                placeholder="e.g., Staff Software Engineer"
                value={currentPosition}
                onChange={(e) => setCurrentPosition(e.target.value)}
                required
              />
              <Input
                label="Organisation / Company"
                placeholder="e.g., Paystack"
                value={organisation}
                onChange={(e) => setOrganisation(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Select
                label="Primary Industry"
                value={industryId}
                onChange={(e) => setIndustryId(e.target.value)}
              >
                <option value="">Select Industry</option>
                {industries.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.name}
                  </option>
                ))}
              </Select>
              <Input
                label="Years of Experience"
                type="number"
                min={0}
                max={70}
                value={yearsOfExperience}
                onChange={(e) => setYearsOfExperience(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-interlink-ink">
                Areas of Specialization &amp; Expertise
              </label>
              <p className="mt-0.5 text-[11px] text-interlink-muted">
                Select topics below or add your own custom areas.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {SPECIALIZATION_PRESETS.map((item) => {
                  const selected = selectedSpecializations.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() =>
                        toggleChip(selectedSpecializations, setSelectedSpecializations, item)
                      }
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                        selected
                          ? "bg-interlink-forest text-white shadow-subtle"
                          : "bg-interlink-app-bg text-interlink-ink hover:bg-interlink-forest/12 hover:text-interlink-forest"
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
                {selectedSpecializations
                  .filter((s) => !SPECIALIZATION_PRESETS.includes(s))
                  .map((custom) => (
                    <button
                      key={custom}
                      type="button"
                      onClick={() =>
                        toggleChip(selectedSpecializations, setSelectedSpecializations, custom)
                      }
                      className="rounded-full bg-interlink-forest px-3.5 py-1.5 text-xs font-semibold text-white shadow-subtle"
                    >
                      {custom} &times;
                    </button>
                  ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Input
                  placeholder="Add custom specialization (e.g., Fintech Compliance)"
                  value={customSpecialization}
                  onChange={(e) => setCustomSpecialization(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomItem(
                        customSpecialization,
                        setCustomSpecialization,
                        selectedSpecializations,
                        setSelectedSpecializations,
                      );
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    addCustomItem(
                      customSpecialization,
                      setCustomSpecialization,
                      selectedSpecializations,
                      setSelectedSpecializations,
                    )
                  }
                >
                  Add
                </Button>
              </div>
            </div>

            <Input
              label="Core Technical or Domain Skills (comma-separated)"
              placeholder="TypeScript, Distributed Systems, Portfolio Reviews"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
            />

            <Textarea
              label="Professional Summary & Bio"
              placeholder="Share your background, milestones, and why you mentor emerging talent..."
              value={biography}
              onChange={(e) => setBiography(e.target.value)}
              rows={3}
              required
            />
          </Card>
        )}

        {step === 2 && (
          <Card className="space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                2. Mentorship Goals &amp; Types of Mentees
              </h2>
              <p className="mt-0.5 text-xs text-interlink-muted">
                These signals directly power intelligent mentor-mentee matching recommendations.
              </p>
            </div>

            <Textarea
              label="Your Mentorship Goals & Objectives"
              placeholder="What do you aim to achieve as a mentor? (e.g., Help early-career developers master system design, ship portfolio projects, and pass technical interviews)"
              value={mentorshipGoals}
              onChange={(e) => setMentorshipGoals(e.target.value)}
              rows={4}
              required
            />

            <div>
              <label className="block text-xs font-semibold text-interlink-ink">
                Types of Mentees You Intend to Support
              </label>
              <p className="mt-0.5 text-[11px] text-interlink-muted">
                Select every mentee stage or background you can best guide.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {TARGET_MENTEE_OPTIONS.map((item) => {
                  const selected = targetMenteeTypes.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleChip(targetMenteeTypes, setTargetMenteeTypes, item)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                        selected
                          ? "bg-interlink-forest text-white shadow-subtle"
                          : "bg-interlink-app-bg text-interlink-ink hover:bg-interlink-forest/12 hover:text-interlink-forest"
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
                {targetMenteeTypes
                  .filter((s) => !TARGET_MENTEE_OPTIONS.includes(s))
                  .map((custom) => (
                    <button
                      key={custom}
                      type="button"
                      onClick={() => toggleChip(targetMenteeTypes, setTargetMenteeTypes, custom)}
                      className="rounded-full bg-interlink-forest px-3.5 py-1.5 text-xs font-semibold text-white shadow-subtle"
                    >
                      {custom} &times;
                    </button>
                  ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Input
                  placeholder="Add custom mentee group (e.g., Remote Engineers in Africa)"
                  value={customMenteeType}
                  onChange={(e) => setCustomMenteeType(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomItem(
                        customMenteeType,
                        setCustomMenteeType,
                        targetMenteeTypes,
                        setTargetMenteeTypes,
                      );
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    addCustomItem(
                      customMenteeType,
                      setCustomMenteeType,
                      targetMenteeTypes,
                      setTargetMenteeTypes,
                    )
                  }
                >
                  Add
                </Button>
              </div>
            </div>

            <Input
              label="Mentorship Focus Topics (comma-separated)"
              placeholder="Interview Prep, Career Growth, Technical Leadership"
              value={mentorshipInterestsText}
              onChange={(e) => setMentorshipInterestsText(e.target.value)}
            />
          </Card>
        )}

        {step === 3 && (
          <Card className="space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                3. Expected Outcomes &amp; Mentoring Preferences
              </h2>
              <p className="mt-0.5 text-xs text-interlink-muted">
                Outline concrete transformations mentees can expect by working with you.
              </p>
            </div>

            <Textarea
              label="Outcomes You Hope to Achieve Through Mentorship"
              placeholder="e.g., Mentees will build production-ready architecture skills, receive actionable resume/portfolio feedback, and gain clarity on senior career milestones."
              value={expectedMenteeOutcomes}
              onChange={(e) => setExpectedMenteeOutcomes(e.target.value)}
              rows={4}
              required
            />

            <Textarea
              label="Mentoring Style & Cadence (Optional)"
              placeholder="e.g., Bi-weekly 1-on-1 check-ins, async code/portfolio reviews, and milestone accountability."
              value={mentorshipApproach}
              onChange={(e) => setMentorshipApproach(e.target.value)}
              rows={3}
            />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Select
                label="Preferred Session Format"
                value={sessionPreference}
                onChange={(e) =>
                  setSessionPreference(e.target.value as "online" | "in_person" | "hybrid")
                }
              >
                <option value="online">Online</option>
                <option value="in_person">In-Person</option>
                <option value="hybrid">Hybrid</option>
              </Select>
              <Input
                label="Maximum Active Mentees"
                type="number"
                min={1}
                max={25}
                value={maximumMentees}
                onChange={(e) => setMaximumMentees(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Spoken Languages (comma-separated)"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                required
              />
              <Input
                label="City / Location (Optional)"
                placeholder="e.g., Lagos, Nigeria"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </Card>
        )}

        {/* Wizard Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : prev));
              }}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={() => router.push("/profile?tab=edit")}>
              Open Full Editor
            </Button>
          )}

          {step < 3 ? (
            <Button type="button" onClick={goNext}>
              Continue <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button type="submit" loading={saving}>
              Complete Mentor Onboarding
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
