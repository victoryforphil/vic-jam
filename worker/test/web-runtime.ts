import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const team = "vic-jam-synthetic";
const issuer = `https://${team}.cloudflareaccess.com`;
const audience = "vic-jam-local-test";

export async function startWebRuntime(fixture?: { origin: string; bindings: Record<string, string>; upstream: string; entryPoint?: URL }) {
  const [{ privateKey, publicKey }, bundle] = await Promise.all([
    generateKeyPair("RS256"),
    build({ entryPoints: [fileURLToPath(fixture?.entryPoint ?? new URL("../src/index.ts", import.meta.url))], bundle: true, write: false,
      format: "esm", platform: "browser", conditions: ["workerd", "worker"], external: ["cloudflare:*", "node:*"] }),
  ]);
  const jwks = { keys: [{ ...await exportJWK(publicKey), kid: "synthetic" }] };
  const worker = new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [
    { name: "vic-jam-local", modules: [{ type: "ESModule", path: "index.js", contents: bundle.outputFiles[0].text }],
      compatibilityDate: "2026-10-01", compatibilityFlags: ["nodejs_compat"],
      durableObjects: { BOARDS: { className: "BoardRoom", useSQLite: true }, LIBRARIES: { className: "UserLibrary", useSQLite: true }, ...(fixture && { NOTION_READERS: { className: "NotionReader", useSQLite: true } }) },
      bindings: { ACCESS_TEAM: team, ACCESS_AUDIENCE: audience, ...fixture?.bindings }, outboundService: "test-upstream" },
    { name: "test-upstream", modules: true, script: `${fixture?.upstream ?? ""}\nexport default { fetch(request) {
      if (request.url === ${JSON.stringify(issuer + "/cdn-cgi/access/certs")}) return Response.json(${JSON.stringify(jwks)});
      ${fixture ? "return upstream(request);" : "return new Response(null, { status: 404 });"}
    } };` },
  ] }));
  async function assertion(subject: string, aud = audience, options: { issuer?: string; expires?: string | number } = {}) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "synthetic" })
      .setSubject(subject).setIssuer(options.issuer ?? issuer).setAudience(aud).setExpirationTime(options.expires ?? "15m").sign(privateKey);
  }
  try {
    return { url: (await worker.ready).origin, assertion, stop: () => worker.dispose(),
      fetch: (path: string | URL, init?: Parameters<Miniflare["dispatchFetch"]>[1]) => worker.dispatchFetch(new URL(path, fixture?.origin ?? "https://vicjam.test"), init),
      bindings: <T>() => worker.getBindings<T>("vic-jam-local"),
      upstream: async (path: string) => (await worker.getWorker("test-upstream")).fetch("https://fixture.test" + path),
    };
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}
