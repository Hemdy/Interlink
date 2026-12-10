"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, Trash2, X } from "lucide-react";
import { MODERATION_REASON_PRESETS } from "./moderationHelpers";

export type PendingModerationAction =
  | {
      kind: "suspend_user";
      userId: string;
      userName: string;
      userEmail: string;
    }
  | {
      kind: "reactivate_user";
      userId: string;
      userName: string;
      userEmail: string;
    }
  | {
      kind: "remove_content";
      contentId: string;
      contentType: "post" | "reel" | "resource";
      title: string;
      authorName: string;
    };

export function ModerationActionModal({
  pending,
  submitting,
  onClose,
  onConfirm,
}: {
  pending: PendingModerationAction | null;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!pending) return;
    setValidationError(null);
    setReason(
      pending.kind === "reactivate_user"
        ? "Account reviewed and cleared for reactivation."
        : "",
    );
  }, [pending]);

  if (!pending) return null;

  const isDestructive = pending.kind === "suspend_user" || pending.kind === "remove_content";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = reason.trim();
    if (cleaned.length < 3) {
      setValidationError("Please enter a clear moderation reason (at least 3 characters).");
      return;
    }
    setValidationError(null);
    await onConfirm(cleaned);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm moderation action"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-interlink-border bg-interlink-surface shadow-modal">
        <div className="flex items-center justify-between border-b border-interlink-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-full ${
                pending.kind === "reactivate_user"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                  : "bg-rose-500/15 text-rose-500"
              }`}
            >
              {pending.kind === "remove_content" ? (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              ) : pending.kind === "reactivate_user" ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div>
              <h3 className="font-display text-sm font-semibold text-interlink-ink">
                {pending.kind === "suspend_user"
                  ? "Suspend Member Account"
                  : pending.kind === "reactivate_user"
                    ? "Reactivate Member Account"
                    : "Remove Inappropriate Content"}
              </h3>
              <p className="text-[11px] text-interlink-muted">
                This action is recorded in the moderation audit trail.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close confirmation modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-interlink-border text-interlink-muted hover:text-interlink-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div
            className={`rounded-2xl border px-3.5 py-3 text-xs ${
              isDestructive
                ? "border-rose-500/30 bg-rose-500/10 text-interlink-ink"
                : "border-emerald-500/30 bg-emerald-500/10 text-interlink-ink"
            }`}
          >
            {pending.kind === "suspend_user" && (
              <>
                <p className="font-semibold">
                  Suspend {pending.userName} ({pending.userEmail})?
                </p>
                <p className="mt-1 text-interlink-muted">
                  Their active sessions will be revoked immediately and they cannot log in until reactivated.
                </p>
              </>
            )}
            {pending.kind === "reactivate_user" && (
              <>
                <p className="font-semibold">
                  Reactivate {pending.userName} ({pending.userEmail})?
                </p>
                <p className="mt-1 text-interlink-muted">
                  Restores full access to their account, mentorships, and posting privileges.
                </p>
              </>
            )}
            {pending.kind === "remove_content" && (
              <>
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  <span>
                    Permanently remove &ldquo;{pending.title}&rdquo;?
                  </span>
                </p>
                <p className="mt-1 text-interlink-muted">
                  Author ({pending.authorName}) will receive an in-app notification with the reason below.
                </p>
              </>
            )}
          </div>

          {isDestructive && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
                Quick Reason Presets
              </p>
              <div className="flex flex-wrap gap-1.5">
                {MODERATION_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      reason === preset
                        ? "bg-interlink-forest text-white"
                        : "border border-interlink-border bg-interlink-app-bg text-interlink-muted hover:text-interlink-ink"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="moderation-reason-input"
              className="mb-1.5 block text-xs font-semibold text-interlink-ink"
            >
              Moderation Reason *
            </label>
            <textarea
              id="moderation-reason-input"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document why this moderation action is being taken..."
              className="w-full rounded-2xl border border-interlink-border bg-interlink-app-bg px-3.5 py-2.5 text-xs text-interlink-ink placeholder:text-interlink-muted focus:border-interlink-forest focus:outline-none"
            />
            {validationError && (
              <p className="mt-1 text-[11px] font-medium text-rose-500">{validationError}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-full border border-interlink-border px-4 py-2 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`rounded-full px-5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
                isDestructive
                  ? "bg-rose-600 hover:bg-rose-500"
                  : "bg-interlink-forest hover:bg-interlink-forest-hover"
              }`}
            >
              {submitting
                ? "Applying..."
                : pending.kind === "suspend_user"
                  ? "Confirm Suspension"
                  : pending.kind === "reactivate_user"
                    ? "Confirm Reactivation"
                    : "Remove Content"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
