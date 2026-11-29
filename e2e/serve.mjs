import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../server/config.mjs";
import { createApp } from "../server/app.mjs";
import { setPassword } from "../server/auth.mjs";
const dir = mkdtempSync(path.join(os.tmpdir(), "garage-browser-"));
const cfg = {
  ...config(),
  root: path.resolve("runtime/browser-build"),
  port: 3881,
  secure: false,
  dataDir: dir,
};
const { app, store } = createApp(cfg);
setPassword(store, "isolated-browser-test");
const server = app.listen(3881, "127.0.0.1");
for (const sig of ["SIGTERM", "SIGINT"])
  process.on(sig, () =>
    server.close(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
      process.exit(0);
    }),
  );
