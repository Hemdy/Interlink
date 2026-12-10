"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useToast } from "@/components/ui/ToastProvider";
import { useRealtimeSubscription } from "@/features/realtime/RealtimeProvider";
import type { DirectCallRecord } from "@/features/messaging/infrastructure/conversationQueries";

export interface CallParticipantSummary {
  id: string;
  firstName: string;
  lastName: string;
  profileImage?: string | null;
}

export type { DirectCallRecord };

type CallPhase = "outgoing" | "incoming" | "active" | "ended";

export interface CallSessionViewState {
  call: DirectCallRecord;
  partner: CallParticipantSummary | null;
  direction: "outgoing" | "incoming";
  phase: CallPhase;
  endedReason: string | null;
  minimized: boolean;
  elapsedSeconds: number;
  micMuted: boolean;
  cameraEnabled: boolean;
  mediaWarning: string | null;
  connectionState: string;
}

interface DirectCallContextValue {
  callSession: CallSessionViewState | null;
  startCall: (params: {
    conversationId: string;
    partner: CallParticipantSummary | null;
    callType: "audio" | "video";
  }) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMicMute: () => void;
  toggleCamera: () => void;
  setMinimized: (minimized: boolean) => void;
  dismissEndedCall: () => void;
  onCallEndedEventVersion: number;
}

const DirectCallContext = createContext<DirectCallContextValue | null>(null);

export function useDirectCall() {
  return useContext(DirectCallContext);
}

const DEFAULT_RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun.cloudflare.com:3478",
      ],
    },
  ],
  iceCandidatePoolSize: 4,
};

