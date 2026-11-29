import {
  mkdirSync,
  existsSync,
  cpSync,
  rmSync,
  renameSync,
  writeFileSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
// Runs synchronously on the app's event loop: photos and SQL cannot mutate mid-snapshot.
export function backup(store, { force = false } = {}) {
  const root = path.join(store.dir, "backups");
  mkdirSync(root, { recursive: true });
  const manifests = readdirSync(root)
    .filter((n) => /^slot-[0-6]$/.test(n))
    .flatMap((n) => {
      try {
        return [
          {
            name: n,
            ...JSON.parse(
              readFileSync(path.join(root, n, "manifest.json"), "utf8"),
            ),
          },
        ];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  if (
    !force &&
    manifests.at(-1) &&
    Date.now() - Date.parse(manifests.at(-1).at) < 86400000
  )
    return null;
  const slot =
    manifests.length < 7
      ? `slot-${[0, 1, 2, 3, 4, 5, 6].find((n) => !manifests.some((m) => m.name === `slot-${n}`))}`
      : manifests[0].name;
  const staging = path.join(root, "pending");
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging);
  const file = path.join(staging, "garage.sqlite");
  store.db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  const verify = new DatabaseSync(file);
  const result = verify.prepare("PRAGMA integrity_check").get();
  verify.close();
  if (result.integrity_check !== "ok") throw Error("Backup integrity failed");
  const uploads = path.join(store.dir, "uploads");
  if (existsSync(uploads))
    cpSync(uploads, path.join(staging, "uploads"), { recursive: true });
  writeFileSync(
    path.join(staging, "manifest.json"),
    JSON.stringify({
      version: 1,
      at: new Date().toISOString(),
      photos: existsSync(uploads) ? readdirSync(uploads).length : 0,
    }),
  );
  const target = path.join(root, slot);
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
  return slot;
}
export function backupStatus(dir) {
  const root = path.join(dir, "backups");
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((n) => /^slot-[0-6]$/.test(n))
    .flatMap((name) => {
      try {
        return [
          {
            name,
            ...JSON.parse(
              readFileSync(path.join(root, name, "manifest.json"), "utf8"),
            ),
          },
        ];
      } catch {
        return [];
      }
    });
}
