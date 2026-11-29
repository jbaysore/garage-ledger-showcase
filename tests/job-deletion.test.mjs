import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Store } from "../server/db.mjs";

const create = (s, kind, input) => s.create(kind, input, randomUUID());
const missing = (fn) => assert.throws(fn, (e) => e.status === 404);
function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "garage-delete-"));
  const s = new Store(dir);
  t.after(() => {
    s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return s;
}

test("job deletion checks versions, retries safely, and persists for every status", (t) => {
  const s = fixture(t);
  const ids = [];
  for (const status of ["Planned", "In Progress", "Completed", "Cancelled"]) {
    let job = create(s, "jobs", {
      title: `${status} job`,
      vehicleId: "sample-prius",
      status: status === "Completed" ? "Planned" : status,
    });
    if (status === "Completed")
      job = s.complete(job.id, { version: job.version });
    assert.throws(
      () => s.deleteJob(job.id),
      (e) => e.status === 409,
    );
    assert.throws(
      () => s.deleteJob(job.id, job.version - 1),
      (e) => e.status === 409,
    );
    assert.deepEqual(s.get(job.id), job);
    const result = { id: job.id, deleted: true };
    assert.deepEqual(s.deleteJob(job.id, job.version), result);
    assert.deepEqual(s.deleteJob(job.id, job.version), result);
    assert.equal(
      s.events(job.id).filter((e) => e.type === "Deleted").length,
      1,
    );
    missing(() => s.get(job.id));
    missing(() => s.update(job.id, job));
    missing(() => s.complete(job.id, { version: job.version }));
    missing(() => s.reopen(job.id, "Correction"));
    missing(() => s.repeat(job.id, randomUUID()));
    ids.push(job.id);
  }
  assert.deepEqual(s.state().jobs, []);
  missing(() => s.deleteJob("sample-prius", 1));
  missing(() => s.deleteJob("missing-job", 1));
  const reopened = new Store(s.dir);
  try {
    assert.deepEqual(reopened.state().jobs, []);
    for (const id of ids) missing(() => reopened.get(id));
    assert.equal(
      reopened.db.prepare("PRAGMA foreign_key_check").all().length,
      0,
    );
  } finally {
    reopened.close();
  }
});

test("deleting completed work preserves stock, spending, reminders, and later correction snapshots", (t) => {
  const s = fixture(t);
  const part = create(s, "inventory", { title: "Rotor", quantity: 3 });
  const reminder = create(s, "maintenance", {
    title: "Rotor service",
    vehicleId: "sample-prius",
    componentId: "sample-prius:rotor-fl",
    dueMileage: 100,
    intervalMiles: 100,
  });
  let first = create(s, "jobs", {
    title: "First installation",
    vehicleId: "sample-prius",
    usage: [
      { itemId: part.id, quantity: 1, componentId: "sample-prius:rotor-fl" },
    ],
    steps: [{ text: "Check fit", done: true }],
  });
  const expense = create(s, "transactions", {
    title: "Job expense",
    jobId: first.id,
    date: "2026-10-15",
    amountCents: 4500,
  });
  first = s.complete(first.id, {
    version: first.version,
    date: "2026-10-15",
    mileage: 100,
    maintenanceIds: [reminder.id],
  });
  const repeated = s.repeat(first.id, randomUUID());
  const component = s.get("sample-prius:rotor-fl");
  const advanced = s.get(reminder.id);
  const stock = s.get(part.id);
  const history = s.events(component.id);
  let later = create(s, "jobs", {
    title: "Later installation",
    vehicleId: "sample-prius",
    usage: first.usage,
  });
  later = s.complete(later.id, {
    version: later.version,
    mileage: 200,
    maintenanceIds: [reminder.id],
  });
  s.deleteJob(first.id, first.version);
  assert.equal(s.get(part.id).quantity, 1);
  assert.equal(s.get(reminder.id).dueMileage, 300);
  assert.deepEqual(s.get(expense.id), expense);
  assert.equal(s.state().transactions[0].vehicleId, "sample-prius");
  assert.equal(s.state().transactions[0].amountCents, 4500);
  assert.equal(s.get(repeated.id).repeatOf, first.id);
  s.update(repeated.id, { ...repeated, notes: "Still editable" });
  missing(() =>
    create(s, "transactions", { ...expense, title: "New invalid link" }),
  );
  missing(() =>
    create(s, "jobs", { ...repeated, title: "New invalid repeat" }),
  );
  s.reopen(later.id, "Correct later work");
  const restored = s.get(component.id);
  assert.equal(restored.currentJobId, first.id);
  assert.equal(restored.currentItemId, component.currentItemId);
  assert.equal(s.get(part.id).quantity, stock.quantity);
  assert.equal(s.get(reminder.id).dueMileage, advanced.dueMileage);
  assert.deepEqual(s.events(component.id).slice(-history.length), history);
  s.update(restored.id, { ...restored, notes: "Edit historical installation" });
  s.update(reminder.id, {
    ...s.get(reminder.id),
    notes: "Edit historical reminder",
  });
  assert.equal(s.db.prepare("PRAGMA foreign_key_check").all().length, 0);
});
