import { createRemoteJWKSet, jwtVerify } from "jose";

let keys;

// Verify the Access assertion as a second guard if a hostname is misconfigured.
export async function authorized(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_AUDIENCE || !/^[a-z0-9-]+$/.test(env.ACCESS_TEAM || "")) return false;
  const issuer = "https://" + env.ACCESS_TEAM + ".cloudflareaccess.com";
  keys ??= createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer, audience: env.ACCESS_AUDIENCE, algorithms: ["RS256"], requiredClaims: ["exp"],
    });
    return env.CONTROL_CLIENT ? payload.common_name === env.CONTROL_CLIENT : true;
  } catch {
    return false;
  }
}