const SILENT_AUDIO_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function describeMediaError(err: unknown, context: "audio" | "video"): string {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return context === "video"
      ? "Camera permission denied — connected with microphone audio."
      : "Microphone permission denied. Allow mic access in browser settings to speak.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return context === "video"
      ? "Camera is busy in another app/tab — connected with microphone audio."
      : "Audio device is busy in another app/tab. Signaling remains connected.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return context === "video"
      ? "No camera detected — connected with microphone audio."
      : "No microphone detected on this device. You can still listen to the call.";
  }
  return context === "video"
    ? "Camera unavailable — connected with microphone audio."
    : "Microphone unavailable. Call signaling remains connected.";
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function DirectCallProvider({
  currentUser,
  children,
}: {
  currentUser: CallParticipantSummary | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { pushToast } = useToast();

  const [session, setSession] = useState<CallSessionViewState | null>(null);
  const [onCallEndedEventVersion, setOnCallEndedEventVersion] = useState(0);

  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [remoteMicMuted, setRemoteMicMuted] = useState(false);
  const [remoteCameraEnabled, setRemoteCameraEnabled] = useState<boolean | null>(null);

  const sessionRef = useRef<CallSessionViewState | null>(null);
  sessionRef.current = session;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_RTC_CONFIGURATION);
  const rtcConfigFetchedRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoTransceiverRef = useRef<RTCRtpTransceiver | null>(null);

  const appliedOfferRef = useRef(false);
  const appliedAnswerRef = useRef(false);
  const appliedCandidateCountRef = useRef(0);
  const acceptingCallIdRef = useRef<string | null>(null);
  const ignoredCallIdsRef = useRef<Set<string>>(new Set());
  const toneIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelledPendingRef = useRef(false);
  const iceCallIdRef = useRef<string | null>(null);
  const pendingIceBatchRef = useRef<Array<Record<string, unknown>>>([]);
  const iceFlushTimerRef = useRef<number | null>(null);
  const snapshotChainRef = useRef<Promise<void>>(Promise.resolve());
  const currentUserId = currentUser?.id ?? null;

  const sendControlMediaState = useCallback((micMuted: boolean, cameraEnabled: boolean) => {
    const dc = dataChannelRef.current;
    if (dc && dc.readyState === "open") {
      try {
        dc.send(JSON.stringify({ type: "media-state", micMuted, cameraEnabled }));
      } catch {
        // ignore transient data channel send error
      }
    }
  }, []);

  const syncRemoteVideoState = useCallback(
    (overrideCameraFlag?: boolean | null) => {
      const cameraFlag =
        overrideCameraFlag !== undefined ? overrideCameraFlag : remoteCameraEnabled;
      if (cameraFlag === false) {
        setHasRemoteVideo(false);
        return;
      }
      const stream = remoteStreamRef.current;
      const videoEl = remoteVideoRef.current;
      if (!stream) {
        setHasRemoteVideo(false);
        return;
      }
      const activeVideo = stream
        .getVideoTracks()
        .some((t) => t.readyState === "live" && t.enabled && !t.muted);
      const hasRenderedFrames = Boolean(
        videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0,
      );
      setHasRemoteVideo(
        activeVideo ||
          (hasRenderedFrames &&
            stream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled)),
      );
    },
    [remoteCameraEnabled],
  );

  const primeAudioPlayback = useCallback(() => {
    const el = remoteAudioRef.current;
    if (!el || remoteAudioStreamRef.current) return;
    try {
      el.muted = false;
      el.volume = 1;
      el.src = SILENT_AUDIO_WAV_DATA_URI;
      void el.play().catch(() => undefined);
    } catch {
      // ignore pre-unlock error
    }
  }, []);

  const playRemoteAudioNow = useCallback(() => {
    const el = remoteAudioRef.current;
    const audioStream = remoteAudioStreamRef.current;
    if (!el || !audioStream || audioStream.getAudioTracks().length === 0) return;

    if (el.hasAttribute("src")) {
      el.removeAttribute("src");
    }
    if (el.srcObject !== audioStream) {
      el.srcObject = audioStream;
    }
    el.muted = false;
    el.volume = 1;
    void el
      .play()
      .then(() => setAudioPlaybackBlocked(false))
      .catch(() => setAudioPlaybackBlocked(true));
  }, []);

  const attachMediaElements = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      void localVideoRef.current.play().catch(() => undefined);
    }
    if (
      remoteVideoRef.current &&
      remoteVideoStreamRef.current &&
      remoteVideoStreamRef.current.getVideoTracks().length > 0
    ) {
      if (remoteVideoRef.current.srcObject !== remoteVideoStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteVideoStreamRef.current;
      }
      void remoteVideoRef.current.play().catch(() => undefined);
    }
    playRemoteAudioNow();
  }, [playRemoteAudioNow]);

  const setLocalVideoEl = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el && localStreamRef.current) {
      if (el.srcObject !== localStreamRef.current) {
        el.srcObject = localStreamRef.current;
      }
      void el.play().catch(() => undefined);
    }
  }, []);

  const setRemoteVideoEl = useCallback((el: HTMLVideoElement | null) => {
    remoteVideoRef.current = el;
    if (
      el &&
      remoteVideoStreamRef.current &&
      remoteVideoStreamRef.current.getVideoTracks().length > 0
    ) {
      if (el.srcObject !== remoteVideoStreamRef.current) {
        el.srcObject = remoteVideoStreamRef.current;
      }
      void el.play().catch(() => undefined);
    }
  }, []);

  const setRemoteAudioEl = useCallback(
    (el: HTMLAudioElement | null) => {
      remoteAudioRef.current = el;
      if (el) {
        playRemoteAudioNow();
      }
    },
    [playRemoteAudioNow],
  );

  const stopRingTone = useCallback(() => {
    if (toneIntervalRef.current !== null) {
      window.clearInterval(toneIntervalRef.current);
      toneIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }, []);

  const startRingTone = useCallback(
    (mode: "incoming" | "outgoing") => {
      stopRingTone();
      const playPulse = () => {
        try {
          const AudioContextCtor =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioContextCtor) return;
          const ctx = audioCtxRef.current ?? new AudioContextCtor();
          audioCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            void ctx.resume().catch(() => undefined);
          }

          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(mode === "incoming" ? 587.33 : 440, now);
          if (mode === "incoming") {
            osc.frequency.setValueAtTime(783.99, now + 0.18);
          }
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(0.035, now + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.48);
        } catch {
          // Audio playback may be blocked prior to gesture
        }
      };

      playPulse();
      toneIntervalRef.current = window.setInterval(playPulse, mode === "incoming" ? 2100 : 2800);
    },
    [stopRingTone],
  );

  const cleanupPeerAndStreams = useCallback(() => {
    stopRingTone();
    if (iceFlushTimerRef.current !== null) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    iceCallIdRef.current = null;
    pendingIceBatchRef.current = [];
    videoTransceiverRef.current = null;
    if (dataChannelRef.current) {
      dataChannelRef.current.onopen = null;
      dataChannelRef.current.onmessage = null;
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.ondatachannel = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    remoteAudioStreamRef.current = null;
    remoteVideoStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
      if (remoteAudioRef.current.hasAttribute("src")) {
        remoteAudioRef.current.removeAttribute("src");
      }
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    acceptingCallIdRef.current = null;
    setAudioPlaybackBlocked(false);
    setHasRemoteVideo(false);
    setRemoteMicMuted(false);
    setRemoteCameraEnabled(null);
    appliedOfferRef.current = false;
    appliedAnswerRef.current = false;
    appliedCandidateCountRef.current = 0;
  }, [stopRingTone]);

  useEffect(() => {
    return () => {
      cleanupPeerAndStreams();
    };
  }, [cleanupPeerAndStreams]);

  useEffect(() => {
    attachMediaElements();
  }, [session?.phase, session?.minimized, session?.cameraEnabled, hasRemoteVideo, attachMediaElements]);

  const flushQueuedIceCandidates = useCallback(async () => {
    if (iceFlushTimerRef.current !== null) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    const callId = iceCallIdRef.current;
    if (!callId || pendingIceBatchRef.current.length === 0) return;

    const batch = pendingIceBatchRef.current.splice(0, 60);
    try {
      await fetch(`/api/v1/calls/${callId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "candidate",
          candidates: batch,
        }),
      });
    } catch {
      // ignore transient ICE upload error
    }
    if (pendingIceBatchRef.current.length > 0 && iceCallIdRef.current) {
      iceFlushTimerRef.current = window.setTimeout(() => {
        void flushQueuedIceCandidates();
      }, 100);
    }
  }, []);

  const queueIceCandidate = useCallback(
    (candidate: RTCIceCandidate) => {
      const payload = candidate.toJSON();
      pendingIceBatchRef.current.push({
        candidate: payload.candidate ?? "",
        sdpMid: payload.sdpMid ?? null,
        sdpMLineIndex: payload.sdpMLineIndex ?? null,
        usernameFragment: payload.usernameFragment ?? null,
      });
      if (iceCallIdRef.current && iceFlushTimerRef.current === null) {
        iceFlushTimerRef.current = window.setTimeout(() => {
          void flushQueuedIceCandidates();
        }, 100);
      }
    },
    [flushQueuedIceCandidates],
  );

  const getRtcConfiguration = useCallback(async (): Promise<RTCConfiguration> => {
    if (rtcConfigFetchedRef.current) {
      return rtcConfigRef.current;
    }
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1500);
      const res = await fetch("/api/v1/calls/ice-servers", {
        cache: "no-store",
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json()) as { data?: { iceServers?: RTCIceServer[] } };
        if (Array.isArray(json.data?.iceServers) && json.data.iceServers.length > 0) {
          rtcConfigRef.current = {
            iceServers: json.data.iceServers,
            iceCandidatePoolSize: 4,
          };
          rtcConfigFetchedRef.current = true;
        }
      }
    } catch {
      // Fall back to default public STUN configuration immediately
    }
    return rtcConfigRef.current;
  }, []);

  useEffect(() => {
    if (!currentUserId) {
      rtcConfigFetchedRef.current = false;
      rtcConfigRef.current = DEFAULT_RTC_CONFIGURATION;
      return;
    }
    void getRtcConfiguration();
  }, [currentUserId, getRtcConfiguration]);

  const acquireLocalMedia = useCallback(async (callType: "audio" | "video") => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return { stream: null, warning: "Media devices unavailable in this browser." };
    }
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video:
          callType === "video"
            ? { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
      });
      return { stream, warning: null };
    } catch (firstErr) {
      if (callType === "video") {
        try {
          const fallbackVideo = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: true,
          });
          return { stream: fallbackVideo, warning: null };
        } catch (videoErr) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            return {
              stream: audioOnly,
              warning: describeMediaError(videoErr, "video"),
            };
          } catch (audioErr) {
            return {
              stream: null,
              warning: describeMediaError(audioErr, "audio"),
            };
          }
        }
      }
      try {
        const plainAudio = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        return { stream: plainAudio, warning: null };
      } catch (audioErr) {
        return {
          stream: null,
          warning: describeMediaError(audioErr ?? firstErr, "audio"),
        };
      }
    }
  }, []);

  const bindLocalTracksToPeer = useCallback(
    async (
      pc: RTCPeerConnection,
      localStream: MediaStream | null,
      callType: "audio" | "video",
      mode: "offer" | "answer",
    ) => {
      const audioTracks = localStream?.getAudioTracks() ?? [];
      const videoTracks = localStream?.getVideoTracks() ?? [];

      if (mode === "offer") {
        if (audioTracks.length > 0 && localStream) {
          for (const track of audioTracks) {
            pc.addTrack(track, localStream);
          }
        } else {
          pc.addTransceiver("audio", { direction: "sendrecv" });
        }

        if (callType === "video") {
          if (videoTracks.length > 0 && localStream) {
            for (const track of videoTracks) {
              const sender = pc.addTrack(track, localStream);
              const matching = pc.getTransceivers().find((tr) => tr.sender === sender);
              if (matching) videoTransceiverRef.current = matching;
            }
          } else {
            // Keep sendrecv transceiver ready so remote video negotiates cleanly
            // and a camera track can be attached later via replaceTrack without renegotiation.
            videoTransceiverRef.current = pc.addTransceiver("video", {
              direction: "sendrecv",
            });
          }
        }
        return;
      }

      // Answer mode: setRemoteDescription(offer) has already populated remote transceivers.
      // Binding tracks directly onto those offered transceivers guarantees cross-browser media flow
      // without creating mismatched extra m-lines.
      const transceivers = pc.getTransceivers();

      const audioTr = transceivers.find(
        (tr) => tr.receiver.track?.kind === "audio" || tr.sender.track?.kind === "audio",
      );
      if (audioTracks.length > 0 && localStream) {
        const primaryAudio = audioTracks[0]!;
        if (audioTr) {
          audioTr.sender.setStreams?.(localStream);
          await audioTr.sender.replaceTrack(primaryAudio);
          audioTr.direction = "sendrecv";
        } else {
          pc.addTrack(primaryAudio, localStream);
        }
      } else if (audioTr) {
        audioTr.direction = "recvonly";
      }

      if (callType === "video") {
        const videoTr = transceivers.find(
          (tr) => tr.receiver.track?.kind === "video" || tr.sender.track?.kind === "video",
        );
        if (videoTr) {
          videoTransceiverRef.current = videoTr;
        }
        if (videoTracks.length > 0 && localStream) {
          const primaryVideo = videoTracks[0]!;
          if (videoTr) {
            videoTr.sender.setStreams?.(localStream);
            await videoTr.sender.replaceTrack(primaryVideo);
            videoTr.direction = "sendrecv";
          } else {
            const sender = pc.addTrack(primaryVideo, localStream);
            const matching = pc.getTransceivers().find((tr) => tr.sender === sender);
            if (matching) videoTransceiverRef.current = matching;
          }
        } else if (videoTr) {
          videoTr.direction = "sendrecv";
        }
      }
    },
    [],
  );

  const setupPeerConnection = useCallback(
    async (
      callId: string | null,
      localStream: MediaStream | null,
      callType: "audio" | "video",
      attachOfferTracks: boolean,
    ) => {
      if (typeof RTCPeerConnection === "undefined") return null;

      const rtcConfig = await getRtcConfiguration();
      const pc = new RTCPeerConnection(rtcConfig);
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;
      iceCallIdRef.current = callId;

      const wireDataChannel = (dc: RTCDataChannel) => {
        dataChannelRef.current = dc;
        dc.onopen = () => {
          const s = sessionRef.current;
          if (s) {
            sendControlMediaState(s.micMuted, s.cameraEnabled);
          }
        };
        dc.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(String(evt.data)) as {
              type?: string;
              micMuted?: boolean;
              cameraEnabled?: boolean;
            };
            if (parsed.type === "media-state") {
              if (typeof parsed.micMuted === "boolean") {
                setRemoteMicMuted(parsed.micMuted);
              }
              if (typeof parsed.cameraEnabled === "boolean") {
                setRemoteCameraEnabled(parsed.cameraEnabled);
                syncRemoteVideoState(parsed.cameraEnabled);
              }
            }
          } catch {
            // ignore malformed data channel payload
          }
        };
      };

      if (attachOfferTracks) {
        wireDataChannel(pc.createDataChannel("controls", { ordered: true }));
        await bindLocalTracksToPeer(pc, localStream, callType, "offer");
      } else {
        pc.ondatachannel = (evt) => {
          if (evt.channel.label === "controls") {
            wireDataChannel(evt.channel);
          }
        };
      }

      pc.ontrack = (event) => {
        const tracks =
          event.streams.length > 0
            ? event.streams.flatMap((s) => s.getTracks())
            : event.track
              ? [event.track]
              : [];
        let addedAudio = false;
        let addedVideo = false;
        for (const track of tracks) {
          if (!remoteStream.getTracks().some((existing) => existing.id === track.id)) {
            remoteStream.addTrack(track);
            if (track.kind === "audio") addedAudio = true;
            if (track.kind === "video") addedVideo = true;
          }
          if (track.kind === "audio") {
            track.enabled = true;
            track.onunmute = () => {
              remoteAudioStreamRef.current = new MediaStream(remoteStream.getAudioTracks());
              playRemoteAudioNow();
            };
            track.onended = () => {
              const remaining = remoteStream.getAudioTracks();
              remoteAudioStreamRef.current =
                remaining.length > 0 ? new MediaStream(remaining) : null;
            };
          }
          if (track.kind === "video") {
            track.onunmute = () => {
              remoteVideoStreamRef.current = new MediaStream(remoteStream.getVideoTracks());
              syncRemoteVideoState();
              attachMediaElements();
            };
            track.onmute = () => {
              syncRemoteVideoState();
            };
            track.onended = () => {
              syncRemoteVideoState();
            };
          }
        }
        if (addedAudio || (!remoteAudioStreamRef.current && remoteStream.getAudioTracks().length > 0)) {
          remoteAudioStreamRef.current = new MediaStream(remoteStream.getAudioTracks());
        }
        if (addedVideo || (!remoteVideoStreamRef.current && remoteStream.getVideoTracks().length > 0)) {
          remoteVideoStreamRef.current = new MediaStream(remoteStream.getVideoTracks());
        }
        syncRemoteVideoState();
        attachMediaElements();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        queueIceCandidate(event.candidate);
      };

      const syncConnectionState = () => {
        const conn = pc.connectionState;
        const ice = pc.iceConnectionState;
        if (conn === "failed" || ice === "failed") {
          try {
            pc.restartIce?.();
          } catch {
            // ignore unsupported restartIce
          }
        }
        const resolved =
          conn === "connected" || ice === "connected" || ice === "completed"
            ? "connected"
            : conn || ice || "connecting";
        setSession((prev) => (prev ? { ...prev, connectionState: resolved } : prev));
      };

      pc.onconnectionstatechange = syncConnectionState;
      pc.oniceconnectionstatechange = syncConnectionState;

      pcRef.current = pc;
      attachMediaElements();
      return pc;
    },
    [
      attachMediaElements,
      bindLocalTracksToPeer,
      getRtcConfiguration,
      playRemoteAudioNow,
      queueIceCandidate,
      sendControlMediaState,
      syncRemoteVideoState,
    ],
  );

  const transitionToEnded = useCallback(
    (call: DirectCallRecord, reason: string) => {
      ignoredCallIdsRef.current.add(call.id);
      cleanupPeerAndStreams();
      setOnCallEndedEventVersion((v) => v + 1);
      setSession((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          call,
          phase: "ended",
          endedReason: reason,
          minimized: false,
          connectionState: "closed",
        };
      });
    },
    [cleanupPeerAndStreams],
  );

  // Elapsed duration ticker during active call
  useEffect(() => {
    if (!session || session.phase !== "active") return;
    const timer = window.setInterval(() => {
      setSession((prev) => {
        if (!prev || prev.phase !== "active") return prev;
        const baseTs = prev.call.answeredAt
          ? new Date(prev.call.answeredAt).getTime()
          : Date.now();
        const elapsed = Math.max(0, Math.floor((Date.now() - baseTs) / 1000));
        return { ...prev, elapsedSeconds: elapsed };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  const syncIncomingCallsOnce = useCallback(async () => {
    if (!currentUserId) return;
    if (sessionRef.current && sessionRef.current.phase !== "ended") return;
    try {
      const res = await fetch("/api/v1/calls/incoming", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        data?: {
          incomingCall: (DirectCallRecord & { caller: CallParticipantSummary }) | null;
        };
      };
      const incoming = json.data?.incomingCall;
      if (!incoming) return;
      if (ignoredCallIdsRef.current.has(incoming.id)) return;
      if (sessionRef.current?.call.id === incoming.id) return;

      startRingTone("incoming");
      setSession({
        call: incoming,
        partner: incoming.caller,
        direction: "incoming",
        phase: "incoming",
        endedReason: null,
        minimized: false,
        elapsedSeconds: 0,
        micMuted: false,
        cameraEnabled: incoming.callType === "video",
        mediaWarning: null,
        connectionState: "ringing",
      });

      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted" &&
        document.hidden
      ) {
        const callerName =
          `${incoming.caller.firstName} ${incoming.caller.lastName}`.trim();
        new window.Notification(
          `Incoming ${incoming.callType === "video" ? "Video" : "Voice"} Call`,
          {
            body: `${callerName} is calling you on Interlink`,
          },
        );
      }
    } catch {
      // ignore transient check failure
    }
  }, [startRingTone]);

  useEffect(() => {
    if (!currentUserId) {
      cleanupPeerAndStreams();
      setSession(null);
      return;
    }
    void syncIncomingCallsOnce();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncIncomingCallsOnce();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [cleanupPeerAndStreams, currentUserId, syncIncomingCallsOnce]);

  const applyRemoteCallSnapshot = useCallback(
    (updated: DirectCallRecord) => {
      snapshotChainRef.current = snapshotChainRef.current
        .catch(() => undefined)
        .then(async () => {
          const latest = sessionRef.current;
          if (!latest || latest.call.id !== updated.id) return;

          if (updated.status === "ended") {
            const secs = updated.durationSeconds ?? latest.elapsedSeconds;
            transitionToEnded(
              updated,
              secs > 0 ? `Call ended · ${formatClock(secs)}` : "Call ended",
            );
            return;
          }
          if (updated.status === "declined") {
            transitionToEnded(updated, "Call declined");
            return;
          }
          if (updated.status === "missed") {
            transitionToEnded(updated, "No answer");
            return;
          }
          if (updated.status === "cancelled") {
            transitionToEnded(updated, "Call cancelled");
            return;
          }

          const pc = pcRef.current;

          if (updated.status === "active" && latest.phase !== "active") {
            stopRingTone();
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    call: updated,
                    phase: "active",
                    connectionState: pc?.connectionState ?? "connecting",
                  }
                : prev,
            );
          } else {
            setSession((prev) => (prev ? { ...prev, call: updated } : prev));
          }

          if (
            pc &&
            latest.direction === "outgoing" &&
            updated.answerSdp &&
            !appliedAnswerRef.current
          ) {
            appliedAnswerRef.current = true;
            try {
              await pc.setRemoteDescription(
                new RTCSessionDescription({
                  type: updated.answerSdp.type as RTCSdpType,
                  sdp: updated.answerSdp.sdp,
                }),
              );
            } catch {
              appliedAnswerRef.current = false;
            }
          }

          const effectiveCall = sessionRef.current?.call ?? updated;
          if (pc && pc.remoteDescription) {
            const peerCandidates =
              latest.direction === "outgoing"
                ? effectiveCall.calleeCandidates
                : effectiveCall.callerCandidates;
            if (peerCandidates.length > appliedCandidateCountRef.current) {
              const fresh = peerCandidates.slice(appliedCandidateCountRef.current);
              appliedCandidateCountRef.current = peerCandidates.length;
              for (const c of fresh) {
                try {
                  await pc.addIceCandidate(
                    new RTCIceCandidate(c as RTCIceCandidateInit),
                  );
                } catch {
                  // ignore invalid ICE candidate
                }
              }
            }
          }
        });
      return snapshotChainRef.current;
    },
    [stopRingTone, transitionToEnded],
  );

  // Instantaneous SSE-driven signaling & incoming call notifications
  useRealtimeSubscription((event) => {
    if (event.type === "realtime:ready") {
      void syncIncomingCallsOnce();
      const active = sessionRef.current;
      if (
        active &&
        active.phase !== "ended" &&
        !active.call.id.startsWith("pending-call-")
      ) {
        void fetch(`/api/v1/calls/${active.call.id}`, { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json: { data?: { call: DirectCallRecord } } | null) => {
            if (json?.data?.call) {
              void applyRemoteCallSnapshot(json.data.call);
            }
          })
          .catch(() => undefined);
      }
      return;
    }

    if (event.type === "call:incoming") {
      const incoming = event.call;
      if (ignoredCallIdsRef.current.has(incoming.id)) return;
      if (sessionRef.current && sessionRef.current.phase !== "ended") return;

      startRingTone("incoming");
      setSession({
        call: incoming,
        partner: event.caller,
        direction: "incoming",
        phase: "incoming",
        endedReason: null,
        minimized: false,
        elapsedSeconds: 0,
        micMuted: false,
        cameraEnabled: incoming.callType === "video",
        mediaWarning: null,
        connectionState: "ringing",
      });
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted" &&
        document.hidden
      ) {
        const callerName =
          `${event.caller.firstName} ${event.caller.lastName}`.trim();
        new window.Notification(
          `Incoming ${incoming.callType === "video" ? "Video" : "Voice"} Call`,
          {
            body: `${callerName} is calling you on Interlink`,
          },
        );
      }
      return;
    }

    if (event.type === "call:updated") {
      void applyRemoteCallSnapshot(event.call);
    }
  });

  // Cleanly end active/ringing calls on tab close/refresh so conversations don't stay stuck
  useEffect(() => {
    const handlePageHide = () => {
      const current = sessionRef.current;
      if (
        !current ||
        current.phase === "ended" ||
        current.call.id.startsWith("pending-call-")
      ) {
        return;
      }
      const action =
        current.call.status === "ringing" && current.direction === "outgoing"
          ? "cancel"
          : "end";
      void fetch(`/api/v1/calls/${current.call.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
        keepalive: true,
      }).catch(() => undefined);
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, []);

  // Safety signaling sync during ringing/connecting handshake (stops immediately once active & connected)
  useEffect(() => {
    const current = session;
    if (
      !current ||
      current.phase === "ended" ||
      current.call.id.startsWith("pending-call-") ||
      (current.phase === "active" && current.connectionState === "connected")
    ) {
      return;
    }

    const callId = current.call.id;
    const interval = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/api/v1/calls/${callId}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as { data?: { call: DirectCallRecord } };
        if (json.data?.call) {
          await applyRemoteCallSnapshot(json.data.call);
        }
      } catch {
        // ignore transient signaling error
      }
    }, 2000);

    return () => window.clearInterval(interval);
  }, [session?.call.id, session?.phase, session?.connectionState, applyRemoteCallSnapshot]);

  // Automatic 46s outgoing ringing timeout so callers do not stay ringing indefinitely
  useEffect(() => {
    if (!session || session.phase !== "outgoing" || session.call.id.startsWith("pending-call-")) {
      return;
    }
    const callId = session.call.id;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/calls/${callId}`, { cache: "no-store" });
        if (res.ok) {
          const json = (await res.json()) as { data?: { call: DirectCallRecord } };
          if (json.data?.call) {
            await applyRemoteCallSnapshot(json.data.call);
          }
        }
      } catch {
        // ignore timeout check failure
      }
    }, 46_000);
    return () => window.clearTimeout(timer);
  }, [session?.call.id, session?.phase, applyRemoteCallSnapshot]);

  const startCall = useCallback(
    async ({
      conversationId,
      partner,
      callType,
    }: {
      conversationId: string;
      partner: CallParticipantSummary | null;
      callType: "audio" | "video";
    }) => {
      if (!currentUserId) {
        pushToast({ kind: "error", title: "Sign in to place calls" });
        return;
      }
      if (sessionRef.current && sessionRef.current.phase !== "ended") {
        setSession((prev) => (prev ? { ...prev, minimized: false } : prev));
        return;
      }

      cleanupPeerAndStreams();
      primeAudioPlayback();
      cancelledPendingRef.current = false;
      const pendingCallId = `pending-call-${Date.now()}`;
      startRingTone("outgoing");
      setSession({
        call: {
          id: pendingCallId,
          conversationId,
          mentorshipId: "",
          callerId: currentUserId,
          calleeId: partner?.id ?? "",
          callType,
          status: "ringing",
          offerSdp: null,
          answerSdp: null,
          callerCandidates: [],
          calleeCandidates: [],
          startedAt: new Date().toISOString(),
          answeredAt: null,
          endedAt: null,
          endedBy: null,
          durationSeconds: null,
        },
        partner,
        direction: "outgoing",
        phase: "outgoing",
        endedReason: null,
        minimized: false,
        elapsedSeconds: 0,
        micMuted: false,
        cameraEnabled: callType === "video",
        mediaWarning: null,
        connectionState: "connecting",
      });

      const { stream, warning } = await acquireLocalMedia(callType);
      if (cancelledPendingRef.current) {
        if (stream) {
          for (const t of stream.getTracks()) t.stop();
        }
        return;
      }
      localStreamRef.current = stream;

      setSession((prev) =>
        prev && prev.call.id === pendingCallId
          ? {
              ...prev,
              cameraEnabled: callType === "video" && Boolean(stream?.getVideoTracks().length),
              mediaWarning: warning,
            }
          : prev,
      );
      attachMediaElements();

      let offerPayload: { type: string; sdp: string } | null = null;
      const peer = await setupPeerConnection(null, stream, callType, true);

      if (peer) {
        try {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          if (offer.sdp) {
            offerPayload = { type: offer.type, sdp: offer.sdp };
          }
        } catch {
          // Proceed cleanly without SDP offer if RTCPeerConnection blocked
        }
      }

      try {
        const res = await fetch(`/api/v1/conversations/${conversationId}/calls`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ callType, offerSdp: offerPayload }),
        });
        const json = (await res.json()) as {
          data?: { call: DirectCallRecord; reused?: boolean };
          error?: { message: string };
        };

        if (!res.ok || !json.data?.call) {
          cleanupPeerAndStreams();
          setSession(null);
          pushToast({
            kind: "error",
            title: json.error?.message ?? "Unable to start call",
          });
          return;
        }

        const createdCall = json.data.call;
        if (cancelledPendingRef.current) {
          cleanupPeerAndStreams();
          void fetch(`/api/v1/calls/${createdCall.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel" }),
          }).catch(() => undefined);
          return;
        }

        // Handle call glare: partner is already ringing us on this conversation
        if (createdCall.callerId !== currentUserId && createdCall.status === "ringing") {
          cleanupPeerAndStreams();
          startRingTone("incoming");
          setSession({
            call: createdCall,
            partner,
            direction: "incoming",
            phase: "incoming",
            endedReason: null,
            minimized: false,
            elapsedSeconds: 0,
            micMuted: false,
            cameraEnabled: createdCall.callType === "video",
            mediaWarning: null,
            connectionState: "ringing",
          });
          return;
        }

        if (peer) {
          iceCallIdRef.current = createdCall.id;
          void flushQueuedIceCandidates();
        }

        setSession((prev) =>
          prev && prev.call.id === pendingCallId
            ? {
                ...prev,
                call: createdCall,
                phase: createdCall.status === "active" ? "active" : "outgoing",
                cameraEnabled: callType === "video" && Boolean(stream?.getVideoTracks().length),
                mediaWarning: warning,
                connectionState: peer?.connectionState ?? "connecting",
              }
            : prev,
        );
        attachMediaElements();
      } catch {
        cleanupPeerAndStreams();
        setSession(null);
        pushToast({ kind: "error", title: "Network error starting call" });
      }
    },
    [
      acquireLocalMedia,
      attachMediaElements,
      cleanupPeerAndStreams,
      currentUserId,
      flushQueuedIceCandidates,
      primeAudioPlayback,
      pushToast,
      setupPeerConnection,
      startRingTone,
    ],
  );

  const acceptIncomingCall = useCallback(async () => {
    const initial = sessionRef.current;
    if (!initial || initial.phase !== "incoming") return;
    if (acceptingCallIdRef.current === initial.call.id) return;
    acceptingCallIdRef.current = initial.call.id;
    stopRingTone();
    primeAudioPlayback();

    const { stream, warning } = await acquireLocalMedia(initial.call.callType);
    const latest = sessionRef.current;
    if (!latest || latest.phase !== "incoming" || latest.call.id !== initial.call.id) {
      if (acceptingCallIdRef.current === initial.call.id) {
        acceptingCallIdRef.current = null;
      }
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      return;
    }

    localStreamRef.current = stream;
    const call = latest.call;
    const pc = await setupPeerConnection(call.id, stream, call.callType, !call.offerSdp);
    let answerPayload: { type: string; sdp: string } | null = null;

    if (pc && call.offerSdp && !appliedOfferRef.current) {
      appliedOfferRef.current = true;
      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription({
            type: call.offerSdp.type as RTCSdpType,
            sdp: call.offerSdp.sdp,
          }),
        );
        await bindLocalTracksToPeer(pc, stream, call.callType, "answer");
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          answerPayload = { type: answer.type, sdp: answer.sdp };
        }
        const upToDateCall = sessionRef.current?.call ?? call;
        if (upToDateCall.callerCandidates.length > 0) {
          appliedCandidateCountRef.current = upToDateCall.callerCandidates.length;
          for (const c of upToDateCall.callerCandidates) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(c as RTCIceCandidateInit));
            } catch {
              // ignore candidate error
            }
          }
        }
      } catch {
        // Proceed with call answer cleanly
      }
    }

    try {
      const res = await fetch(`/api/v1/calls/${call.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "answer", sdp: answerPayload }),
      });
      const json = (await res.json()) as {
        data?: { call: DirectCallRecord };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.call) {
        cleanupPeerAndStreams();
        setSession(null);
        pushToast({
          kind: "info",
          title: json.error?.message ?? "Call already ended",
        });
        return;
      }

      const answeredCall = json.data.call;
      if (
        pc &&
        pc.remoteDescription &&
        answeredCall.callerCandidates.length > appliedCandidateCountRef.current
      ) {
        const extra = answeredCall.callerCandidates.slice(appliedCandidateCountRef.current);
        appliedCandidateCountRef.current = answeredCall.callerCandidates.length;
        for (const c of extra) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(c as RTCIceCandidateInit));
          } catch {
            // ignore candidate error
          }
        }
      }

      setSession((prev) =>
        prev
          ? {
              ...prev,
              call: answeredCall,
              phase: "active",
              minimized: false,
              mediaWarning: warning,
              cameraEnabled:
                answeredCall.callType === "video" && Boolean(stream?.getVideoTracks().length),
              connectionState: pc?.connectionState ?? "connecting",
            }
          : prev,
      );
      void flushQueuedIceCandidates();
      attachMediaElements();
    } catch {
      cleanupPeerAndStreams();
      setSession(null);
      pushToast({ kind: "error", title: "Could not connect call" });
    } finally {
      if (acceptingCallIdRef.current === call.id) {
        acceptingCallIdRef.current = null;
      }
    }
  }, [
    acquireLocalMedia,
    attachMediaElements,
    bindLocalTracksToPeer,
    cleanupPeerAndStreams,
    flushQueuedIceCandidates,
    primeAudioPlayback,
    pushToast,
    setupPeerConnection,
    stopRingTone,
  ]);

  const declineIncomingCall = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    ignoredCallIdsRef.current.add(current.call.id);
    cleanupPeerAndStreams();
    setSession(null);
    setOnCallEndedEventVersion((v) => v + 1);

    try {
      await fetch(`/api/v1/calls/${current.call.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "decline" }),
      });
    } catch {
      // ignore network error on decline
    }
  }, [cleanupPeerAndStreams]);

  const endActiveCall = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    if (current.call.id.startsWith("pending-call-")) {
      cancelledPendingRef.current = true;
      transitionToEnded(current.call, "Call cancelled");
      return;
    }
    const action =
      current.call.status === "ringing" && current.direction === "outgoing"
        ? "cancel"
        : "end";

    try {
      const res = await fetch(`/api/v1/calls/${current.call.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { data?: { call: DirectCallRecord } };
      const finalCall = json.data?.call ?? current.call;
      const secs = finalCall.durationSeconds ?? current.elapsedSeconds;
      const reason =
        action === "cancel"
          ? "Call cancelled"
          : secs > 0
            ? `Call ended · ${formatClock(secs)}`
            : "Call ended";
      transitionToEnded(finalCall, reason);
    } catch {
      transitionToEnded(current.call, "Call ended");
    }
  }, [transitionToEnded]);

  const toggleMicMute = useCallback(() => {
    const current = sessionRef.current;
    if (!current) return;
    const nextMuted = !current.micMuted;
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getAudioTracks()) {
        t.enabled = !nextMuted;
      }
    }
    if (pcRef.current) {
      for (const sender of pcRef.current.getSenders()) {
        if (sender.track && sender.track.kind === "audio") {
          sender.track.enabled = !nextMuted;
        }
      }
    }
    sendControlMediaState(nextMuted, current.cameraEnabled);
    setSession((prev) => (prev ? { ...prev, micMuted: nextMuted } : prev));
  }, [sendControlMediaState]);

  const toggleCamera = useCallback(() => {
    const current = sessionRef.current;
    if (!current) return;
    const nextEnabled = !current.cameraEnabled;
    const existingVideoTracks = localStreamRef.current?.getVideoTracks() ?? [];

    if (existingVideoTracks.length > 0) {
      for (const t of existingVideoTracks) {
        t.enabled = nextEnabled;
      }
      if (pcRef.current) {
        for (const sender of pcRef.current.getSenders()) {
          if (sender.track && sender.track.kind === "video") {
            sender.track.enabled = nextEnabled;
          }
        }
      }
      sendControlMediaState(current.micMuted, nextEnabled);
      setSession((prev) => (prev ? { ...prev, cameraEnabled: nextEnabled } : prev));
      return;
    }

    if (
      nextEnabled &&
      typeof navigator !== "undefined" &&
      navigator.mediaDevices?.getUserMedia
    ) {
      void navigator.mediaDevices
        .getUserMedia({ video: { facingMode: "user" } })
        .then(async (camStream) => {
          const track = camStream.getVideoTracks()[0];
          if (!track) return;
          if (!localStreamRef.current) {
            localStreamRef.current = new MediaStream([track]);
          } else {
            localStreamRef.current.addTrack(track);
          }
          if (videoTransceiverRef.current) {
            videoTransceiverRef.current.sender.setStreams?.(localStreamRef.current);
            await videoTransceiverRef.current.sender.replaceTrack(track);
            videoTransceiverRef.current.direction = "sendrecv";
          } else if (pcRef.current) {
            const sender = pcRef.current.addTrack(track, localStreamRef.current);
            const matching = pcRef.current
              .getTransceivers()
              .find((tr) => tr.sender === sender);
            if (matching) videoTransceiverRef.current = matching;
          }
          const latest = sessionRef.current;
          sendControlMediaState(latest?.micMuted ?? current.micMuted, true);
          setSession((prev) =>
            prev ? { ...prev, cameraEnabled: true, mediaWarning: null } : prev,
          );
          attachMediaElements();
        })
        .catch((err) => {
          pushToast({
            kind: "error",
            title: describeMediaError(err, "video"),
          });
        });
    }
  }, [attachMediaElements, pushToast, sendControlMediaState]);

  const setMinimized = useCallback((minimized: boolean) => {
    setSession((prev) => (prev ? { ...prev, minimized } : prev));
  }, []);

  const dismissEndedCall = useCallback(() => {
    cleanupPeerAndStreams();
    setSession(null);
  }, [cleanupPeerAndStreams]);

  const contextValue = useMemo<DirectCallContextValue>(
    () => ({
      callSession: session,
      startCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMicMute,
      toggleCamera,
      setMinimized,
      dismissEndedCall,
      onCallEndedEventVersion,
    }),
    [
      session,
      startCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMicMute,
      toggleCamera,
      setMinimized,
      dismissEndedCall,
      onCallEndedEventVersion,
    ],
  );

  const partnerName = session?.partner
    ? `${session.partner.firstName} ${session.partner.lastName}`.trim()
    : `${currentUser?.firstName ? "Mentorship Partner" : "Participant"}`;

  const isVideoCall = session?.call.callType === "video";
  const inDmView = pathname === "/messages";

  return (
    <DirectCallContext.Provider value={contextValue}>
      {children}

      {/* Offscreen audio output element for remote audio streams (never display:none) */}
      <audio ref={setRemoteAudioEl} autoPlay playsInline className="sr-only" />

      {/* MINIMIZED FLOATING CALL PILL (seamlessly keep texting in DM while calling) */}
      {session && session.minimized && session.phase !== "ended" && (
        <div
          role="region"
          aria-label="Minimized call bar"
          className="fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[85] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-full bg-[#13291e]/95 px-3.5 py-2 text-white shadow-[0_14px_40px_rgba(0,0,0,0.45)] ring-1 ring-emerald-400/25 backdrop-blur-xl"
        >
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <UserAvatar
              src={session.partner?.profileImage}
              firstName={session.partner?.firstName ?? "P"}
              lastName={session.partner?.lastName ?? ""}
              size="xs"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{partnerName}</p>
              <p className="truncate text-[11px] text-emerald-300">
                {session.phase === "active"
                  ? `${isVideoCall ? "Video" : "Voice"} · ${formatClock(session.elapsedSeconds)}`
                  : session.phase === "incoming"
                    ? "Incoming call..."
                    : "Calling..."}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMicMute}
              aria-label={session.micMuted ? "Unmute microphone" : "Mute microphone"}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                session.micMuted ? "bg-amber-500 text-white" : "bg-white/15 text-white hover:bg-white/25"
              }`}
            >
              {session.micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call screen"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void endActiveCall()}
              aria-label="End call"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-600 text-white transition-colors hover:bg-rose-500"
            >
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* FULL-SCREEN WHATSAPP/INSTAGRAM-STYLE CALL OVERLAY (Incoming / Outgoing / Active / Ended) */}
      {session && !session.minimized && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            session.phase === "incoming"
              ? "Incoming call"
              : session.phase === "outgoing"
                ? "Outgoing call"
                : session.phase === "ended"
                  ? "Call ended"
                  : "Active call"
          }
          className="fixed inset-0 z-[90] flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#0b1c14] via-[#0e2218] to-[#08130e] p-5 text-white"
        >
          {/* Remote Video Stream when video call active */}
          {isVideoCall && session.phase === "active" && (
            <>
              <video
                ref={setRemoteVideoEl}
                autoPlay
                playsInline
                muted
                onLoadedData={() => {
                  syncRemoteVideoState();
                  void remoteVideoRef.current?.play().catch(() => undefined);
                }}
                onPlaying={() => {
                  setHasRemoteVideo(true);
                  syncRemoteVideoState();
                }}
                className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                  hasRemoteVideo ? "opacity-95" : "opacity-0"
                }`}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/75" />
            </>
          )}

          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between pt-[env(safe-area-inset-top)]">
            {session.phase !== "ended" ? (
              <button
                type="button"
                onClick={() => {
                  setMinimized(true);
                  if (!inDmView) {
                    router.push(`/messages?chat=${session.call.conversationId}`);
                  }
                }}
                aria-label="Return to chat while staying on call"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Chat</span>
              </button>
            ) : (
              <span />
            )}

            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-emerald-200 backdrop-blur-md">
              {isVideoCall ? "Interlink Video Call" : "Interlink Voice Call"}
            </span>

            {session.phase === "ended" ? (
              <button
                type="button"
                onClick={dismissEndedCall}
                aria-label="Close call screen"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <span className="w-9" />
            )}
          </div>

          {/* Local Picture-in-Picture Camera Preview (Outgoing ringing + Active call) */}
          {isVideoCall &&
            (session.phase === "outgoing" || session.phase === "active") &&
            session.cameraEnabled && (
              <div className="pointer-events-none absolute right-4 top-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))] z-20 overflow-hidden rounded-2xl border border-white/25 bg-black/60 shadow-2xl">
                <video
                  ref={setLocalVideoEl}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={() => void localVideoRef.current?.play().catch(() => undefined)}
                  className="h-36 w-24 -scale-x-100 object-cover sm:h-48 sm:w-36"
                />
              </div>
            )}

          {/* Center Caller / Partner Presence */}
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 text-center">
            {(!isVideoCall || session.phase !== "active" || !hasRemoteVideo) && (
              <div className="relative mb-6">
                {(session.phase === "outgoing" || session.phase === "incoming") && (
                  <>
                    <span className="absolute -inset-3 animate-ping rounded-full bg-emerald-400/20" />
                    <span className="absolute -inset-6 animate-pulse rounded-full bg-emerald-400/10" />
                  </>
                )}
                <UserAvatar
                  src={session.partner?.profileImage}
                  firstName={session.partner?.firstName ?? "P"}
                  lastName={session.partner?.lastName ?? ""}
                  size="lg"
                  className="relative h-24 w-24 border-2 border-emerald-400/40 shadow-2xl"
                />
              </div>
            )}

            <h2 className="font-display text-2xl font-bold tracking-tight text-white drop-shadow">
              {partnerName}
            </h2>

            <p className="mt-2 text-sm font-medium text-emerald-200/90 drop-shadow">
              {session.phase === "incoming" &&
                `Incoming ${isVideoCall ? "video" : "voice"} call...`}
              {session.phase === "outgoing" && "Calling... Ringing"}
              {session.phase === "active" &&
                (session.connectionState === "failed" ||
                session.connectionState === "disconnected"
                  ? "Reconnecting media..."
                  : session.connectionState === "connecting" && session.elapsedSeconds < 3
                    ? "Connecting media..."
                    : formatClock(session.elapsedSeconds))}
              {session.phase === "ended" && (session.endedReason ?? "Call ended")}
            </p>

            {session.phase === "active" && (remoteMicMuted || remoteCameraEnabled === false) && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                {remoteMicMuted && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                    <MicOff className="h-3 w-3 text-amber-300" aria-hidden="true" />
                    Partner muted
                  </span>
                )}
                {isVideoCall && remoteCameraEnabled === false && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                    <VideoOff className="h-3 w-3 text-amber-300" aria-hidden="true" />
                    Camera off
                  </span>
                )}
              </div>
            )}

            {audioPlaybackBlocked && session.phase === "active" && (
              <button
                type="button"
                onClick={playRemoteAudioNow}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-105"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                Tap to enable speaker audio
              </button>
            )}

            {session.mediaWarning && session.phase !== "ended" && (
              <p className="mt-3 max-w-xs rounded-full bg-amber-500/20 px-3 py-1 text-[11px] text-amber-200">
                {session.mediaWarning}
              </p>
            )}
          </div>

          {/* Bottom Controls */}
          <div className="relative z-10 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {session.phase === "incoming" && (
              <div className="mx-auto flex max-w-sm items-center justify-around gap-6">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void declineIncomingCall()}
                    aria-label="Decline call"
                    className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-xl transition-transform hover:scale-105 hover:bg-rose-500"
                  >
                    <PhoneOff className="h-7 w-7" />
                  </button>
                  <span className="text-xs font-medium text-white/80">Decline</span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void acceptIncomingCall()}
                    aria-label="Accept call"
                    className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xl transition-transform hover:scale-105 hover:bg-emerald-400"
                  >
                    {isVideoCall ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
                  </button>
                  <span className="text-xs font-medium text-white/80">Accept</span>
                </div>
              </div>
            )}

            {(session.phase === "outgoing" || session.phase === "active") && (
              <div className="mx-auto flex max-w-md items-center justify-center gap-4 rounded-3xl bg-white/10 px-5 py-3.5 backdrop-blur-xl">
                <button
                  type="button"
                  onClick={toggleMicMute}
                  aria-label={session.micMuted ? "Unmute microphone" : "Mute microphone"}
                  className={`inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    session.micMuted
                      ? "bg-white text-[#0b1c14]"
                      : "bg-white/15 text-white hover:bg-white/25"
                  }`}
                >
                  {session.micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                {isVideoCall && (
                  <button
                    type="button"
                    onClick={toggleCamera}
                    aria-label={session.cameraEnabled ? "Turn camera off" : "Turn camera on"}
                    className={`inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                      !session.cameraEnabled
                        ? "bg-white text-[#0b1c14]"
                        : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {session.cameraEnabled ? (
                      <Video className="h-5 w-5" />
                    ) : (
                      <VideoOff className="h-5 w-5" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMinimized(true);
                    if (!inDmView) {
                      router.push(`/messages?chat=${session.call.conversationId}`);
                    }
                  }}
                  aria-label="Open chat while on call"
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
                >
                  <MessageSquare className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  aria-label="End call"
                  className="inline-flex h-12 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition-colors hover:bg-rose-500"
                >
                  <PhoneOff className="h-5 w-5" />
                </button>
              </div>
            )}

            {session.phase === "ended" && (
              <div className="mx-auto flex max-w-sm flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const convId = session.call.conversationId;
                    const p = session.partner;
                    dismissEndedCall();
                    void startCall({ conversationId: convId, partner: p, callType: "audio" });
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/30"
                >
                  <Phone className="h-4 w-4" />
                  Call Again
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const convId = session.call.conversationId;
                    const p = session.partner;
                    dismissEndedCall();
                    void startCall({ conversationId: convId, partner: p, callType: "video" });
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/30"
                >
                  <Video className="h-4 w-4" />
                  Video Call
                </button>
                <button
                  type="button"
                  onClick={dismissEndedCall}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#0b1c14] transition-colors hover:bg-white/90"
                >
                  Back to Chat
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </DirectCallContext.Provider>
  );
}
