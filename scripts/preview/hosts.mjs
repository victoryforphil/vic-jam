import { setTimeout as delay } from "node:timers/promises";

export async function changeHost(target, method, env = process.env, send = fetch, sleep = delay) {
  if (!/^pr-[1-9]\d{0,8}$/.test(target) || !["PUT", "DELETE"].includes(method) ||
      !env.JAM_CONTROL_ID || !env.JAM_CONTROL_SECRET) throw Error("Invalid PR routing request");
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await send("https://jam-control.victoryfor.dev/" + target, {
      method, redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "CF-Access-Client-Id": env.JAM_CONTROL_ID, "CF-Access-Client-Secret": env.JAM_CONTROL_SECRET },
    });
    if (response.status === 204) return "https://jam-" + target + ".victoryfor.dev";
    if (attempt === 2 || response.status < 500) throw Error("Review hostname update failed: " + response.status);
    await sleep(2000 * (attempt + 1));
  }
}
