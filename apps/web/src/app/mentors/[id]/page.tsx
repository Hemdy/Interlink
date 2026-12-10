import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Calendar, ExternalLink, Globe, MapPin, ShieldCheck, Sparkles } from "lucide-react";
import { hasEntitlement, resolveMentorCommissionBps, resolveUserEntitlements } from "@interlink/billing";
import { formatCurrencyFromCents, formatDate } from "@interlink/utils";
import { PublicShell } from "@/components/layout/PublicShell";
import { Badge, Card } from "@/components/ui/Card";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { getMentorPublicDetail } from "@/features/discovery/infrastructure/mentorQueries";
import { MentorProfileActions } from "@/features/discovery/ui/MentorProfileActions";
import { getCurrentUser } from "@/lib/auth/session";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function MentorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  const mentor = await getMentorPublicDetail(id, user?.id ?? null);

  if (!mentor) {
    notFound();
  }

  const [mentorCommissionBps, viewerEntitlements] = await Promise.all([
    resolveMentorCommissionBps(mentor.userId),
    user ? resolveUserEntitlements(user.id) : Promise.resolve(null),
  ]);
  const hasPriorityRequests = hasEntitlement(viewerEntitlements, "mentee.priority_requests");
  const pricingCurrency = mentor.pricingCurrency || "USD";

  const canRequest = mentor.connectionState === "available";

  const slotOptions = mentor.availabilitySlots.map(
    (s) => `${dayNames[s.dayOfWeek]} ${s.startTime}–${s.endTime} (${s.timezone})`,
  );

  return (
    <PublicShell user={user}>
      <section className="bg-interlink-app-bg py-10">
        <div className="mx-auto max-w-[1160px] px-6 sm:px-10">
          <Link
            href="/mentors"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-interlink-muted hover:text-interlink-forest"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Mentor Directory
          </Link>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Main Profile Content */}
            <div className="space-y-6 lg:col-span-8">
              <Card className="overflow-hidden p-0">
                <div className="h-24 w-full bg-gradient-to-r from-interlink-forest/20 via-interlink-forest/10 to-interlink-gold/20 sm:h-28" />
                <div className="px-5 pb-6 sm:px-6">
                  <div className="-mt-10 flex flex-wrap items-end justify-between gap-4 sm:-mt-12">
                    <div className="flex flex-wrap items-end gap-4">
                      <div className="rounded-full bg-interlink-surface p-1 shadow-subtle">
                        <UserAvatar
                          src={mentor.profileImage}
                          firstName={mentor.firstName}
                          lastName={mentor.lastName}
                          size="xl"
                          previewable
                          previewSubtitle={
                            mentor.currentPosition
                              ? `${mentor.currentPosition}${mentor.organisation ? ` · ${mentor.organisation}` : ""}`
                              : undefined
                          }
                        />
                      </div>
                      <div className="pb-1">
                        <h1 className="font-display text-2xl font-semibold text-interlink-ink sm:text-3xl">
                          {mentor.firstName} {mentor.lastName}
                        </h1>
                        <p className="mt-1 text-sm text-interlink-muted">
                          {mentor.currentPosition}
                          {mentor.organisation ? ` at ${mentor.organisation}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {mentor.isFeaturedMentor && (
                        <Badge tone="gold">
                          <Sparkles className="h-3.5 w-3.5" /> Featured Mentor
                        </Badge>
                      )}
                      <Badge
                        tone={
                          mentor.verificationStatus === "verified"
                            ? "forest"
                            : mentor.verificationStatus === "reviewed"
                              ? "info"
                              : "neutral"
                        }
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {mentor.verificationStatus === "verified"
                          ? "Verified Mentor"
                          : mentor.verificationStatus === "reviewed"
                            ? "Profile Reviewed"
                            : "Registered Mentor"}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 text-xs">
                    {mentor.industryName && (
                      <span className="inline-flex items-center rounded-full bg-interlink-app-bg px-3 py-1 font-medium text-interlink-ink">
                        {mentor.industryName}
                      </span>
                    )}
                    <span className="inline-flex items-center rounded-full bg-interlink-app-bg px-3 py-1 font-medium text-interlink-ink">
                      {mentor.yearsOfExperience} yrs experience
                    </span>
                    {mentor.location && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-interlink-app-bg px-3 py-1 font-medium text-interlink-ink">
                        <MapPin className="h-3.5 w-3.5 text-interlink-forest" /> {mentor.location}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-interlink-app-bg px-3 py-1 font-medium capitalize text-interlink-ink">
                      <Globe className="h-3.5 w-3.5 text-interlink-forest" />{" "}
                      {mentor.sessionPreference.replace("_", " ")}
                    </span>
                  </div>

                  <div className="mt-6 border-t border-interlink-border/60 pt-5">
                    <h2 className="text-sm font-semibold text-interlink-ink">Biography</h2>
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-interlink-ink/85">
                      {mentor.biography}
                    </p>
                  </div>

                  {mentor.mentorshipApproach && (
                    <div className="mt-6 border-t border-interlink-border/60 pt-5">
                      <h2 className="text-sm font-semibold text-interlink-ink">
                        Mentorship Approach
                      </h2>
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-interlink-ink/85">
                        {mentor.mentorshipApproach}
                      </p>
                    </div>
                  )}

                  {mentor.qualifications && (
                    <div className="mt-6 border-t border-interlink-border/60 pt-5">
                      <h2 className="text-sm font-semibold text-interlink-ink">Qualifications</h2>
                      <p className="mt-2 text-sm text-interlink-ink/85">{mentor.qualifications}</p>
                    </div>
                  )}
                </div>
              </Card>

              <Card>
                <h2 className="text-sm font-semibold text-interlink-ink">
                  Areas of Expertise &amp; Skills
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {mentor.expertiseAreas.map((area) => (
                    <Badge key={area} tone="forest">
                      {area}
                    </Badge>
                  ))}
                  {mentor.skills.map((skill) => (
                    <Badge key={skill} tone="neutral">
                      {skill}
                    </Badge>
                  ))}
                </div>

                <div className="mt-6 border-t border-interlink-border/60 pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-interlink-muted">
                    Spoken Languages
                  </h3>
                  <p className="mt-1.5 text-sm text-interlink-ink">
                    {mentor.languages.join(", ")}
                  </p>
                </div>
              </Card>
            </div>

            {/* Sidebar Actions & Availability */}
            <div className="space-y-6 lg:col-span-4">
              <Card>
                <div className="mb-4 border-b border-interlink-border/60 pb-4">
                  <p className="text-xs font-medium text-interlink-muted">Mentorship Capacity</p>
                  <p className="mt-1 text-lg font-semibold text-interlink-ink">
                    {mentor.activeMenteeCount} / {mentor.maximumMentees} active mentees
                  </p>
                  <p className="mt-1 text-xs font-medium text-interlink-forest">
                    {mentor.availabilityStatus === "accepting"
                      ? "Accepting new mentorship requests"
                      : "Not accepting new requests right now"}
                  </p>
                </div>

                {/* Pricing & Package Options */}
                <div className="mb-4 space-y-2 border-b border-interlink-border/60 pb-4 text-xs">
                  <p className="font-semibold text-interlink-ink">Mentorship Options</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(mentor.pricingMode === "free" || mentor.offersFreeMentorship) && (
                      <Badge tone="forest">Free Mentorship ($0)</Badge>
                    )}
                    {mentor.pricingMode !== "free" &&
                      (mentor.hourlyRateCents ? (
                        <Badge tone="gold">
                          {formatCurrencyFromCents(mentor.hourlyRateCents, pricingCurrency)} / hr
                        </Badge>
                      ) : mentor.hourlyRateNgn ? (
                        <Badge tone="gold">
                          ₦{mentor.hourlyRateNgn.toLocaleString("en-NG")} / hr
                        </Badge>
                      ) : null)}
                    {mentor.pricingMode !== "free" &&
                      (mentor.sessionRateCents ? (
                        <Badge tone="gold">
                          {formatCurrencyFromCents(mentor.sessionRateCents, pricingCurrency)} / session
                        </Badge>
                      ) : mentor.sessionRateNgn ? (
                        <Badge tone="gold">
                          ₦{mentor.sessionRateNgn.toLocaleString("en-NG")} / session
                        </Badge>
                      ) : null)}
                    {mentor.pricingMode !== "free" &&
                      (mentor.monthlyRateCents ? (
                        <Badge tone="gold">
                          {formatCurrencyFromCents(mentor.monthlyRateCents, pricingCurrency)} / month
                        </Badge>
                      ) : mentor.monthlyRateNgn ? (
                        <Badge tone="gold">
                          ₦{mentor.monthlyRateNgn.toLocaleString("en-NG")} / month
                        </Badge>
                      ) : null)}
                  </div>
                </div>

                <MentorProfileActions
                  mentorId={mentor.userId}
                  mentorName={`${mentor.firstName} ${mentor.lastName}`}
                  initialSaved={mentor.isSaved}
                  canRequest={canRequest}
                  connectionState={mentor.connectionState}
                  connectedMentorshipId={mentor.connectedMentorshipId}
                  user={user}
                  pricing={{
                    pricingMode: mentor.pricingMode,
                    offersFreeMentorship: mentor.offersFreeMentorship,
                    pricingCurrency,
                    hourlyRateCents: mentor.hourlyRateCents,
                    sessionRateCents: mentor.sessionRateCents,
                    monthlyRateCents: mentor.monthlyRateCents,
                    hourlyRateNgn: mentor.hourlyRateNgn,
                    sessionRateNgn: mentor.sessionRateNgn,
                    monthlyRateNgn: mentor.monthlyRateNgn,
                  }}
                  commissionBps={mentorCommissionBps}
                  hasPriorityRequests={hasPriorityRequests}
                  slotOptions={slotOptions}
                />

                {(mentor.linkedinUrl || mentor.portfolioUrl) && (
                  <div className="mt-5 space-y-2 border-t border-interlink-border/60 pt-4 text-xs">
                    {mentor.linkedinUrl && (
                      <a
                        href={mentor.linkedinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between text-interlink-link hover:underline"
                      >
                        LinkedIn Profile <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {mentor.portfolioUrl && (
                      <a
                        href={mentor.portfolioUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between text-interlink-link hover:underline"
                      >
                        Portfolio / Website <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                )}
              </Card>

              <Card>
                <div className="flex items-center gap-2 text-sm font-semibold text-interlink-ink">
                  <Calendar className="h-4 w-4 text-interlink-forest" />
                  <span>Typical Availability</span>
                </div>
                {mentor.availabilitySlots.length > 0 ? (
                  <ul className="mt-3 space-y-2 text-xs text-interlink-ink/85">
                    {mentor.availabilitySlots.map((slot) => (
                      <li
                        key={slot.id}
                        className="flex items-center justify-between rounded-xl bg-interlink-app-bg px-3.5 py-2.5 text-interlink-ink"
                      >
                        <span className="font-medium">{dayNames[slot.dayOfWeek]}</span>
                        <span>
                          {slot.startTime} – {slot.endTime} ({slot.timezone})
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-interlink-muted">
                    Flexible scheduling coordinated inside the mentorship workspace.
                  </p>
                )}
                <p className="mt-4 text-[11px] text-interlink-muted">
                  Profile last updated {formatDate(mentor.updatedAt)}
                </p>
              </Card>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
