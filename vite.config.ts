import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const base = env.GARAGE_BASE_PATH || "/garage-ledger";
  return {
    plugins: [react()],
    base: base + "/",
    server: {
      proxy: {
        [base + "/api"]: "http://127.0.0.1:3880",
        [base + "/uploads"]: "http://127.0.0.1:3880",
      },
    },
    build: { chunkSizeWarningLimit: 800 },
  };
});
