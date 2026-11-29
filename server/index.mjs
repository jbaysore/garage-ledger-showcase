import { config } from "./config.mjs";
import { createApp } from "./app.mjs";
import { backup } from "./backup.mjs";
const cfg = config();
const { app, store } = createApp(cfg);
const server = app.listen(cfg.port, "127.0.0.1", () => {
  console.log(
    `${new Date().toISOString()} Garage Ledger listening at http://127.0.0.1:${cfg.port}${cfg.base}`,
  );
  try {
    backup(store);
  } catch (e) {
    console.error("Backup failed", e);
  }
});
const timer = setInterval(() => {
  try {
    backup(store);
  } catch (e) {
    console.error("Backup failed", e);
  }
}, 3600000);
timer.unref();
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => {
      store.close();
      process.exit(0);
    });
  });
