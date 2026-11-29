import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { Store } from "../server/db.mjs";
import { backup } from "../server/backup.mjs";
test("restore CLI restores database and photos, revokes sessions, and retains one recovery copy", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "garage-restore-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let s = new Store(dir);
  mkdirSync(path.join(dir, "uploads"));
  writeFileSync(path.join(dir, "uploads", "fixture.webp"), "fixture");
  s.db
    .prepare("INSERT INTO photos VALUES(?,?,?,?,?)")
    .run("fixture", "sample-prius", "fixture.webp", "Fixture", "2026-10-07");
  const v = s.get("sample-prius");
  s.update(v.id, { ...v, notes: "Snapshot notes" });
  s.db
    .prepare("INSERT INTO sessions VALUES(?,?,?)")
    .run("fixture", "fixture", Date.now() + 100000);
  const slot = backup(s, { force: true });
  s.write(v.id, { ...s.get(v.id), notes: "Later notes" });
  s.close();
  const result = spawnSync(process.execPath, ["scripts/restore.mjs", slot], {
    encoding: "utf8",
    env: { ...process.env, GARAGE_DATA_DIR: dir, GARAGE_PORT: "18882" },
  });
  assert.equal(result.status, 0, result.stderr);
  s = new Store(dir);
  assert.equal(s.get(v.id).notes, "Snapshot notes");
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM sessions").get().n, 0);
  assert.equal(
    readFileSync(path.join(dir, "uploads", "fixture.webp"), "utf8"),
    "fixture",
  );
  s.close();
  const prior = new Store(path.join(dir, "pre-restore"));
  assert.equal(prior.get(v.id).notes, "Later notes");
  prior.close();
});
