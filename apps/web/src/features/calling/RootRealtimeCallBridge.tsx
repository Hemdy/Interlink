"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SessionUser } from "@interlink/types";
import {
  DirectCallProvider,
  type CallParticipantSummary,
} from "@/features/calling/DirectCallProvider";
import { RealtimeProvider } from "@/features/realtime/RealtimeProvider";

interface BridgeContextValue {
  setActiveUser: (user: CallParticipantSummary | null) => void;
}

const BridgeContext = createContext<BridgeContextValue | null>(null);

function toParticipantSummary(
  user: Pick<SessionUser, "id" | "firstName" | "lastName" | "profileImage"> | null,
): CallParticipantSummary | null {
  if (!user) return null;
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    profileImage: user.profileImage ?? null,
  };
}

/**
 * Mounted once at RootLayout so SSE (`RealtimeProvider`) and WebRTC calls
 * (`DirectCallProvider`) survive navigations between public pages and workspace routes.
 */
export function RootRealtimeCallBridge({ children }: { children: React.ReactNode }) {
  const [activeUser, setActiveUserState] = useState<CallParticipantSummary | null>(null);

  const setActiveUser = useCallback((next: CallParticipantSummary | null) => {
    setActiveUserState((prev) => {
      if (
        prev?.id === next?.id &&
        prev?.firstName === next?.firstName &&
        prev?.lastName === next?.lastName &&
        (prev?.profileImage ?? null) === (next?.profileImage ?? null)
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  return (
    <BridgeContext.Provider value={{ setActiveUser }}>
      <RealtimeProvider userId={activeUser?.id ?? ""}>
        <DirectCallProvider currentUser={activeUser}>{children}</DirectCallProvider>
      </RealtimeProvider>
    </BridgeContext.Provider>
  );
}

/**
 * Syncs server-resolved session user into the persistent root realtime/call bridge
 * without unmounting or interrupting ongoing calls across route transitions.
 */
export function SyncRealtimeCallUser({
  user,
}: {
  user: Pick<SessionUser, "id" | "firstName" | "lastName" | "profileImage"> | null;
}) {
  const ctx = useContext(BridgeContext);
  const setActiveUser = ctx?.setActiveUser;
  const userId = user?.id ?? null;
  const firstName = user?.firstName ?? null;
  const lastName = user?.lastName ?? null;
  const profileImage = user?.profileImage ?? null;

  useEffect(() => {
    if (!setActiveUser) return;
    if (!userId || firstName === null || lastName === null) {
      setActiveUser(null);
      return;
    }
    setActiveUser(
      toParticipantSummary({
        id: userId,
        firstName,
        lastName,
        profileImage,
      }),
    );
  }, [setActiveUser, userId, firstName, lastName, profileImage]);

  return null;
}
