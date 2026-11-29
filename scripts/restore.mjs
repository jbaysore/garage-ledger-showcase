import { config } from "../server/config.mjs";
import {
  existsSync,
  readFileSync,
  cpSync,
  rmSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import net from "node:net";
const cfg = config(),
  slot = process.argv[2];
if (!/^slot-[0-6]$/.test(slot || ""))
  throw Error("Usage: npm run restore -- slot-0 (stop Garage Ledger first)");
const probe = net.createServer();
await new Promise((resolve, reject) => {
  probe.once("error", () =>
    reject(Error("Stop Garage Ledger before restoring.")),
  );
  probe.listen(cfg.port, "127.0.0.1", () => probe.close(resolve));
});
const source = path.join(cfg.dataDir, "backups", slot);
const manifest = JSON.parse(
  readFileSync(path.join(source, "manifest.json"), "utf8"),
);
if (manifest.version !== 1) throw Error("Unsupported backup");
const db = new DatabaseSync(path.join(source, "garage.sqlite"), {
  readOnly: true,
});
if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
  throw Error("Snapshot failed integrity check");
const files = db.prepare("SELECT filename FROM photos").all();
db.close();
for (const p of files)
  if (!existsSync(path.join(source, "uploads", p.filename)))
    throw Error("Snapshot is missing photos");
// Single bounded safety copy, replaced before each restore. All resolved targets stay under dataDir.
const previous = path.join(cfg.dataDir, "pre-restore");
rmSync(previous, { recursive: true, force: true });
mkdirSync(previous);
for (const name of [
  "garage.sqlite",
  "garage.sqlite-wal",
  "garage.sqlite-shm",
  "uploads",
]) {
  const current = path.join(cfg.dataDir, name);
  if (existsSync(current)) renameSync(current, path.join(previous, name));
}
try {
  cpSync(
    path.join(source, "garage.sqlite"),
    path.join(cfg.dataDir, "garage.sqlite"),
  );
  if (existsSync(path.join(source, "uploads")))
    cpSync(path.join(source, "uploads"), path.join(cfg.dataDir, "uploads"), {
      recursive: true,
    });
  const restored = new DatabaseSync(path.join(cfg.dataDir, "garage.sqlite"));
  restored.exec("DELETE FROM sessions");
  restored.close();
  console.log(
    `Restored ${slot} from ${manifest.at}. Previous data is in data/pre-restore. Restart Garage Ledger.`,
  );
} catch (e) {
  for (const name of [
    "garage.sqlite",
    "garage.sqlite-wal",
    "garage.sqlite-shm",
    "uploads",
  ]) {
    rmSync(path.join(cfg.dataDir, name), { recursive: true, force: true });
    if (existsSync(path.join(previous, name)))
      renameSync(path.join(previous, name), path.join(cfg.dataDir, name));
  }
  throw e;
}
