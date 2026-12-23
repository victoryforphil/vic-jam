import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { currentBuildInfo } from "./build-info.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react()],
    // Read once when the build or dev server starts. The app shows it; nothing else does.
    define: { __VIC_JAM_BUILD__: JSON.stringify(currentBuildInfo()) },
    server: {
      host: "127.0.0.1",
      port: 1420,
      strictPort: true,
      proxy: {
        "/api": { target: env.BRIDGE_URL || "http://127.0.0.1:8787" },
      },
    },
  };
});
