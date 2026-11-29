import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  parse,
  dueStatus,
  inventoryPurchaseSchema,
  amount,
  recurrenceSchema,
} from "./schema.mjs";
import { catalog, isPrius } from "../shared/catalog.mjs";
import { garageDate } from "../shared/time.mjs";
import { activeJob, nextThresholds } from "../shared/scheduling.mjs";
export class DomainError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const fail = (s, status = 400) => {
  throw new DomainError(s, status);
};
const now = () => new Date().toISOString();
// Typing a new odometer value into a vehicle profile records it as a reading
// dated today, unless the same save already includes a reading for it (as when
// a reading is logged from the timeline).
function withOdometerReading(kind, input, old) {
  if (
    kind !== "vehicles" ||
    input.mileage == null ||
    input.mileage === old?.mileage ||
    (input.odometerReadings || []).some((r) => r.mileage === input.mileage)
  )
    return input;
  return {
    ...input,
    odometerReadings: [
      ...(input.odometerReadings || []),
      { date: garageDate(), mileage: input.mileage },
    ],
  };
}
export class Store {
  constructor(dir) {
    mkdirSync(dir, { recursive: true });
    this.dir = dir;
    this.db = new DatabaseSync(path.join(dir, "garage.sqlite"));
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
    );
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);`,
    );
    if (!this.db.prepare("SELECT 1 FROM migrations WHERE version=1").get())
      this.atomic(() => {
        this.db
          .exec(`CREATE TABLE records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, vehicle_id TEXT REFERENCES records(id), data TEXT NOT NULL CHECK(json_valid(data)), version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX records_kind ON records(kind); CREATE INDEX records_vehicle ON records(vehicle_id);
   CREATE TABLE events(id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id), job_id TEXT REFERENCES records(id), type TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)), created_at TEXT NOT NULL);
   CREATE INDEX events_record ON events(record_id);
   CREATE TABLE photos(id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id), filename TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
   CREATE TABLE sessions(id TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires_at INTEGER NOT NULL);
   CREATE TABLE owner(id INTEGER PRIMARY KEY CHECK(id=1), hash TEXT NOT NULL);
   CREATE TABLE auth_attempts(id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL, until_at INTEGER NOT NULL);
   CREATE TABLE commands(id TEXT PRIMARY KEY, response TEXT NOT NULL);
   INSERT INTO migrations VALUES(1,datetime('now'));`);
        this.insert(
          "vehicles",
          {
            title: "2013 Toyota Prius",
            make: "Toyota",
            model: "Prius",
            year: 2013,
          },
          "sample-prius",
        );
      });
    if (!this.db.prepare("SELECT 1 FROM migrations WHERE version=2").get())
      this.atomic(() => {
        const prius = this.list("vehicles").find((v) => v.id === "sample-prius");
        if (isPrius(prius))
          for (const component of this.list("components")) {
            if (
              component.vehicleId === prius.id &&
              (!component.partOrigin || component.partOrigin === "Unknown") &&
              !component.brand &&
              !component.partNumber &&
              !component.currentItemId &&
              !component.currentJobId &&
              !component.purchaseDate &&
              !component.installationDate &&
              component.installationMileage == null &&
              component.costCents == null &&
              !this.events(component.id).some((e) =>
                ["Installed", "Installation reversed"].includes(e.type),
              )
            )
              this.write(component.id, {
                ...component,
                partOrigin: "Factory stock (default)",
              });
          }
        this.db.exec("INSERT INTO migrations VALUES(2,datetime('now'))");
      });
    if (!this.db.prepare("SELECT 1 FROM migrations WHERE version=3").get())
      this.atomic(() => {
        for (const vehicle of this.list("vehicles").filter(isPrius))
          this.addVehicleComponents(vehicle, vehicle.id);
        this.db.exec("INSERT INTO migrations VALUES(3,datetime('now'))");
      });
    if (!this.db.prepare("SELECT 1 FROM migrations WHERE version=4").get())
      this.atomic(() => {
        // Jobs used to have separate Findings and Outcome boxes. They now share
        // the Notes field, so fold any text they held into it, labeled.
        for (const r of this.db
          .prepare("SELECT id, data FROM records WHERE kind='jobs'")
          .all()) {
          const { findings, outcome, ...d } = JSON.parse(r.data);
          if (findings === undefined && outcome === undefined) continue;
          d.notes = [
            d.notes,
            findings?.trim() && "Findings & discoveries:\n" + findings.trim(),
            outcome?.trim() && "Outcome:\n" + outcome.trim(),
          ]
            .filter(Boolean)
            .join("\n\n");
          this.db
            .prepare("UPDATE records SET data=?,version=version+1 WHERE id=?")
            .run(JSON.stringify(d), r.id);
        }
        this.db.exec("INSERT INTO migrations VALUES(4,datetime('now'))");
      });
  }
  atomic(fn) {
    // Nested calls join the outer transaction, so one command can combine
    // others (such as reopening and recompleting a job) all-or-nothing.
    if (this.inTransaction) return fn();
    this.db.exec("BEGIN IMMEDIATE");
    this.inTransaction = true;
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.inTransaction = false;
    }
  }
  decode(r) {
    return r
      ? {
          ...JSON.parse(r.data),
          id: r.id,
          kind: r.kind,
          version: r.version,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }
      : null;
  }
  get(id, kind, includeDeleted = false) {
    const r = this.decode(
      this.db.prepare("SELECT * FROM records WHERE id=?").get(id),
    );
    if (
      !r ||
      (kind && r.kind !== kind) ||
      (!includeDeleted && r.kind === "jobs" && this.isDeleted(id))
    )
      fail("Record not found", 404);
    return r;
  }
  isDeleted(id) {
    return !!this.db
      .prepare("SELECT 1 FROM events WHERE record_id=? AND type='Deleted'")
      .get(id);
  }
  list(kind) {
    return this.db
      .prepare(
        "SELECT * FROM records WHERE kind=? AND NOT EXISTS (SELECT 1 FROM events WHERE record_id=records.id AND type='Deleted') ORDER BY created_at DESC,id",
      )
      .all(kind)
      .map((r) => this.decode(r));
  }
  event(id, type, data, jobId = null) {
    this.db
      .prepare("INSERT INTO events VALUES(?,?,?,?,?,?)")
      .run(randomUUID(), id, jobId, type, JSON.stringify(data), now());
  }
  events(id) {
    return this.db
      .prepare(
        "SELECT * FROM events WHERE record_id=? ORDER BY created_at DESC,rowid DESC",
      )
      .all(id)
      .map((e) => ({ ...e, data: JSON.parse(e.data) }));
  }
  validateRefs(kind, d, prior = {}, allowDeletedJobs = false) {
    if (d.vehicleId) this.get(d.vehicleId, "vehicles");
    for (const [field, k] of [
      ["jobId", "jobs"],
      ["itemId", "inventory"],
      ["currentItemId", "inventory"],
      ["currentJobId", "jobs"],
      ["repeatOf", "jobs"],
      ["lastJobId", "jobs"],
      ["maintenanceId", "maintenance"],
      ["convertedVehicleId", "vehicles"],
    ])
      if (d[field])
        this.get(
          d[field],
          k,
          k === "jobs" && (allowDeletedJobs || prior[field] === d[field]),
        );
    const componentIds = [
      ...(d.componentIds || []),
      ...(d.usage || []).map((u) => u.componentId),
      d.componentId,
    ].filter(Boolean);
    for (const id of componentIds) {
      const c = this.get(id, "components");
      if (c.vehicleId !== d.vehicleId)
        fail("Component must belong to the selected vehicle");
    }
    for (const u of d.usage || []) this.get(u.itemId, "inventory");
    if (kind === "jobs" && !d.vehicleId) fail("Choose a vehicle for this job");
    if (kind === "maintenance" && !d.vehicleId)
      fail("Choose a vehicle for this reminder");
    if (kind === "jobs" && d.maintenanceId) {
      if (this.get(d.maintenanceId, "maintenance").vehicleId !== d.vehicleId)
        fail("Reminder must belong to the selected vehicle");
    }
    if (kind === "transactions" && d.jobId) {
      const j = this.get(
        d.jobId,
        "jobs",
        allowDeletedJobs || prior.jobId === d.jobId,
      );
      if (d.vehicleId && j.vehicleId !== d.vehicleId)
        fail("Transaction vehicle must match its job");
    }
  }
  insert(kind, input, id = randomUUID()) {
    const d = parse(kind, input);
    this.validateRefs(kind, d);
    this.db
      .prepare("INSERT INTO records VALUES(?,?,?,?,1,?,?)")
      .run(id, kind, d.vehicleId || null, JSON.stringify(d), now(), now());
    if (kind === "vehicles") this.addVehicleComponents(d, id);
    return this.get(id);
  }
  addVehicleComponents(vehicle, vehicleId) {
    const existing = new Set(
      this.list("components")
        .filter((c) => c.vehicleId === vehicleId)
        .map((c) => c.key),
    );
    for (const component of catalog)
      if (
        !existing.has(component.key) &&
        (isPrius(vehicle) ||
          (!component.priusOnly &&
            ["Brakes", "Wheels", "Suspension", "Body"].includes(
              component.system,
            )))
      )
        this.insert(
          "components",
          {
            title: component.name,
            key: component.key,
            system: component.system,
            vehicleId,
            partOrigin: isPrius(vehicle)
              ? "Factory stock (default)"
              : "Unknown",
          },
          `${vehicleId}:${component.key}`,
        );
  }
  write(id, input, allowDeletedJobs = false) {
    const old = this.get(id);
    const d = parse(old.kind, input);
    this.validateRefs(old.kind, d, old, allowDeletedJobs);
    this.db
      .prepare(
        "UPDATE records SET data=?,vehicle_id=?,version=version+1,updated_at=? WHERE id=?",
      )
      .run(JSON.stringify(d), d.vehicleId || null, now(), id);
    return this.get(id);
  }
  command(key, fn) {
    if (typeof key !== "string" || key.length < 8 || key.length > 200)
      fail("A request ID is required");
    return this.atomic(() => {
      const prior = this.db
        .prepare("SELECT response FROM commands WHERE id=?")
        .get(key);
      if (prior) return JSON.parse(prior.response);
      const r = fn();
      this.db
        .prepare("INSERT INTO commands VALUES(?,?)")
        .run(key, JSON.stringify(r));
      return r;
    });
  }
  activeReminderJob(maintenanceId, exceptId = "") {
    return this.list("jobs").find(
      (job) =>
        job.id !== exceptId &&
        job.maintenanceId === maintenanceId &&
        activeJob(job),
    );
  }
  jobSchedule(input, old) {
    const job = parse("jobs", input);
    if (!activeJob(job)) {
      if (job.maintenanceId !== (old?.maintenanceId || ""))
        fail("Link a reminder on a planned or in-progress job");
      return job;
    }
    const recurrence =
      input.recurrence === undefined
        ? null
        : recurrenceSchema.parse(input.recurrence);
    let reminder = job.maintenanceId
      ? this.get(job.maintenanceId, "maintenance")
      : null;
    if (reminder) {
      if (reminder.vehicleId !== job.vehicleId)
        fail("Reminder must belong to the selected vehicle");
      if (this.activeReminderJob(reminder.id, old?.id))
        fail("This reminder already has an active job", 409);
    } else if (recurrence?.intervalMonths || recurrence?.intervalMiles) {
      reminder = this.insert("maintenance", {
        title: job.title,
        vehicleId: job.vehicleId,
        dueDate: job.plannedDate,
        dueMileage: job.plannedMileage,
        ...recurrence,
      });
      this.event(reminder.id, "Created", {});
      job.maintenanceId = reminder.id;
    }
    if (reminder) {
      const next = {
        ...reminder,
        dueDate: job.plannedDate,
        dueMileage: job.plannedMileage,
        ...(recurrence || {}),
      };
      if (
        ["dueDate", "dueMileage", "intervalMonths", "intervalMiles"].some(
          (field) => next[field] !== reminder[field],
        )
      ) {
        this.event(reminder.id, "Edited", { before: reminder });
        this.write(reminder.id, next);
      }
    }
    return job;
  }
  create(kind, data, key) {
    return this.command(key, () => {
      if (kind === "components")
        fail("Component locations are created with vehicles");
      if (kind === "jobs" && data.status === "Completed")
        fail("Create the job first, then complete it");
      if (kind === "transactions") return this.purchase(data);
      if (kind === "inventory" && data.purchase !== undefined) {
        const d = inventoryPurchaseSchema.parse(data);
        const item = this.insert("inventory", {
          ...d,
          quantity: 0,
          unitCostCents: Math.round(d.purchase.amountCents / d.quantity),
        });
        this.event(item.id, "Created", {});
        this.purchase({
          title: item.title,
          vehicleId: item.vehicleId,
          itemId: item.id,
          direction: "Expense",
          date: item.purchaseDate,
          vendor: item.vendor,
          amountCents: d.purchase.amountCents,
          quantity: d.quantity,
        });
        return this.get(item.id);
      }
      if (kind === "plans" && data.convertedVehicleId)
        fail("Use the convert action");
      const r = this.insert(
        kind,
        kind === "jobs"
          ? this.jobSchedule(data)
          : withOdometerReading(kind, data),
      );
      this.event(r.id, "Created", {});
      if (kind === "inventory" && r.quantity)
        this.event(r.id, "Opening stock", { quantity: r.quantity });
      return r;
    });
  }
  update(id, input) {
    return this.atomic(() => {
      const old = this.get(id);
      if (input.version !== old.version)
        fail("This record changed. Reload before saving.", 409);
      if (old.kind === "transactions")
        fail(
          "Transactions are immutable. Reverse the entry and record a correction.",
        );
      // Correcting a count in the edit form is logged like a stock adjustment.
      if (
        old.kind === "inventory" &&
        input.quantity != null &&
        input.quantity !== old.quantity
      )
        this.event(id, "Stock adjustment", {
          quantity: input.quantity - old.quantity,
          reason: "Count corrected in the edit form",
        });
      if (
        old.kind === "components" &&
        (input.key !== old.key || input.vehicleId !== old.vehicleId)
      )
        fail("Physical component identity cannot change");
      if (
        old.kind === "plans" &&
        input.convertedVehicleId !== old.convertedVehicleId
      )
        fail("Use the convert action");
      if (old.kind === "jobs") {
        if (input.repeatOf !== old.repeatOf)
          fail("Repeat provenance cannot change");
        if (old.status === "Completed") {
          if (input.status !== "Completed") return this.uncomplete(old, input);
          const changed = [
            "vehicleId",
            "usage",
            "completionDate",
            "completionMileage",
          ].some((k) => JSON.stringify(input[k]) !== JSON.stringify(old[k]));
          if (changed) return this.recomplete(old, input);
        } else if (input.status === "Completed")
          fail("Use Complete job to post stock and installation changes");
      }
      if (old.kind === "maintenance") {
        if (
          input.vehicleId !== old.vehicleId &&
          this.list("jobs").some((job) => job.maintenanceId === id)
        )
          fail(
            "A linked reminder cannot change vehicles. Create a separate schedule.",
          );
        const linked = this.activeReminderJob(id);
        if (linked) {
          if (input.vehicleId !== linked.vehicleId)
            fail("Unlink the active job before changing the reminder vehicle");
          if (
            input.dueDate !== old.dueDate ||
            input.dueMileage !== old.dueMileage ||
            input.intervalMonths !== old.intervalMonths ||
            input.intervalMiles !== old.intervalMiles
          ) {
            this.event(linked.id, "Schedule updated", { reminderId: id });
            this.write(linked.id, {
              ...linked,
              plannedDate: input.dueDate,
              plannedMileage: input.dueMileage,
            });
          }
        }
      }
      const next =
        old.kind === "jobs"
          ? this.jobSchedule(input, old)
          : withOdometerReading(old.kind, input, old);
      this.event(id, "Edited", { before: old });
      return this.write(id, next);
    });
  }
  deleteJob(id, version) {
    return this.atomic(() => {
      const job = this.get(id, "jobs", true);
      if (!this.isDeleted(id)) {
        if (job.version !== version)
          fail("This job changed. Reload before deleting.", 409);
        // Retain the record for cash links, installation snapshots and audit history.
        this.event(id, "Deleted", {});
      }
      return { id, deleted: true };
    });
  }
  purchase(input) {
    const d = parse("transactions", input);
    if (!d.date) fail("Enter a transaction date");
    this.validateRefs("transactions", d);
    if (
      d.stockAlreadyRecorded &&
      (d.direction !== "Expense" || !d.itemId || !d.quantity)
    )
      fail(
        "An existing-stock purchase needs an inventory item and a positive purchased quantity",
      );
    const inventoryDelta =
      d.itemId && d.quantity && !d.stockAlreadyRecorded
        ? d.direction === "Expense"
          ? d.quantity
          : -d.quantity
        : 0;
    if (inventoryDelta) {
      const item = this.get(d.itemId, "inventory");
      if (item.quantity + inventoryDelta < 0)
        fail("Not enough stock for this return or sale");
      this.write(item.id, {
        ...item,
        quantity: item.quantity + inventoryDelta,
      });
    }
    const t = this.insert("transactions", d);
    this.event(t.id, "Posted", { inventoryDelta });
    if (d.stockAlreadyRecorded)
      this.event(d.itemId, "Purchase recorded", {
        transactionId: t.id,
        purchaseQuantity: d.quantity,
        amountCents: d.amountCents,
      });
    else if (d.itemId && d.quantity)
      this.event(
        d.itemId,
        d.direction === "Expense"
          ? "Purchased"
          : d.direction === "Refund"
            ? "Returned"
            : "Sold",
        {
          transactionId: t.id,
          quantity: d.direction === "Expense" ? d.quantity : -d.quantity,
          amountCents: d.amountCents,
        },
      );
    return t;
  }
  // Only the spending type of a posted transaction may change; amounts stay
  // immutable and need a reversal.
  classifyTransaction(id, spendKind) {
    return this.atomic(() => {
      const t = this.get(id, "transactions");
      if (t.spendKind === spendKind) return t;
      const before = t.spendKind;
      const r = this.write(id, { ...t, spendKind });
      this.event(id, "Spending type changed", { before, after: r.spendKind });
      return r;
    });
  }
  reverseTransaction(id, reason, key) {
    return this.command(key, () => {
      const t = this.get(id, "transactions");
      if (!reason?.trim()) fail("Enter a correction reason");
      const events = this.events(id);
      if (events.some((e) => e.type === "Reversed")) fail("Already reversed");
      const posted = events.find((e) => e.type === "Posted");
      const delta = posted?.data.inventoryDelta || 0;
      if (t.itemId && delta) {
        const item = this.get(t.itemId, "inventory");
        if (item.quantity - delta < 0)
          fail(
            "Purchased stock has been used. Correct the related job or stock first.",
          );
        this.write(item.id, { ...item, quantity: item.quantity - delta });
        this.event(item.id, "Purchase reversed", {
          transactionId: id,
          quantity: -delta,
          reason,
        });
      }
      if (t.stockAlreadyRecorded)
        this.event(t.itemId, "Purchase record reversed", {
          transactionId: id,
          reason,
        });
      this.event(id, "Reversed", { reason });
      return this.get(id);
    });
  }
  adjust(id, delta, reason, key) {
    return this.command(key, () => {
      if (
        !Number.isFinite(delta) ||
        Math.abs(delta) > 1e6 ||
        delta === 0 ||
        !reason?.trim()
      )
        fail("Enter a nonzero quantity and a reason");
      const i = this.get(id, "inventory");
      if (i.quantity + delta < 0) fail("Stock cannot become negative");
      this.event(id, "Stock adjustment", { quantity: delta, reason });
      return this.write(id, { ...i, quantity: i.quantity + delta });
    });
  }
  complete(id, input) {
    return this.atomic(() => {
      const job = this.get(id, "jobs");
      if (job.status === "Completed") return job;
      if (job.status === "Cancelled")
        fail("A cancelled job cannot be completed");
      if (job.version !== input.version)
        fail("Job changed; reload before completing", 409);
      if (
        input.createNextJob !== undefined &&
        typeof input.createNextJob !== "boolean"
      )
        fail("Choose whether to create the next job");
      const linkedReminder = job.maintenanceId
        ? this.get(job.maintenanceId, "maintenance")
        : null;
      const recurring =
        linkedReminder &&
        (linkedReminder.intervalMonths || linkedReminder.intervalMiles);
      if (input.createNextJob && !recurring)
        fail("Configure recurrence before creating the next job");
      const selectedReminders = new Set(input.maintenanceIds || []);
      if (linkedReminder) selectedReminders.add(linkedReminder.id);
      for (const reminderId of selectedReminders)
        if (this.activeReminderJob(reminderId, id))
          fail("Complete the linked job to advance this reminder", 409);
      const date = input.date || job.completionDate || garageDate();
      const mileage = input.mileage ?? job.completionMileage;
      parse("jobs", {
        ...job,
        completionDate: date,
        completionMileage: mileage,
      });
      const totals = new Map();
      const installed = new Set();
      const snapshots = [];
      const consumed = [];
      for (const u of job.usage) {
        const item = this.get(u.itemId, "inventory");
        if (item.type !== "Tool") consumed.push(u);
        if (item.type !== "Tool")
          totals.set(item.id, amount((totals.get(item.id) || 0) + u.quantity));
        if (u.componentId) {
          if (item.type !== "Part" || u.quantity !== 1)
            fail("An installation needs one stock part per physical component");
          if (installed.has(u.componentId))
            fail("Assign only one replacement to each component");
          installed.add(u.componentId);
          const c = this.get(u.componentId, "components");
          if (c.vehicleId !== job.vehicleId) fail("Wrong vehicle component");
          snapshots.push({ component: c, item, usage: u });
        }
      }
      for (const [itemId, qty] of totals) {
        const i = this.get(itemId, "inventory");
        if (i.quantity < qty)
          fail(`Insufficient stock: ${i.title} (${i.quantity} available)`);
        this.write(itemId, { ...i, quantity: i.quantity - qty });
        this.event(itemId, "Job usage", { quantity: -qty }, id);
      }
      for (const { component: c, item, usage } of snapshots) {
        const t = this.list("transactions").find(
          (t) =>
            t.itemId === item.id &&
            t.direction === "Expense" &&
            !this.events(t.id).some((e) => e.type === "Reversed"),
        );
        const next = {
          ...c,
          title: c.title,
          currentItemId: item.id,
          currentJobId: id,
          partOrigin: "Replacement",
          brand: item.brand,
          partNumber: item.partNumber,
          purchaseDate: t?.date || item.purchaseDate,
          installationDate: date,
          installationMileage: mileage,
          costCents: usage.costCents ?? item.unitCostCents,
          status: "Unknown",
        };
        this.write(c.id, next);
        this.event(
          c.id,
          "Installed",
          { before: c, after: next, itemId: item.id },
          id,
        );
      }
      const reminders = [];
      for (const m of this.list("maintenance").filter(
        (m) =>
          m.vehicleId === job.vehicleId &&
          (m.id === job.maintenanceId ||
            !m.componentId ||
            job.componentIds.includes(m.componentId) ||
            installed.has(m.componentId)),
      )) {
        if (!selectedReminders.has(m.id)) continue;
        if (m.intervalMiles && mileage == null)
          fail("Enter completion mileage to advance a mileage-based reminder");
        reminders.push({ before: m, afterVersion: m.version + 1 });
        this.write(m.id, {
          ...m,
          lastJobId: id,
          ...nextThresholds(m, date, mileage),
        });
      }
      const vehicle = this.get(job.vehicleId, "vehicles");
      if (
        mileage != null &&
        (vehicle.mileage == null || mileage > vehicle.mileage)
      )
        this.write(vehicle.id, { ...vehicle, mileage });
      const completed = this.write(id, {
        ...job,
        status: "Completed",
        completionDate: date,
        completionMileage: mileage,
        actualCostCents:
          job.actualCostCents ??
          // Tools are reused, not consumed, so only parts and supplies count.
          (consumed.length && consumed.every((u) => u.costCents != null)
            ? consumed.reduce((a, u) => a + u.costCents, 0)
            : null),
      });
      let nextJob = null;
      if (input.createNextJob) {
        const reminder = this.get(linkedReminder.id, "maintenance");
        const next = this.insert("jobs", {
          title: job.title,
          vehicleId: job.vehicleId,
          description: job.description,
          category: job.category,
          priority: job.priority,
          componentIds: job.componentIds,
          links: job.links,
          steps: job.steps.map((step) => ({ ...step, done: false })),
          repeatOf: id,
          maintenanceId: reminder.id,
          plannedDate: reminder.dueDate,
          plannedMileage: reminder.dueMileage,
        });
        this.event(next.id, "Next recurring job", { sourceJobId: id }, id);
        nextJob = { id: next.id, version: next.version };
      }
      this.event(id, "Completed", {
        components: snapshots.map((snapshot) => snapshot.component),
        stock: [...totals],
        reminders,
        date,
        mileage,
        nextJob,
        createNextJob: !!input.createNextJob,
      });
      return completed;
    });
  }
  // Saving changes to a completed job's stock, installations or completion
  // details undoes the completion, applies the edit and completes it again in
  // one transaction, so stock, parts and reminders stay consistent.
  recomplete(old, input) {
    // Advance the same reminders the original completion advanced.
    const completion = this.events(old.id).find(
      (event) => event.type === "Completed",
    ).data;
    const maintenanceIds = completion.reminders.map(
      (reminder) => reminder.before.id,
    );
    const reopened = this.reopen(old.id, "Edited after completion");
    this.event(old.id, "Edited", { before: old });
    const edited = this.write(old.id, {
      ...input,
      status: "In Progress",
      // A calculated cost follows the edited usage; one entered by hand stays.
      actualCostCents: input.actualCostManual ? input.actualCostCents : null,
      version: reopened.version,
    });
    return this.complete(old.id, {
      version: edited.version,
      date: input.completionDate || old.completionDate,
      mileage: input.completionMileage,
      maintenanceIds,
      createNextJob: !!completion.createNextJob,
    });
  }
  // Choosing another status for a completed job in the edit form reverses its
  // completion (stock, installations, reminders) and saves the edit with the
  // new status. Completion details left as they were are cleared.
  uncomplete(old, input) {
    const reopened = this.reopen(
      old.id,
      `Status changed to ${input.status} in the edit form`,
    );
    this.event(old.id, "Edited", { before: old });
    const kept = (k, empty) => (input[k] === old[k] ? empty : input[k]);
    return this.write(old.id, {
      ...input,
      completionDate: kept("completionDate", ""),
      completionMileage: kept("completionMileage", null),
      actualCostCents: input.actualCostManual ? input.actualCostCents : null,
      version: reopened.version,
    });
  }
  reopen(id, reason) {
    return this.atomic(() => {
      const j = this.get(id, "jobs");
      if (j.status !== "Completed")
        fail("Only a completed job can be reopened");
      if (!reason?.trim()) fail("Enter a correction reason");
      const event = this.events(id).find((e) => e.type === "Completed");
      const generated = event.data.nextJob;
      if (
        j.maintenanceId &&
        this.activeReminderJob(j.maintenanceId, generated?.id)
      )
        fail(
          "This reminder has another active job. Correct that job first.",
          409,
        );
      if (generated && !this.isDeleted(generated.id)) {
        const next = this.get(generated.id, "jobs");
        const photos = this.db
          .prepare("SELECT 1 FROM photos WHERE record_id=?")
          .get(next.id);
        const transactions = this.list("transactions").some(
          (transaction) => transaction.jobId === next.id,
        );
        if (
          next.version !== generated.version ||
          next.status !== "Planned" ||
          photos ||
          transactions
        )
          fail(
            "The next recurring job changed. Correct or delete it before reopening this completion.",
            409,
          );
        this.event(
          next.id,
          "Deleted",
          { reason: "Source completion reversed" },
          id,
        );
      }
      for (const before of event.data.components) {
        const current = this.get(before.id);
        const last = this.events(before.id).find((e) =>
          ["Installed", "Installation reversed", "Edited"].includes(e.type),
        );
        if (current.currentJobId !== id || last?.job_id !== id)
          fail(
            "A component changed after this installation. Correct later work first.",
            409,
          );
      }
      for (const snapshot of event.data.reminders) {
        const m = snapshot.before;
        if (
          this.get(m.id).lastJobId !== id ||
          this.get(m.id).version !== snapshot.afterVersion
        )
          fail("A reminder changed after completion; correct it first", 409);
        // Historical snapshots can refer to a job deleted after completion.
        this.write(m.id, m, true);
      }
      for (const before of event.data.components) {
        this.write(before.id, before, true);
        this.event(before.id, "Installation reversed", { reason }, id);
      }
      for (const [itemId, qty] of event.data.stock) {
        const i = this.get(itemId);
        this.write(itemId, { ...i, quantity: i.quantity + qty });
        this.event(itemId, "Job usage reversed", { quantity: qty, reason }, id);
      }
      this.event(id, "Reopened", {
        reason,
        completionEventId: event.id,
        before: j,
      });
      return this.write(id, {
        ...j,
        status: "In Progress",
        completionDate: "",
        completionMileage: null,
        actualCostCents: j.actualCostManual ? j.actualCostCents : null,
      });
    });
  }
  repeat(id, key) {
    return this.command(key, () => {
      const j = this.get(id, "jobs");
      const n = this.insert("jobs", {
        title: j.title,
        vehicleId: j.vehicleId,
        description: j.description,
        category: j.category,
        priority: j.priority,
        steps: j.steps.map((s) => ({ ...s, done: false })),
        componentIds: j.componentIds,
        repeatOf: id,
      });
      this.event(n.id, "Repeated", { sourceJobId: id });
      return n;
    });
  }
  convert(id, key) {
    return this.command(key, () => {
      const p = this.get(id, "plans");
      if (p.convertedVehicleId) return this.get(p.convertedVehicleId);
      const v = this.insert("vehicles", {
        title: p.title,
        make: p.make,
        model: p.model,
        year: p.year,
        notes: p.notes,
        links: p.links,
      });
      this.write(id, { ...p, convertedVehicleId: v.id });
      for (const photo of this.db
        .prepare("SELECT * FROM photos WHERE record_id=?")
        .all(id))
        this.db
          .prepare("INSERT INTO photos VALUES(?,?,?,?,?)")
          .run(randomUUID(), v.id, photo.filename, photo.caption, now());
      this.event(id, "Converted to vehicle", { vehicleId: v.id });
      return v;
    });
  }
  state() {
    const state = {};
    for (const kind of [
      "vehicles",
      "components",
      "jobs",
      "inventory",
      "transactions",
      "plans",
      "maintenance",
    ])
      state[kind] = this.list(kind);
    state.transactions = state.transactions.map((t) => ({
      ...t,
      vehicleId:
        t.vehicleId ||
        (t.jobId ? this.get(t.jobId, "jobs", true).vehicleId : ""),
      reversed: this.events(t.id).some((e) => e.type === "Reversed"),
    }));
    state.maintenance = state.maintenance.map((m) => ({
      ...m,
      dueStatus: dueStatus(
        m,
        state.vehicles.find((v) => v.id === m.vehicleId),
      ),
    }));
    return state;
  }
  close() {
    this.db.close();
  }
}
