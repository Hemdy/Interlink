"use client";

import React, { useMemo, useState } from "react";
import type { CommunityPostType } from "@interlink/types";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  ExternalLink,
  FileText,
  Film,
  HelpCircle,
  MessageSquarePlus,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ErrorAlert } from "@/components/ui/Feedback";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import {
  formatFileSize,
  MediaDropzone,
  type UploadedMediaResult,
} from "@/components/ui/media/MediaDropzone";
import type { CommunityPostItem } from "@/features/content/infrastructure/postQueries";
import { postJson } from "@/lib/api/client";

type PostFormat = "video" | "resource";
type WizardStep = 1 | 2 | 3;

const POST_TYPES: Array<{
  id: CommunityPostType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "resource", label: "Resource", icon: BookOpen },
  { id: "post", label: "Post", icon: MessageSquarePlus },
  { id: "opportunity", label: "Opportunity", icon: Briefcase },
  { id: "question", label: "Question", icon: HelpCircle },
];

const SUGGESTED_TOPICS = [
  "Career Growth",
  "Engineering",
  "Product & Design",
  "Mentorship Tips",
  "Opportunities",
  "Interview Prep",
];

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 1, label: "Upload" },
  { id: 2, label: "Details" },
  { id: 3, label: "Publish" },
];

function buildPostBody(caption: string, description: string): string {
  const cleanCaption = caption.trim();
  const cleanDescription = description.trim();
  if (cleanCaption && cleanDescription) {
    return `${cleanCaption}\n\n${cleanDescription}`;
  }
  return cleanCaption || cleanDescription;
}

