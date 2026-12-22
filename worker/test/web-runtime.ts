import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const team = "vic-jam-synthetic";
const issuer = `https://${team}.cloudflareaccess.com`;
const audience = "vic-jam-local-test";

export async function startWebRuntime() {
  const [{ privateKey, publicKey }, bundle] = await Promise.all([
    generateKeyPair("RS256"),
    build({ entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))], bundle: true, write: false,
      format: "esm", platform: "browser", conditions: ["workerd", "worker"], external: ["cloudflare:*", "node:*"] }),
  ]);
  const jwks = { keys: [{ ...await exportJWK(publicKey), kid: "synthetic" }] };
  const worker = new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [
    { name: "vic-jam-local", modules: [{ type: "ESModule", path: "index.js", contents: bundle.outputFiles[0].text }],
      compatibilityDate: "2026-10-01", compatibilityFlags: ["nodejs_compat"],
      durableObjects: { BOARDS: { className: "BoardRoom", useSQLite: true } },
      bindings: { ACCESS_TEAM: team, ACCESS_AUDIENCE: audience }, outboundService: "access-keys" },
    { name: "access-keys", modules: true, script: `export default { fetch(request) {
      return request.url === ${JSON.stringify(issuer + "/cdn-cgi/access/certs")} ? Response.json(${JSON.stringify(jwks)}) : new Response(null, { status: 404 });
    } };` },
  ] }));
  async function assertion(subject: string, aud = audience) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "synthetic" })
      .setSubject(subject).setIssuer(issuer).setAudience(aud).setExpirationTime("15m").sign(privateKey);
  }
  try {
    return { url: (await worker.ready).origin, assertion, stop: () => worker.dispose() };
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
