export const mainOrigin = "https://jam.victoryfor.dev";
export const localOrigin = "http://127.0.0.1:8757";

// A paired process may use only the existing board API, never a general browser proxy.
export async function desktopRequest(message: string): Promise<string> {
  const { method, path, token, body } = JSON.parse(message);
  if (typeof path !== "string" || !/^\/api\/boards\/[\w-]{1,128}(\/viewer)?$/.test(path) ||
      !["GET", "PUT", path.endsWith("/viewer") ? "DELETE" : "POST"].includes(method) ||
      typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      (body !== undefined && typeof body !== "string")) throw new Error("Invalid desktop request.");
  const response = await fetch(path, {
    method, body, credentials: "same-origin", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  });
  if (!response.headers.get("Content-Type")?.startsWith("application/json")) throw new Error("Session expired.");
  return JSON.stringify({ status: response.status, body: await response.text() });
}
