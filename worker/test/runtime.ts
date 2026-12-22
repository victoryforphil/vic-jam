import { unstable_dev } from "wrangler";
import { boardService } from "../../app/src/board/cloud.ts";

export async function start(persistTo: string, allowCreation = true, assets?: string, port = 0) {
  const worker = await unstable_dev("src/index.ts", {
    config: "wrangler.jsonc", local: true, ip: "127.0.0.1", port, inspectorPort: 0, assets,
    persist: true, persistTo, logLevel: "error", envFiles: [],
    vars: { LOCAL_AUTH: allowCreation ? "loopback" : "off", ACCESS_TEAM: "", ACCESS_AUDIENCE: "" },
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true, watch: false },
  });
  const url = "http://127.0.0.1:" + worker.port;
  return { url, client: boardService(url), stop: worker.stop };
}
