import { config } from "../server/config.mjs";
import { Store } from "../server/db.mjs";
import { backup } from "../server/backup.mjs";
const cfg = config();
try {
  const r = await fetch(`http://127.0.0.1:${cfg.port}${cfg.base}/api/health`, {
    signal: AbortSignal.timeout(800),
  });
  if (r.ok)
    throw Error(
      "While the app is running, use Settings → Back up now so photos and the database are captured consistently.",
    );
} catch (e) {
  if (e.message.startsWith("While")) throw e;
}
const store = new Store(cfg.dataDir);
try {
  console.log(backup(store, { force: true }));
} finally {
  store.close();
}
