import { NextRequest, NextResponse } from "next/server";
import { createPublicKey, verify, type JsonWebKey } from "crypto";

/**
 * Cloudflare Access guard.
 *
 * When CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD are set, every request must carry a
 * valid Cloudflare Access JWT (signed by the team's keys, issued for this app's AUD,
 * not expired). This makes the app fail closed if the Access policy is ever removed
 * or the tunnel hostname is reached without going through Access.
 *
 * When they are unset (local development), requests pass through untouched.
 */

// Read at request time so the values come from the container's runtime environment.
function accessConfig() {
  const teamDomain = process.env.CF_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const audience = process.env.CF_ACCESS_AUD;
  return teamDomain && audience ? { teamDomain, audience } : null;
}

const KEYS_TTL_MS = 10 * 60 * 1000;
// Unknown key IDs trigger a refresh (Cloudflare rotates keys), but never more often than
// this, so tokens with made-up `kid`s can't turn into a flood of requests to Cloudflare.
const MIN_REFRESH_INTERVAL_MS = 30 * 1000;

type Jwk = JsonWebKey & { kid?: string };
let keyCache: { keys: Jwk[]; fetchedAt: number } | null = null;
let inFlight: Promise<Jwk[]> | null = null;

async function getSigningKeys(teamDomain: string, forceRefresh = false): Promise<Jwk[]> {
  const age = keyCache ? Date.now() - keyCache.fetchedAt : Infinity;
  if (keyCache && (age < MIN_REFRESH_INTERVAL_MS || (!forceRefresh && age < KEYS_TTL_MS))) {
    return keyCache.keys;
  }
  // Share one fetch between concurrent requests.
  inFlight ??= (async () => {
    try {
      const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Cloudflare Access certs request failed: ${res.status}`);
      const body = (await res.json()) as { keys?: Jwk[] };
      keyCache = { keys: body.keys ?? [], fetchedAt: Date.now() };
      return keyCache.keys;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

function decodeSegment<T>(segment: string): T {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
}

async function isValidAccessToken(token: string, teamDomain: string, audience: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, signatureB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number };
  try {
    header = decodeSegment(headerB64);
    payload = decodeSegment(payloadB64);
  } catch {
    return false;
  }
  if (header.alg !== "RS256" || !header.kid) return false;

  let jwk = (await getSigningKeys(teamDomain)).find((k) => k.kid === header.kid);
  if (!jwk) {
    // Cloudflare rotates keys; refresh once before rejecting.
    jwk = (await getSigningKeys(teamDomain, true)).find((k) => k.kid === header.kid);
  }
  if (!jwk) return false;

  const signatureOk = verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    createPublicKey({ key: jwk, format: "jwk" }),
    Buffer.from(signatureB64, "base64url")
  );
  if (!signatureOk) return false;

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  return (
    audiences.includes(audience) &&
    payload.iss === `https://${teamDomain}` &&
    typeof payload.exp === "number" &&
    payload.exp > now &&
    (payload.nbf === undefined || payload.nbf <= now + 60)
  );
}

export async function proxy(request: NextRequest) {
  const cfg = accessConfig();
  if (!cfg) return NextResponse.next();

  const token =
    request.headers.get("cf-access-jwt-assertion") ?? request.cookies.get("CF_Authorization")?.value;

  try {
    if (token && (await isValidAccessToken(token, cfg.teamDomain, cfg.audience))) return NextResponse.next();
  } catch (err) {
    console.error("Cloudflare Access verification error:", err);
  }

  return new NextResponse("Forbidden: sign in through Cloudflare Access.", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
