"use client";

import React from "react";
import { formatDateTime } from "@interlink/utils";
import { ExternalLink, FileText, Film, Heart, MessageCircle, Trash2, User, X } from "lucide-react";
import type { AdminModerationContentItem } from "@/lib/admin-data";
import { isContentVideo, resolveAdminMediaUrl } from "./moderationHelpers";

export function ContentReviewModal({
  item,
  webAppUrl,
  onClose,
  onRequestRemove,
  onInspectAuthor,
}: {
  item: AdminModerationContentItem | null;
  webAppUrl: string;
  onClose: () => void;
  onRequestRemove: (item: AdminModerationContentItem) => void;
  onInspectAuthor?: (authorId: string) => void;
}) {
  if (!item) return null;

  const mediaSrc = resolveAdminMediaUrl(item.mediaUrl, webAppUrl);
  const externalSrc = resolveAdminMediaUrl(item.externalLink, webAppUrl);
  const videoItem = isContentVideo(item) && Boolean(mediaSrc);
  const isPdf = Boolean(mediaSrc && /\.pdf(\?|$)/i.test(mediaSrc));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Review published content"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-interlink-border bg-interlink-surface shadow-modal">
        <div className="flex items-center justify-between gap-3 border-b border-interlink-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-interlink-forest/15 px-2.5 py-0.5 text-[11px] font-semibold text-interlink-forest">
                {item.kindLabel}
              </span>
              <span className="rounded-full border border-interlink-border px-2.5 py-0.5 text-[11px] text-interlink-muted">
                {item.topic}
              </span>
            </div>
            <h3 className="mt-1 truncate font-display text-base font-semibold text-interlink-ink">
              {item.title || "Untitled Publication"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close content review"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-interlink-border text-interlink-muted hover:text-interlink-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75dvh] space-y-4 overflow-y-auto p-5">
          {/* Author Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-interlink-border bg-interlink-app-bg px-3.5 py-2.5 text-xs">
            <div>
              <p className="font-semibold text-interlink-ink">
                {item.authorName}{" "}
                <span className="font-normal text-interlink-muted">({item.authorEmail || "author"})</span>
              </p>
              <p className="text-[11px] text-interlink-muted">
                Published {formatDateTime(item.createdAt)} · Account: {item.authorStatus}
              </p>
            </div>
            {onInspectAuthor && item.authorId && (
              <button
                type="button"
                onClick={() => onInspectAuthor(item.authorId)}
                className="inline-flex items-center gap-1 rounded-full border border-interlink-border bg-interlink-surface px-3 py-1 text-[11px] font-semibold text-interlink-ink hover:border-interlink-forest"
              >
                <User className="h-3 w-3" aria-hidden="true" /> Open Author Profile
              </button>
            )}
          </div>

          {/* Media Player / Preview */}
          {videoItem && mediaSrc && (
            <div className="overflow-hidden rounded-2xl border border-interlink-border bg-black">
              <video
                src={mediaSrc}
                controls
                playsInline
                preload="metadata"
                className="max-h-80 w-full object-contain"
              />
            </div>
          )}

          {!videoItem && item.mediaType === "image" && mediaSrc && (
            <div className="overflow-hidden rounded-2xl border border-interlink-border bg-black/10">
              <img
                src={mediaSrc}
                alt={item.title || "Post media"}
                className="mx-auto max-h-80 w-auto object-contain"
              />
            </div>
          )}

          {!videoItem && item.mediaType === "document" && mediaSrc && (
            <div className="space-y-2 rounded-2xl border border-interlink-border bg-interlink-app-bg p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-semibold text-interlink-ink">
                  <FileText className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
                  Attached Document / Resource File
                </span>
                <a
                  href={mediaSrc}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-interlink-forest hover:underline"
                >
                  Open File <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
              {isPdf && (
                <iframe
                  src={mediaSrc}
                  title={item.title || "Document preview"}
                  className="h-64 w-full rounded-xl border border-interlink-border bg-white"
                />
              )}
            </div>
          )}

          {/* Written Caption & Body */}
          <div className="rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-4">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
              {videoItem ? <Film className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
              Caption &amp; Content
            </p>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-interlink-ink">
              {item.body}
            </p>
            {externalSrc && (
              <a
                href={externalSrc}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-interlink-forest hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" /> {item.externalLink}
              </a>
            )}
          </div>

          {item.contentType === "post" && (
            <div className="flex items-center gap-4 text-xs text-interlink-muted">
              <span className="inline-flex items-center gap-1">
                <Heart className="h-3.5 w-3.5" /> {item.likesCount} likes
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="h-3.5 w-3.5" /> {item.commentsCount} comments
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-interlink-border px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-interlink-border px-4 py-2 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
          >
            Close Review
          </button>
          <button
            type="button"
            onClick={() => onRequestRemove(item)}
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove Inappropriate {item.contentType === "reel" ? "Video" : item.contentType}
          </button>
        </div>
      </div>
    </div>
  );
}