export function CreatePostModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (post: CommunityPostItem) => void;
}) {
  const { pushToast } = useToast();

  const [step, setStep] = useState<WizardStep>(1);
  const [format, setFormat] = useState<PostFormat>("video");
  const [postType, setPostType] = useState<CommunityPostType>("post");
  const [topic, setTopic] = useState("Career Growth");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [description, setDescription] = useState("");
  const [externalLink, setExternalLink] = useState("");

  const [media, setMedia] = useState<UploadedMediaResult | null>(null);
  const [uploadStatus, setUploadStatus] = useState<
    "idle" | "uploading" | "uploaded" | "error"
  >("idle");
  const [dropzoneKey, setDropzoneKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const combinedBody = useMemo(
    () => buildPostBody(caption, description),
    [caption, description],
  );

  function resetForm() {
    setStep(1);
    setFormat("video");
    setPostType("post");
    setTopic("Career Growth");
    setTitle("");
    setCaption("");
    setDescription("");
    setExternalLink("");
    setMedia(null);
    setUploadStatus("idle");
    setDropzoneKey((k) => k + 1);
    setError(null);
  }

  function handleFormatSwitch(nextFormat: PostFormat) {
    if (nextFormat === format) return;
    setFormat(nextFormat);
    setPostType(nextFormat === "resource" ? "resource" : "post");
    setMedia(null);
    setUploadStatus("idle");
    setDropzoneKey((k) => k + 1);
    setError(null);
  }

  function handleClose() {
    if (submitting) return;
    resetForm();
    onClose();
  }

  function goToStep2(allowTextOnly = false) {
    setError(null);
    if (uploadStatus === "uploading") {
      setError("Please wait for the file upload to finish before continuing.");
      return;
    }
    if (format === "video" && (!media || media.category !== "video")) {
      setError("Please select and finish uploading a video clip (MP4, WebM, MOV, or M4V).");
      return;
    }
    if (format === "resource" && !allowTextOnly && externalLink.trim()) {
      try {
        new URL(externalLink.trim());
      } catch {
        setError("Enter a valid https:// resource URL or clear the field.");
        return;
      }
    }
    setStep(2);
  }

  function goToStep3() {
    setError(null);
    if (format === "resource" && title.trim().length < 2) {
      setError("Please enter a concise title for your resource.");
      return;
    }
    if (combinedBody.length < 3) {
      setError("Add a short caption or description (at least 3 characters) before reviewing.");
      return;
    }
    if (topic.trim().length < 2) {
      setError("Please select or enter a topic.");
      return;
    }
    if (externalLink.trim()) {
      try {
        new URL(externalLink.trim());
      } catch {
        setError("Enter a valid URL starting with https://.");
        return;
      }
    }
    setStep(3);
  }

  async function handlePublish() {
    setError(null);
    if (combinedBody.length < 3) {
      setError("Please add a caption or description before publishing.");
      setStep(2);
      return;
    }

    setSubmitting(true);
    try {
      const res = await postJson<{ post: CommunityPostItem }>(
        "/api/v1/posts",
        {
          postType,
          topic: topic.trim() || "Community",
          title: title.trim() || null,
          body: combinedBody,
          mediaUrl: media?.url ?? null,
          mediaType: media?.category ?? null,
          externalLink: externalLink.trim() || null,
        },
        "Unable to publish your post right now.",
      );

      if (!res.ok || !res.data?.post) {
        setError(res.errorMessage ?? "Unable to publish post.");
        return;
      }

      onCreated(res.data.post);
      pushToast({
        kind: "success",
        title: format === "video" ? "Video published to feed" : "Resource published to feed",
        description: "Community members can now discover, like, and comment on your post.",
      });
      resetForm();
      onClose();
    } catch {
      setError("Network error while publishing post.");
    } finally {
      setSubmitting(false);
    }
  }

  const stepHeaderLabel =
    step === 1
      ? format === "video"
        ? "Upload Video"
        : "Upload Written Resource"
      : step === 2
        ? "Add Details"
        : "Review & Publish";

  const canProceedStep1 =
    uploadStatus !== "uploading" &&
    (format === "video"
      ? Boolean(media && media.category === "video" && uploadStatus === "uploaded")
      : true);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Create Post"
      maxWidthClass="max-w-xl"
      containerClassName="overflow-hidden rounded-3xl border border-interlink-border bg-interlink-surface shadow-modal"
      hideCloseButton
    >
      {/* Instagram-inspired Wizard Top Bar */}
      <div className="border-b border-interlink-border bg-interlink-surface px-4 py-3 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          {step === 1 ? (
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              aria-label="Cancel post creation"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-interlink-muted transition-colors hover:bg-interlink-app-bg hover:text-interlink-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep((s) => (s === 3 ? 2 : 1));
              }}
              disabled={submitting}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-app-bg"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </button>
          )}

          <h2 className="font-display text-sm font-semibold text-interlink-ink sm:text-base">
            {stepHeaderLabel}
          </h2>

          {step === 1 && (
            <Button
              type="button"
              size="sm"
              disabled={!canProceedStep1}
              onClick={() => goToStep2(false)}
              className="rounded-full px-4"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          {step === 2 && (
            <Button
              type="button"
              size="sm"
              onClick={goToStep3}
              className="rounded-full px-4"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          {step === 3 && (
            <Button
              type="button"
              size="sm"
              loading={submitting}
              onClick={() => void handlePublish()}
              className="rounded-full px-4"
            >
              Publish
            </Button>
          )}
        </div>

        {/* 3-Step Visual Progress Pills */}
        <div className="mt-3 grid grid-cols-3 gap-2" aria-label="Post creation steps">
          {STEPS.map((item) => {
            const completed = step > item.id;
            const current = step === item.id;
            return (
              <div key={item.id} className="space-y-1">
                <div
                  className={`h-1 w-full rounded-full transition-colors ${
                    completed || current
                      ? "bg-interlink-forest"
                      : "bg-interlink-border/70"
                  }`}
                />
                <p
                  className={`flex items-center justify-center gap-1 text-[11px] font-semibold ${
                    current
                      ? "text-interlink-forest"
                      : completed
                        ? "text-interlink-ink"
                        : "text-interlink-muted"
                  }`}
                >
                  {completed ? (
                    <Check className="h-3 w-3 text-interlink-forest" aria-hidden="true" />
                  ) : (
                    <span>{item.id}.</span>
                  )}
                  <span>{item.label}</span>
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="max-h-[75dvh] space-y-4 overflow-y-auto p-4 sm:p-5">
        {error && <ErrorAlert message={error} />}

        {/* STEP 1 – UPLOAD */}
        <div className={step === 1 ? "space-y-4" : "hidden"}>
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-interlink-border bg-interlink-app-bg/60 p-1">
            <button
              type="button"
              onClick={() => handleFormatSwitch("video")}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                format === "video"
                  ? "bg-interlink-surface text-interlink-forest shadow-subtle"
                  : "text-interlink-muted hover:text-interlink-ink"
              }`}
            >
              <Film className="h-4 w-4" aria-hidden="true" />
              <span>Video</span>
            </button>
            <button
              type="button"
              onClick={() => handleFormatSwitch("resource")}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                format === "resource"
                  ? "bg-interlink-surface text-interlink-forest shadow-subtle"
                  : "text-interlink-muted hover:text-interlink-ink"
              }`}
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Written Resource</span>
            </button>
          </div>

          <div className="rounded-2xl border border-interlink-border/80 bg-interlink-app-bg/35 p-3.5">
            <p className="text-xs font-semibold text-interlink-ink">
              {format === "video"
                ? "Select a video from your device"
                : "Upload a document, study guide, or cover image (optional)"}
            </p>
            <p className="mt-0.5 text-[11px] text-interlink-muted">
              {format === "video"
                ? "MP4, WebM, MOV, or M4V up to 25 MB. Preview & trim before continuing."
                : "Supports PDF, DOCX, TXT, MD, or JPEG/PNG/WebP images up to 10 MB."}
            </p>

            <div className="mt-3">
              <MediaDropzone
                key={`${format}-${dropzoneKey}`}
                acceptKind={format === "video" ? "video" : "all"}
                purpose="post"
                cropAspect="free"
                largeVideoPreview
                onUploaded={(res) => {
                  setError(null);
                  setMedia(res);
                }}
                onRemoved={() => setMedia(null)}
                onStatusChange={setUploadStatus}
              />
            </div>
          </div>

          {format === "resource" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-interlink-border bg-interlink-app-bg/30 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-interlink-ink">
                  Publishing a written article only?
                </p>
                <p className="text-[11px] text-interlink-muted">
                  Continue directly to write your title, caption, and full article text.
                </p>
              </div>
              <button
                type="button"
                disabled={uploadStatus === "uploading"}
                onClick={() => goToStep2(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-interlink-forest/15 px-3.5 py-1.5 text-xs font-semibold text-interlink-forest transition-colors hover:bg-interlink-forest/25 disabled:opacity-50"
              >
                Write Article
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* STEP 2 – DETAILS */}
        {step === 2 && (
          <div className="space-y-4">
            {/* Compact Step-1 Media Summary */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-interlink-forest/15 text-interlink-forest">
                  {media?.category === "video" ? (
                    <Film className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-interlink-ink">
                    {media
                      ? media.fileName
                      : format === "resource"
                        ? "Written article (no file attached)"
                        : "Video ready"}
                  </p>
                  <p className="text-[11px] text-interlink-muted">
                    {media
                      ? `${media.category} · ${formatFileSize(media.size)}${media.durationLabel ? ` · ${media.durationLabel}` : ""}`
                      : "Text-first resource"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="shrink-0 text-xs font-semibold text-interlink-forest hover:underline"
              >
                Change
              </button>
            </div>

            <Input
              label={format === "resource" ? "Title" : "Title (optional)"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                format === "video"
                  ? "Give your video a clear headline..."
                  : "e.g., Frontend System Design Interview Checklist"
              }
              required={format === "resource"}
            />

            <div>
              <label
                htmlFor="create-post-caption"
                className="mb-1.5 block text-xs font-semibold text-interlink-ink"
              >
                Caption
              </label>
              <textarea
                id="create-post-caption"
                rows={2}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={
                  format === "video"
                    ? "Write a punchy caption summarizing what viewers will learn..."
                    : "Write a brief 1-2 line summary that appears at the top..."
                }
                className="w-full rounded-2xl border border-interlink-border bg-interlink-app-bg/40 px-3.5 py-2.5 text-base text-interlink-ink placeholder:text-interlink-muted focus:border-interlink-forest focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="create-post-description"
                className="mb-1.5 block text-xs font-semibold text-interlink-ink"
              >
                {format === "resource" ? "Description / Article Content" : "Description (optional)"}
              </label>
              <textarea
                id="create-post-description"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  format === "resource"
                    ? "Share detailed guidance, key steps, takeaways, or full article notes..."
                    : "Add helpful context, timestamps, or key takeaways for mentees..."
                }
                className="w-full rounded-2xl border border-interlink-border bg-interlink-app-bg/40 px-3.5 py-2.5 text-base text-interlink-ink placeholder:text-interlink-muted focus:border-interlink-forest focus:outline-none sm:text-sm"
              />
            </div>

            {/* Topic & Category */}
            <div>
              <Input
                label="Topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Career Growth"
                required
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUGGESTED_TOPICS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setTopic(item)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      topic === item
                        ? "bg-interlink-forest/15 text-interlink-forest"
                        : "border border-interlink-border bg-interlink-app-bg/50 text-interlink-muted hover:text-interlink-ink"
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-interlink-ink">Post Label</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {POST_TYPES.map((item) => {
                    const Icon = item.icon;
                    const active = postType === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPostType(item.id)}
                        className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors ${
                          active
                            ? "border-interlink-forest bg-interlink-forest text-white"
                            : "border-interlink-border bg-interlink-app-bg/40 text-interlink-muted hover:text-interlink-ink"
                        }`}
                      >
                        <Icon className="h-3 w-3" aria-hidden="true" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Input
                label="Reference Link (optional)"
                type="url"
                value={externalLink}
                onChange={(e) => setExternalLink(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>
        )}

        {/* STEP 3 – REVIEW & PUBLISH */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-2xl bg-interlink-forest/10 px-3.5 py-2.5 text-xs font-medium text-interlink-forest">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Preview how your {format === "video" ? "video" : "resource"} will appear on the public feed.</span>
            </div>

            <article className="overflow-hidden rounded-2xl border border-interlink-border bg-interlink-app-bg/45 shadow-subtle">
              <div className="flex items-center justify-between gap-2 border-b border-interlink-border/60 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-interlink-forest px-2.5 py-0.5 text-[11px] font-semibold capitalize text-white">
                    {postType}
                  </span>
                  <span className="rounded-full border border-interlink-border bg-interlink-surface px-2.5 py-0.5 text-[11px] font-medium text-interlink-muted">
                    {topic.trim() || "Community"}
                  </span>
                </div>
                <span className="text-[11px] text-interlink-muted">Ready to publish</span>
              </div>

              {media && media.category === "video" && (
                <div className="bg-black">
                  <video
                    src={media.signedUrl ?? media.url}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-72 w-full object-contain"
                  />
                </div>
              )}

              {media && media.category === "image" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={media.signedUrl ?? media.url}
                  alt={title || "Uploaded cover"}
                  className="max-h-64 w-full object-cover"
                />
              )}

              <div className="space-y-2.5 p-4">
                {title.trim() && (
                  <h3 className="font-display text-base font-semibold text-interlink-ink">
                    {title.trim()}
                  </h3>
                )}

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-interlink-ink/90">
                  {combinedBody}
                </p>

                {media && media.category === "document" && (
                  <div className="flex items-center justify-between rounded-xl border border-interlink-border bg-interlink-surface px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-semibold text-interlink-ink">
                      <FileText className="h-4 w-4 shrink-0 text-interlink-forest" aria-hidden="true" />
                      <span className="truncate">{media.fileName}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-interlink-muted">
                      {formatFileSize(media.size)}
                    </span>
                  </div>
                )}

                {externalLink.trim() && (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-interlink-forest">
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{externalLink.trim()}</span>
                  </div>
                )}
              </div>
            </article>

            <div className="flex items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep(2)}
                disabled={submitting}
              >
                Edit Details
              </Button>
              <Button
                type="button"
                loading={submitting}
                onClick={() => void handlePublish()}
                className="px-6"
              >
                Publish Post
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
