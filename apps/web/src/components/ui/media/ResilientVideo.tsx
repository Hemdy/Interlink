"use client";

import React, { forwardRef, useEffect, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface ResilientVideoProps
  extends React.VideoHTMLAttributes<HTMLVideoElement> {
  src: string;
  errorTitle?: string;
}

export const ResilientVideo = forwardRef<HTMLVideoElement, ResilientVideoProps>(
  function ResilientVideo(
    { src, errorTitle = "Video unavailable", onError, className = "", ...props },
    ref,
  ) {
    const [activeSrc, setActiveSrc] = useState(src);
    const [retriedDirect, setRetriedDirect] = useState(false);
    const [errorDetail, setErrorDetail] = useState<string | null>(null);

    useEffect(() => {
      setActiveSrc(src);
      setRetriedDirect(false);
      setErrorDetail(null);
    }, [src]);

    async function handleVideoError(e: React.SyntheticEvent<HTMLVideoElement, Event>) {
      onError?.(e);

      if (!retriedDirect && activeSrc.startsWith("/api/v1/storage/file")) {
        setRetriedDirect(true);
        try {
          const separator = activeSrc.includes("?") ? "&" : "?";
          const res = await fetch(`${activeSrc}${separator}mode=json`, {
            credentials: "same-origin",
            cache: "no-store",
          });
          const json = (await res.json().catch(() => ({}))) as {
            data?: { url?: string };
            error?: { message?: string };
          };
          if (res.ok && json.data?.url) {
            setActiveSrc(json.data.url);
            setErrorDetail(null);
            return;
          }
          setErrorDetail(
            json.error?.message || `Unable to load video (HTTP ${res.status}).`,
          );
          return;
        } catch {
          setErrorDetail("Network error while loading video stream.");
          return;
        }
      }

      setErrorDetail((prev) => prev ?? "Unable to play this video format in the browser.");
    }

    function handleRetry() {
      setErrorDetail(null);
      setRetriedDirect(false);
      if (src.startsWith("/api/v1/storage/file")) {
        const separator = src.includes("?") ? "&" : "?";
        setActiveSrc(`${src}${separator}_r=${Date.now()}`);
      } else {
        setActiveSrc(src);
      }
    }

    if (errorDetail) {
      return (
        <div
          className={`flex flex-col items-center justify-center gap-2 bg-[#07130d] p-5 text-center text-white ${className}`}
        >
          <AlertCircle className="h-6 w-6 text-amber-300" aria-hidden="true" />
          <p className="text-xs font-semibold">{errorTitle}</p>
          <p className="max-w-xs text-[11px] leading-relaxed text-white/75">
            {errorDetail}
          </p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/25"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
        </div>
      );
    }

    return (
      <video
        ref={ref}
        src={activeSrc}
        onError={(e) => {
          void handleVideoError(e);
        }}
        className={className}
        {...props}
      />
    );
  },
);
