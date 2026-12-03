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

const RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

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
  currentUser: CallParticipantSummary;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { pushToast } = useToast();

  const [session, setSession] = useState<CallSessionViewState | null>(null);
  const [onCallEndedEventVersion, setOnCallEndedEventVersion] = useState(0);

  const sessionRef = useRef<CallSessionViewState | null>(null);
  sessionRef.current = session;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const appliedOfferRef = useRef(false);
  const appliedAnswerRef = useRef(false);
  const appliedCandidateCountRef = useRef(0);
  const ignoredCallIdsRef = useRef<Set<string>>(new Set());
  const toneIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelledPendingRef = useRef(false);

  const attachMediaElements = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
    }
  }, []);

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
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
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
  }, [session?.phase, session?.minimized, session?.cameraEnabled, attachMediaElements]);

  const acquireLocalMedia = useCallback(async (callType: "audio" | "video") => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return { stream: null, warning: "Media devices unavailable in this browser." };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === "video",
      });
      return { stream, warning: null };
    } catch {
      if (callType === "video") {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          return {
            stream: audioOnly,
            warning: "Camera unavailable — connected with microphone audio.",
          };
        } catch {
          return {
            stream: null,
            warning: "Microphone/camera access denied. Call signaling remains connected.",
          };
        }
      }
      return {
        stream: null,
        warning: "Microphone access denied or missing. Call signaling remains connected.",
      };
    }
  }, []);

  const setupPeerConnection = useCallback(
    (callId: string, localStream: MediaStream | null) => {
      if (typeof RTCPeerConnection === "undefined") return null;

      const pc = new RTCPeerConnection(RTC_CONFIGURATION);
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      if (localStream) {
        for (const track of localStream.getTracks()) {
          pc.addTrack(track, localStream);
        }
      } else {
        // Ensure SDP negotiation always contains media m-lines when devices aren't present
        pc.addTransceiver("audio", { direction: "recvonly" });
      }

      pc.ontrack = (event) => {
        for (const stream of event.streams) {
          for (const track of stream.getTracks()) {
            remoteStream.addTrack(track);
          }
        }
        if (event.streams.length === 0 && event.track) {
          remoteStream.addTrack(event.track);
        }
        attachMediaElements();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const payload = event.candidate.toJSON();
        void fetch(`/api/v1/calls/${callId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "candidate",
            candidate: {
              candidate: payload.candidate ?? "",
              sdpMid: payload.sdpMid ?? null,
              sdpMLineIndex: payload.sdpMLineIndex ?? null,
              usernameFragment: payload.usernameFragment ?? null,
            },
          }),
        }).catch(() => undefined);
      };

      pc.onconnectionstatechange = () => {
        const nextState = pc.connectionState;
        setSession((prev) => (prev ? { ...prev, connectionState: nextState } : prev));
      };

      pcRef.current = pc;
      attachMediaElements();
      return pc;
    },
    [attachMediaElements],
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

  // One-time initial check + visibility wake-up sync (no background interval polling)
  useEffect(() => {
    void syncIncomingCallsOnce();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncIncomingCallsOnce();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [syncIncomingCallsOnce]);

  const applyRemoteCallSnapshot = useCallback(
    async (updated: DirectCallRecord) => {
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
          // ignore mismatched SDP state
        }
      }

      if (pc && pc.remoteDescription) {
        const peerCandidates =
          latest.direction === "outgoing"
            ? updated.calleeCandidates
            : updated.callerCandidates;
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
    },
    [stopRingTone, transitionToEnded],
  );

  // Instantaneous SSE-driven signaling & incoming call notifications
  useRealtimeSubscription((event) => {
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
      return;
    }

    if (event.type === "call:updated") {
      void applyRemoteCallSnapshot(event.call);
    }
  });

  // Safety signaling sync ONLY during ringing handshake (stops immediately once active & connected)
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
    }, 4000);

    return () => window.clearInterval(interval);
  }, [session?.call.id, session?.phase, session?.connectionState, applyRemoteCallSnapshot]);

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
      if (sessionRef.current && sessionRef.current.phase !== "ended") {
        setSession((prev) => (prev ? { ...prev, minimized: false } : prev));
        return;
      }

      cleanupPeerAndStreams();
      cancelledPendingRef.current = false;
      const pendingCallId = `pending-call-${Date.now()}`;
      startRingTone("outgoing");
      setSession({
        call: {
          id: pendingCallId,
          conversationId,
          mentorshipId: "",
          callerId: currentUser.id,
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

      const flushIceCandidate = async (
        callId: string,
        candidate: RTCIceCandidate,
      ) => {
        const payload = candidate.toJSON();
        await fetch(`/api/v1/calls/${callId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "candidate",
            candidate: {
              candidate: payload.candidate ?? "",
              sdpMid: payload.sdpMid ?? null,
              sdpMLineIndex: payload.sdpMLineIndex ?? null,
              usernameFragment: payload.usernameFragment ?? null,
            },
          }),
        }).catch(() => undefined);
      };

      let offerPayload: { type: string; sdp: string } | null = null;
      const pendingIceCandidates: RTCIceCandidate[] = [];
      let resolvedCallId: string | null = null;
      const tempPc =
        typeof RTCPeerConnection !== "undefined"
          ? new RTCPeerConnection(RTC_CONFIGURATION)
          : null;

      if (tempPc) {
        tempPc.onicecandidate = (event) => {
          if (!event.candidate) return;
          if (resolvedCallId) {
            void flushIceCandidate(resolvedCallId, event.candidate);
          } else {
            pendingIceCandidates.push(event.candidate);
          }
        };
        if (stream) {
          for (const track of stream.getTracks()) {
            tempPc.addTrack(track, stream);
          }
        } else {
          tempPc.addTransceiver("audio", { direction: "recvonly" });
        }
        try {
          const offer = await tempPc.createOffer();
          await tempPc.setLocalDescription(offer);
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
          if (tempPc) tempPc.close();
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
          if (tempPc) tempPc.close();
          cleanupPeerAndStreams();
          void fetch(`/api/v1/calls/${createdCall.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel" }),
          }).catch(() => undefined);
          return;
        }

        // Handle call glare: partner is already ringing us on this conversation
        if (createdCall.callerId !== currentUser.id && createdCall.status === "ringing") {
          if (tempPc) tempPc.close();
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

        if (tempPc) {
          resolvedCallId = createdCall.id;
          const remoteStream = new MediaStream();
          remoteStreamRef.current = remoteStream;
          pcRef.current = tempPc;
          tempPc.ontrack = (event) => {
            for (const s of event.streams) {
              for (const t of s.getTracks()) remoteStream.addTrack(t);
            }
            if (event.streams.length === 0 && event.track) {
              remoteStream.addTrack(event.track);
            }
            attachMediaElements();
          };
          tempPc.onconnectionstatechange = () => {
            const st = tempPc.connectionState;
            setSession((prev) => (prev ? { ...prev, connectionState: st } : prev));
          };
          if (pendingIceCandidates.length > 0) {
            for (const c of pendingIceCandidates.splice(0)) {
              void flushIceCandidate(createdCall.id, c);
            }
          }
        }

        setSession((prev) =>
          prev && prev.call.id === pendingCallId
            ? {
                ...prev,
                call: createdCall,
                phase: createdCall.status === "active" ? "active" : "outgoing",
                cameraEnabled: callType === "video" && Boolean(stream?.getVideoTracks().length),
                mediaWarning: warning,
                connectionState: createdCall.status,
              }
            : prev,
        );
        attachMediaElements();
      } catch {
        if (tempPc) tempPc.close();
        cleanupPeerAndStreams();
        setSession(null);
        pushToast({ kind: "error", title: "Network error starting call" });
      }
    },
    [acquireLocalMedia, attachMediaElements, cleanupPeerAndStreams, currentUser.id, pushToast, startRingTone],
  );

  const acceptIncomingCall = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || current.phase !== "incoming") return;
    stopRingTone();

    const { call } = current;
    const { stream, warning } = await acquireLocalMedia(call.callType);
    localStreamRef.current = stream;

    const pc = setupPeerConnection(call.id, stream);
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
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          answerPayload = { type: answer.type, sdp: answer.sdp };
        }
        if (call.callerCandidates.length > 0) {
          appliedCandidateCountRef.current = call.callerCandidates.length;
          for (const c of call.callerCandidates) {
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

      setSession((prev) =>
        prev
          ? {
              ...prev,
              call: json.data!.call,
              phase: "active",
              minimized: false,
              mediaWarning: warning,
              cameraEnabled:
                call.callType === "video" && Boolean(stream?.getVideoTracks().length),
              connectionState: "connected",
            }
          : prev,
      );
      attachMediaElements();
    } catch {
      cleanupPeerAndStreams();
      pushToast({ kind: "error", title: "Could not connect call" });
    }
  }, [acquireLocalMedia, attachMediaElements, cleanupPeerAndStreams, pushToast, setupPeerConnection, stopRingTone]);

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
    setSession((prev) => {
      if (!prev) return prev;
      const nextMuted = !prev.micMuted;
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getAudioTracks()) {
          t.enabled = !nextMuted;
        }
      }
      return { ...prev, micMuted: nextMuted };
    });
  }, []);

  const toggleCamera = useCallback(() => {
    setSession((prev) => {
      if (!prev) return prev;
      const nextEnabled = !prev.cameraEnabled;
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getVideoTracks()) {
          t.enabled = nextEnabled;
        }
      }
      return { ...prev, cameraEnabled: nextEnabled };
    });
  }, []);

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
    : `${currentUser.firstName ? "Mentorship Partner" : "Participant"}`;

  const isVideoCall = session?.call.callType === "video";
  const inDmView = pathname === "/messages";

  return (
    <DirectCallContext.Provider value={contextValue}>
      {children}

      {/* Hidden audio output element for remote audio streams */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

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
          {/* Remote & Local Video Streams when video call active */}
          {isVideoCall && session.phase === "active" && (
            <>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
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

          {/* Center Caller / Partner Presence */}
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 text-center">
            {isVideoCall && session.phase === "active" && session.cameraEnabled && (
              <div className="mb-6 overflow-hidden rounded-2xl border border-white/20 bg-black/50 shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-44 w-32 -scale-x-100 object-cover sm:h-52 sm:w-40"
                />
              </div>
            )}

            {(!isVideoCall || session.phase !== "active" || !session.cameraEnabled) && (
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

            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              {partnerName}
            </h2>

            <p className="mt-2 text-sm font-medium text-emerald-200/90">
              {session.phase === "incoming" &&
                `Incoming ${isVideoCall ? "video" : "voice"} call...`}
              {session.phase === "outgoing" && "Calling... Ringing"}
              {session.phase === "active" && formatClock(session.elapsedSeconds)}
              {session.phase === "ended" && (session.endedReason ?? "Call ended")}
            </p>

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
                    onClick={() => {
                      void acceptIncomingCall();
                      if (!inDmView) {
                        router.push(`/messages?chat=${session.call.conversationId}`);
                      }
                    }}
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
