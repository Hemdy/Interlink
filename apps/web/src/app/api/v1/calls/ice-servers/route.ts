import { apiError, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  {
    urls: [
      "stun:stun.l.google.com:19302",
      "stun:stun1.l.google.com:19302",
      "stun:stun2.l.google.com:19302",
      "stun:stun.cloudflare.com:3478",
    ],
  },
];

function parseEnvTurnServers(): RTCIceServer[] {
  const rawUrls = (process.env.TURN_URLS || process.env.TURN_URL || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawUrls.length === 0) return [];

  const username = process.env.TURN_USERNAME?.trim();
  const credential = process.env.TURN_CREDENTIAL?.trim();

  return [
    {
      urls: rawUrls,
      ...(username ? { username } : {}),
      ...(credential ? { credential } : {}),
    },
  ];
}

async function fetchCloudflareTurnServers(): Promise<RTCIceServer[]> {
  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID?.trim();
  const token = process.env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (!keyId || !token) return [];

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 14400 }),
        cache: "no-store",
      },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { iceServers?: RTCIceServer[] };
    return Array.isArray(json.iceServers) ? json.iceServers : [];
  } catch {
    return [];
  }
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const staticTurn = parseEnvTurnServers();
    const cfTurn = staticTurn.length === 0 ? await fetchCloudflareTurnServers() : [];

    return ok({
      iceServers: [...DEFAULT_STUN_SERVERS, ...staticTurn, ...cfTurn],
      hasTurn: staticTurn.length > 0 || cfTurn.length > 0,
    });
  } catch (error) {
    return handleRouteError("calls/ice-servers/GET", error);
  }
}
