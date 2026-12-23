import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AuthSettings {
  LOCAL_AUTH?: string;
  ACCESS_TEAM?: string;
  ACCESS_AUDIENCE?: string;
}

const encoder = new TextEncoder();
let issuerKeys: ReturnType<typeof createRemoteJWKSet> | undefined;
let cachedIssuer: string | undefined;

export const boardGrantPattern = /^[0-9a-f]{64}$/;

export function bearerGrant(request: Request) {
  return /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
}

export async function siteIdentity(request: Request, env: AuthSettings): Promise<string | undefined> {
  const url = new URL(request.url);
  if (env.LOCAL_AUTH === "loopback" && url.protocol === "http:" &&
      (url.hostname === "127.0.0.1" || url.hostname === "localhost")) return "local:loopback";

  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!assertion || !env.ACCESS_AUDIENCE || !env.ACCESS_TEAM || !/^[a-z0-9-]+$/.test(env.ACCESS_TEAM)) {
    return undefined;
  }
  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  if (issuer !== cachedIssuer || !issuerKeys) {
    issuerKeys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
    cachedIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(assertion, issuerKeys, {
      issuer, audience: env.ACCESS_AUDIENCE, algorithms: ["RS256"], requiredClaims: ["exp", "sub"],
    });
    return typeof payload.sub === "string" && payload.sub ? JSON.stringify([issuer, payload.sub]) : undefined;
  } catch {
    return undefined;
  }
}

export async function hasSiteAccess(request: Request, env: AuthSettings): Promise<boolean> {
  return (await siteIdentity(request, env)) !== undefined;
}

// Opaque and stable per person. A paired desktop pins it, so a browser that changes accounts can't be used unnoticed.
export async function accountId(request: Request, env: AuthSettings): Promise<string | undefined> {
  const identity = await siteIdentity(request, env);
  return identity && digest("vic-jam:account:" + identity);
}

export async function digest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function matchesGrant(ownerHash: string, presentedHash: string): boolean {
  return crypto.subtle.timingSafeEqual(encoder.encode(ownerHash), encoder.encode(presentedHash));
}
