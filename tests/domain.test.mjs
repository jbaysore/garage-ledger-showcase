import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Store } from "../server/db.mjs";
import { dueStatus } from "../server/schema.mjs";
import { backup, backupStatus } from "../server/backup.mjs";
import { setPassword, checkPassword } from "../server/auth.mjs";
import { garageDate } from "../shared/time.mjs";
import { catalog, sources } from "../shared/catalog.mjs";
test("garage calendar uses Chicago date rather than UTC midnight", () => {
  assert.equal(garageDate(new Date("2026-10-08T02:00:00Z")), "2026-10-07");
  assert.equal(garageDate(new Date("2026-10-08T06:00:00Z")), "2026-10-08");
});
function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "garage-test-"));
  const s = new Store(dir);
  t.after(() => {
    try {
      s.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  return s;
}
const create = (s, k, d) => s.create(k, d, randomUUID());
test("odometer changes in a profile are kept as dated readings", (t) => {
  const s = fixture(t);
  const today = garageDate();
  const v = create(s, "vehicles", { title: "Test hatchback", mileage: 50000 });
  assert.deepEqual(v.odometerReadings, [{ date: today, mileage: 50000 }]);
  assert.deepEqual(
    create(s, "vehicles", { title: "Test unknown odometer" }).odometerReadings,
    [],
  );
  let edited = s.update(v.id, { ...v, color: "Red" });
  assert.equal(edited.odometerReadings.length, 1);
  edited = s.update(v.id, { ...edited, mileage: 51000 });
  assert.deepEqual(edited.odometerReadings.at(-1), {
    date: today,
    mileage: 51000,
  });
  // A save that already logs the new value (from the timeline) adds no copy.
  edited = s.update(v.id, {
    ...edited,
    mileage: 52000,
    odometerReadings: [
      ...edited.odometerReadings,
      { date: "2026-01-02", mileage: 52000 },
    ],
  });
  assert.equal(edited.odometerReadings.length, 3);
  assert.throws(
    () =>
      s.update(v.id, {
        ...edited,
        odometerReadings: [{ date: "", mileage: 1 }],
      }),
    /reading date/,
  );
  // Completing a job raises the odometer without adding a reading; the job is
  // itself the dated mileage point.
  const j = create(s, "jobs", { title: "Test check", vehicleId: v.id });
  s.complete(j.id, { version: j.version, date: today, mileage: 53000 });
  assert.equal(s.get(v.id).mileage, 53000);
  assert.equal(s.get(v.id).odometerReadings.length, 3);
});
test("older jobs keep their findings and outcome text in notes", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "garage-test-"));
  let s = new Store(dir);
  t.after(() => {
    try {
      s.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  const legacy = (title, extra) => {
    const j = create(s, "jobs", { title, vehicleId: "sample-prius" });
    const data = JSON.parse(
      s.db.prepare("SELECT data FROM records WHERE id=?").get(j.id).data,
    );
    s.db
      .prepare("UPDATE records SET data=? WHERE id=?")
      .run(JSON.stringify({ ...data, ...extra }), j.id);
    return j;
  };
  const full = legacy("Test brake job", {
    notes: "Test note",
    findings: "Test cracked boot",
    outcome: "Test noise gone",
  });
  const findingsOnly = legacy("Test oil change", {
    findings: "Test drain plug washer reused",
    outcome: "",
  });
  const blank = legacy("Test inspection", {
    notes: "Test untouched",
    findings: "",
    outcome: "",
  });
  s.db.exec("DELETE FROM migrations WHERE version=4");
  s.close();
  s = new Store(dir);
  assert.equal(
    s.get(full.id).notes,
    "Test note\n\nFindings & discoveries:\nTest cracked boot\n\nOutcome:\nTest noise gone",
  );
  assert.equal(
    s.get(findingsOnly.id).notes,
    "Findings & discoveries:\nTest drain plug washer reused",
  );
  assert.equal(s.get(blank.id).notes, "Test untouched");
  for (const j of [full, findingsOnly, blank]) {
    assert.equal("findings" in s.get(j.id), false);
    assert.equal("outcome" in s.get(j.id), false);
  }
});
test("Prius components default to factory stock without inventing part numbers or service history", (t) => {
  const s = fixture(t),
    v = s.list("vehicles")[0];
  assert.equal(v.title, "2013 Toyota Prius");
  for (const key of ["mileage", "purchasePriceCents", "salePriceCents"])
    assert.equal(v[key], null);
  for (const key of ["trim", "color", "vin", "condition", "purchaseDate"])
    assert.equal(v[key], "");
  assert.equal(s.list("jobs").length, 0);
  assert.equal(s.list("transactions").length, 0);
  assert.equal(s.list("components").length, 189);
  for (const c of s.list("components")) {
    assert.equal(c.partOrigin, "Factory stock (default)");
    assert.equal(c.status, "Unknown");
    for (const key of [
      "brand",
      "partNumber",
      "installationDate",
      "purchaseDate",
      "currentItemId",
      "currentJobId",
    ])
      assert.equal(c[key], "");
    assert.equal(c.installationMileage, null);
    assert.equal(c.costCents, null);
    assert.deepEqual(s.events(c.id), []);
  }
  const generic = create(s, "vehicles", { title: "Another vehicle" });
  assert.ok(
    s
      .list("components")
      .filter((c) => c.vehicleId === generic.id)
      .every((c) => c.partOrigin === "Unknown"),
  );
  const prius = create(s, "vehicles", {
    title: "Another Prius",
    make: "Toyota",
    model: "Prius",
    year: 2013,
  });
  assert.ok(
    s
      .list("components")
      .filter((c) => c.vehicleId === prius.id)
      .every((c) => c.partOrigin === "Factory stock (default)"),
  );
});
test("expanded Prius catalog has unique service positions and complete references", () => {
  assert.equal(new Set(catalog.map((c) => c.key)).size, catalog.length);
  for (const key of [
    "seat-fl",
    "seat-fr",
    "seat-rear-cushion",
    "seatback-rl",
    "seatback-rr",
    "mirror-left",
    "mirror-right",
    "windshield",
    "egr-cooler",
    "engine-water-pump",
    "brake-pads-fl",
    "wheel-bearing-rr",
    "cv-axle-left",
  ])
    assert.ok(
      catalog.some((c) => c.key === key),
      key,
    );
  for (const c of catalog) {
    assert.ok(sources[c.reference], c.key);
    if (c.priusOnly) {
      assert.ok(
        ["top", "interior", "engine", "underbody"].includes(c.diagram.view),
      );
      assert.equal(c.diagram.point.length, 2);
      assert.ok(c.diagram.point.every((n) => Number.isFinite(n) && n > 0));
    }
  }
});
test("component expansion adds only missing Prius records and preserves installations across restart", (t) => {
  const s = fixture(t);
  const second = create(s, "vehicles", {
    title: "Second Prius",
    make: "Toyota",
    model: "Prius",
    year: 2013,
  });
  const generic = create(s, "vehicles", { title: "Generic car" });
  const item = create(s, "inventory", {
    title: "Existing rotor",
    type: "Part",
    quantity: 1,
    brand: "Recorded brand",
    partNumber: "KEPT-123",
  });
  let job = create(s, "jobs", {
    title: "Existing installation",
    vehicleId: "sample-prius",
    usage: [
      { itemId: item.id, componentId: "sample-prius:rotor-fl", quantity: 1 },
    ],
  });
  job = s.complete(job.id, {
    version: job.version,
    date: "2026-10-07",
    mileage: 90000,
  });
  s.write("sample-prius:engine", {
    ...s.get("sample-prius:engine"),
    notes: "Keep engine notes",
    status: "Inspect",
  });
  const windshield = s.get("sample-prius:windshield");
  // A partially expanded/custom-ID location must be matched by vehicle and key.
  s.insert(
    "components",
    {
      ...windshield,
      notes: "Existing glass record",
      brand: "Recorded glass",
      partOrigin: "Replacement",
    },
    "custom-windshield",
  );
  const addedKeys = new Set(
    catalog.filter((c) => c.priusOnly).map((c) => c.key),
  );
  for (const c of s.list("components"))
    if (addedKeys.has(c.key) && c.id !== "custom-windshield")
      s.db.prepare("DELETE FROM records WHERE id=?").run(c.id);
  s.db.exec("DELETE FROM migrations WHERE version=3");
  const before = s.list("components");
  const history = s.events("sample-prius:rotor-fl");
  s.db
    .prepare("INSERT INTO photos VALUES(?,?,?,?,?)")
    .run(
      "preserved-photo",
      "sample-prius:rotor-fl",
      "existing.webp",
      "Existing photo",
      "2026-10-07",
    );
  s.close();
  let upgraded = new Store(s.dir);
  try {
    for (const prior of before) assert.deepEqual(upgraded.get(prior.id), prior);
    assert.deepEqual(upgraded.events("sample-prius:rotor-fl"), history);
    assert.deepEqual(upgraded.get(job.id), job);
    assert.equal(upgraded.get(item.id).quantity, 0);
    assert.equal(
      upgraded.db
        .prepare("SELECT caption FROM photos WHERE id='preserved-photo'")
        .get().caption,
      "Existing photo",
    );
    for (const id of ["sample-prius", second.id]) {
      const components = upgraded
        .list("components")
        .filter((c) => c.vehicleId === id);
      assert.equal(components.length, catalog.length);
      assert.equal(new Set(components.map((c) => c.key)).size, catalog.length);
      for (const c of components.filter(
        (c) => !before.some((old) => old.id === c.id),
      )) {
        assert.equal(c.partOrigin, "Factory stock (default)");
        assert.equal(c.status, "Unknown");
        assert.equal(c.partNumber, "");
        assert.deepEqual(upgraded.events(c.id), []);
      }
    }
    assert.equal(
      upgraded.list("components").filter((c) => c.vehicleId === generic.id)
        .length,
      23,
    );
    let mirror = upgraded.get("sample-prius:mirror-left");
    mirror = upgraded.update(mirror.id, {
      ...mirror,
      partOrigin: "Unknown",
      notes: "Owner override after upgrade",
    });
    const all = upgraded.list("components");
    upgraded.close();
    upgraded = new Store(s.dir);
    assert.deepEqual(upgraded.list("components"), all);
    assert.deepEqual(upgraded.get(mirror.id), mirror);
    assert.equal(
      upgraded.db
        .prepare("SELECT COUNT(*) AS n FROM migrations WHERE version=3")
        .get().n,
      1,
    );
    assert.equal(upgraded.list("transactions").length, 0);
  } finally {
    upgraded.close();
  }
});
test("stock-default migration preserves recorded details and runs only once", (t) => {
  const s = fixture(t);
  const generic = create(s, "vehicles", { title: "Generic car" });
  const item = create(s, "inventory", { title: "Recorded part" });
  const job = create(s, "jobs", {
    title: "Recorded job",
    vehicleId: "sample-prius",
  });
  const components = s
    .list("components")
    .filter((c) => c.vehicleId === "sample-prius");
  const overrides = [
    { brand: "Recorded brand" },
    { partNumber: "RECORDED-1" },
    { purchaseDate: "2026-09-01" },
    { installationDate: "2026-09-02" },
    { installationMileage: 0 },
    { costCents: 0 },
    { currentItemId: item.id },
    { currentJobId: job.id },
  ];
  overrides.forEach((fields, i) =>
    s.write(components[i].id, { ...components[i], ...fields }),
  );
  const historical = components[8];
  s.event(
    historical.id,
    "Installation reversed",
    { reason: "Existing history" },
    job.id,
  );
  const annotated = components[9];
  s.write(annotated.id, {
    ...annotated,
    status: "Good",
    notes: "Keep my notes",
  });
  // Recreate records from before partOrigin existed, including legacy JSON.
  s.db.exec(
    "UPDATE records SET data=json_remove(data,'$.partOrigin') WHERE kind='components'; DELETE FROM migrations WHERE version=2;",
  );
  const preserved = [
    ...components.slice(0, 9),
    ...s.list("components").filter((c) => c.vehicleId === generic.id),
  ].map((c) => s.get(c.id));
  s.close();
  let migrated = new Store(s.dir);
  try {
    for (const before of preserved)
      assert.deepEqual(migrated.get(before.id), before);
    const updated = migrated.get(annotated.id);
    assert.equal(updated.partOrigin, "Factory stock (default)");
    assert.equal(updated.status, "Good");
    assert.equal(updated.notes, "Keep my notes");
    assert.deepEqual(migrated.events(updated.id), []);
    assert.equal(
      migrated.get(components[10].id).partOrigin,
      "Factory stock (default)",
    );
    const edited = migrated.update(updated.id, {
      ...updated,
      partOrigin: "Unknown",
    });
    migrated.close();
    migrated = new Store(s.dir);
    assert.deepEqual(migrated.get(edited.id), edited);
    assert.equal(
      migrated.db
        .prepare("SELECT COUNT(*) AS n FROM migrations WHERE version=2")
        .get().n,
      1,
    );
  } finally {
    migrated.close();
  }
});
test("adding purchased inventory posts one expense and stock change, including retries and reversal", (t) => {
  const s = fixture(t);
  const key = randomUUID();
  const input = {
    title: "Purchased rotors",
    type: "Part",
    quantity: 3,
    purchaseDate: "2026-10-07",
    vendor: "Test vendor",
    vehicleId: "sample-prius",
    purchase: { amountCents: 10000 },
  };
  const item = s.create("inventory", input, key);
  assert.deepEqual(s.create("inventory", input, key), item);
  assert.equal(s.list("inventory").length, 1);
  assert.equal(item.quantity, 3);
  assert.equal(item.unitCostCents, 3333);
  assert.equal(item.purchase, undefined);
  const transactions = s.list("transactions");
  assert.equal(transactions.length, 1);
  const tx = transactions[0];
  assert.equal(tx.itemId, item.id);
  assert.equal(tx.vehicleId, item.vehicleId);
  assert.equal(tx.title, item.title);
  assert.equal(tx.vendor, input.vendor);
  assert.equal(tx.date, input.purchaseDate);
  assert.equal(tx.amountCents, 10000);
  assert.equal(tx.quantity, 3);
  assert.equal(tx.direction, "Expense");
  assert.equal(
    s.events(item.id).filter((e) => e.type === "Opening stock").length,
    0,
  );
  assert.equal(
    s.events(item.id).filter((e) => e.type === "Purchased").length,
    1,
  );
  const edited = s.update(item.id, { ...item, location: "Shelf A" });
  assert.equal(edited.quantity, 3);
  assert.equal(s.list("transactions").length, 1);
  const owned = create(s, "inventory", {
    title: "Already owned tool",
    type: "Tool",
    quantity: 1,
    unitCostCents: 2000,
  });
  assert.equal(owned.quantity, 1);
  assert.equal(s.list("transactions").length, 1);
  s.close();
  const reopened = new Store(s.dir);
  try {
    assert.deepEqual(reopened.create("inventory", input, key), item);
    assert.equal(reopened.list("transactions").length, 1);
    assert.equal(reopened.get(item.id).quantity, 3);
    reopened.reverseTransaction(tx.id, "Correct this purchase", randomUUID());
    assert.equal(reopened.get(item.id).quantity, 0);
    assert.equal(reopened.state().transactions[0].reversed, true);
  } finally {
    reopened.close();
  }
});
test("recording an existing item's purchase preserves stock through retries, restart, and reversal", (t) => {
  const s = fixture(t);
  const item = create(s, "inventory", {
    title: "Previously logged supplies",
    type: "Supply",
    quantity: 3,
    unitCostCents: 1287,
    purchaseDate: "2026-09-15",
    vendor: "Stored vendor",
  });
  s.adjust(item.id, -3, "Already used", randomUUID());
  const before = s.get(item.id);
  const key = randomUUID();
  const input = {
    title: item.title,
    direction: "Expense",
    date: item.purchaseDate,
    vendor: item.vendor,
    itemId: item.id,
    quantity: 3,
    amountCents: 3861,
    stockAlreadyRecorded: true,
  };
  const tx = s.create("transactions", input, key);
  assert.deepEqual(s.get(item.id), before);
  assert.equal(tx.quantity, 3);
  assert.equal(tx.stockAlreadyRecorded, true);
  assert.equal(
    s.events(tx.id).find((e) => e.type === "Posted").data.inventoryDelta,
    0,
  );
  const entry = s.events(item.id).find((e) => e.type === "Purchase recorded");
  assert.equal(entry.data.purchaseQuantity, 3);
  assert.equal(entry.data.quantity, undefined);
  assert.equal(entry.data.transactionId, tx.id);
  s.close();
  const reopened = new Store(s.dir);
  try {
    assert.deepEqual(reopened.create("transactions", input, key), tx);
    assert.equal(reopened.list("transactions").length, 1);
    assert.deepEqual(reopened.get(item.id), before);
    reopened.reverseTransaction(tx.id, "Correct total", randomUUID());
    assert.deepEqual(reopened.get(item.id), before);
    assert.equal(
      reopened
        .events(item.id)
        .filter((e) => e.type === "Purchase record reversed").length,
      1,
    );
    assert.equal(reopened.state().transactions[0].reversed, true);
    const more = reopened.create(
      "transactions",
      { ...input, quantity: 2, amountCents: 2574, stockAlreadyRecorded: false },
      randomUUID(),
    );
    assert.equal(reopened.get(item.id).quantity, 2);
    reopened.reverseTransaction(more.id, "Undo extra stock", randomUUID());
    assert.equal(reopened.get(item.id).quantity, 0);
    assert.equal(reopened.get(item.id).unitCostCents, item.unitCostCents);
  } finally {
    reopened.close();
  }
});
test("existing-stock purchase validation and rollback never leave partial expenses", (t) => {
  const s = fixture(t);
  const item = create(s, "inventory", {
    title: "Already logged part",
    type: "Part",
    quantity: 2,
  });
  const input = {
    title: item.title,
    date: "2026-10-07",
    itemId: item.id,
    quantity: 2,
    amountCents: 1234,
    stockAlreadyRecorded: true,
  };
  for (const invalid of [
    { itemId: "" },
    { quantity: 0 },
    { quantity: null },
    { direction: "Refund" },
    { direction: "Income" },
    { date: "" },
    { amountCents: 0 },
    { stockAlreadyRecorded: "true" },
  ])
    assert.throws(() => create(s, "transactions", { ...input, ...invalid }));
  const commands = s.db.prepare("SELECT COUNT(*) AS n FROM commands").get().n;
  const events = s.events(item.id);
  s.db.exec(
    "CREATE TRIGGER fail_existing_purchase BEFORE INSERT ON events WHEN NEW.type='Purchase recorded' BEGIN SELECT RAISE(ABORT,'injected purchase history failure'); END;",
  );
  const key = randomUUID();
  assert.throws(
    () => s.create("transactions", input, key),
    /injected purchase history failure/,
  );
  assert.equal(s.list("transactions").length, 0);
  assert.deepEqual(s.get(item.id), item);
  assert.deepEqual(s.events(item.id), events);
  assert.equal(
    s.db.prepare("SELECT COUNT(*) AS n FROM commands").get().n,
    commands,
  );
  s.db.exec("DROP TRIGGER fail_existing_purchase");
  const tx = s.create("transactions", input, key);
  assert.equal(tx.amountCents, 1234);
  assert.deepEqual(s.get(item.id), item);
});

test("invalid or interrupted inventory purchases leave no item, stock, expense, or retry record", (t) => {
  const s = fixture(t);
  const input = {
    title: "Atomic purchase",
    quantity: 2,
    purchaseDate: "2026-10-07",
    purchase: { amountCents: 8050 },
  };
  const invalid = [
    { title: "" },
    { quantity: 0 },
    { quantity: -1 },
    { quantity: null },
    { quantity: 1e10 },
    { purchaseDate: "" },
    { purchaseDate: "2026-02-30" },
    { purchase: null },
    { purchase: {} },
    { purchase: { amountCents: 0 } },
    { purchase: { amountCents: -1 } },
    { purchase: { amountCents: 10.5 } },
    { purchase: { amountCents: "8050" } },
    { purchase: { amountCents: 1e13 } },
    { vehicleId: "missing-vehicle" },
  ];
  for (const fields of invalid)
    assert.throws(() =>
      s.create("inventory", { ...input, ...fields }, randomUUID()),
    );
  s.db.exec(
    "CREATE TEMP TRIGGER fail_purchase BEFORE INSERT ON records WHEN NEW.kind='transactions' BEGIN SELECT RAISE(ABORT,'Simulated storage failure'); END;",
  );
  const key = randomUUID();
  assert.throws(
    () => s.create("inventory", input, key),
    /Simulated storage failure/,
  );
  assert.equal(s.list("inventory").length, 0);
  assert.equal(s.list("transactions").length, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);
  s.db.exec("DROP TRIGGER fail_purchase");
  const item = s.create("inventory", input, key);
  assert.equal(item.quantity, 2);
  assert.equal(item.unitCostCents, 4025);
  assert.equal(s.list("transactions").length, 1);
});

test("purchase, separate rotor locations, exact money, atomic idempotent completion and correction", (t) => {
  const s = fixture(t);
  const i = create(s, "inventory", {
    title: "Test rotors",
    brand: "Test brand",
    partNumber: "TEST-01",
    unitCostCents: 4599,
  });
  const key = randomUUID();
  const purchase = {
    title: "Test purchase",
    date: "2026-10-07",
    amountCents: 9198,
    itemId: i.id,
    quantity: 2,
    vehicleId: "sample-prius",
  };
  const tx = s.create("transactions", purchase, key);
  assert.equal(s.create("transactions", purchase, key).id, tx.id);
  assert.equal(s.get(i.id).quantity, 2);
  const tool = create(s, "inventory", {
    title: "Test torque wrench",
    type: "Tool",
    quantity: 1,
  });
  let j = create(s, "jobs", {
    title: "Test front rotor replacement",
    vehicleId: "sample-prius",
    steps: [{ text: "Test step", done: true }],
    lessons: "Test learning note",
    links: ["https://example.org/reference"],
    usage: [
      {
        itemId: i.id,
        quantity: 1,
        componentId: "sample-prius:rotor-fl",
        costCents: 4599,
      },
      {
        itemId: i.id,
        quantity: 1,
        componentId: "sample-prius:rotor-fr",
        costCents: 4599,
      },
      { itemId: tool.id, quantity: 1 },
    ],
    componentIds: ["sample-prius:rotor-fl", "sample-prius:rotor-fr"],
  });
  j = s.complete(j.id, {
    version: j.version,
    date: "2026-10-07",
    mileage: 120000,
  });
  s.complete(j.id, { version: 1 });
  assert.equal(s.get(i.id).quantity, 0);
  assert.equal(s.get(tool.id).quantity, 1);
  assert.equal(s.list("transactions").length, 1);
  for (const key of ["fl", "fr"]) {
    const c = s.get("sample-prius:rotor-" + key);
    assert.equal(c.partNumber, "TEST-01");
    assert.equal(c.partOrigin, "Replacement");
    assert.equal(
      s.events(c.id).find((e) => e.type === "Installed").data.before.partOrigin,
      "Factory stock (default)",
    );
    assert.equal(c.currentJobId, j.id);
    assert.equal(c.installationMileage, 120000);
    assert.equal(
      s.events(c.id).filter((e) => e.type === "Installed").length,
      1,
    );
  }
  assert.equal(s.get("sample-prius:rotor-rl").currentItemId, "");
  assert.equal(s.get("sample-prius").mileage, 120000);
  const repeated = s.repeat(j.id, randomUUID());
  assert.deepEqual(repeated.steps, [{ text: "Test step", done: false }]);
  assert.deepEqual(repeated.usage, []);
  assert.equal(repeated.actualCostCents, null);
  assert.equal(repeated.completionDate, "");
  assert.equal(repeated.repeatOf, j.id);
  assert.equal(s.get(j.id).lessons, "Test learning note");
  s.reopen(j.id, "Correct test entry");
  assert.equal(s.get(i.id).quantity, 2);
  assert.equal(s.get("sample-prius:rotor-fl").currentItemId, "");
  assert.equal(
    s.get("sample-prius:rotor-fl").partOrigin,
    "Factory stock (default)",
  );
  assert.equal(s.events("sample-prius:rotor-fl").length, 2);
  const fresh = s.get(j.id);
  s.complete(j.id, { version: fresh.version });
  assert.equal(s.get(i.id).quantity, 0);
  assert.equal(
    s.events("sample-prius:rotor-fl").filter((e) => e.type === "Installed")
      .length,
    2,
  );
});
test("insufficient stock and invalid dates rollback all side effects", (t) => {
  const s = fixture(t);
  const a = create(s, "inventory", { title: "A", quantity: 1 }),
    b = create(s, "inventory", { title: "B" });
  const j = create(s, "jobs", {
    title: "Atomic",
    vehicleId: "sample-prius",
    usage: [
      { itemId: a.id, quantity: 1 },
      { itemId: b.id, quantity: 1 },
    ],
  });
  assert.throws(
    () => s.complete(j.id, { version: j.version }),
    /Insufficient stock/,
  );
  assert.equal(s.get(a.id).quantity, 1);
  assert.equal(s.events(a.id).filter((e) => e.type === "Job usage").length, 0);
  const j2 = create(s, "jobs", {
    title: "Bad date",
    vehicleId: "sample-prius",
    usage: [{ itemId: a.id, quantity: 1 }],
  });
  assert.throws(() => s.complete(j2.id, { version: j2.version, date: "bad" }));
  assert.equal(s.get(a.id).quantity, 1);
  assert.equal(s.get(j2.id).status, "Planned");
});
test("optimistic concurrency, correct vehicle references, and later-install correction guards", (t) => {
  const s = fixture(t),
    i = create(s, "inventory", { title: "Part", quantity: 3 });
  const j = create(s, "jobs", {
    title: "First",
    vehicleId: "sample-prius",
    usage: [{ itemId: i.id, quantity: 1, componentId: "sample-prius:rotor-fl" }],
  });
  s.complete(j.id, { version: j.version });
  const j2 = create(s, "jobs", {
    title: "Second",
    vehicleId: "sample-prius",
    usage: j.usage,
  });
  s.complete(j2.id, { version: j2.version });
  assert.throws(() => s.reopen(j.id, "Old correction"), /changed after/);
  const v = s.get("sample-prius");
  s.update(v.id, { ...v, notes: "Changed" });
  assert.throws(() => s.update(v.id, v), /changed/);
  const v2 = create(s, "vehicles", { title: "Generic future car" });
  assert.throws(
    () =>
      create(s, "jobs", {
        title: "Wrong car",
        vehicleId: v2.id,
        componentIds: ["sample-prius:rotor-fl"],
      }),
    /selected vehicle/,
  );
});
test("date OR mileage maintenance and monthly roll-forward", (t) => {
  const s = fixture(t);
  const m = create(s, "maintenance", {
    title: "Test reminder",
    vehicleId: "sample-prius",
    dueDate: "2026-10-10",
    dueMileage: 100,
    intervalMonths: 1,
    intervalMiles: 50,
  });
  assert.equal(dueStatus(m, { mileage: 100 }, "2026-10-01"), "Due");
  assert.equal(dueStatus(m, { mileage: 99 }, "2026-10-11"), "Overdue");
  assert.equal(
    dueStatus(m, { mileage: null }, "2026-10-01"),
    "Mileage unknown",
  );
  assert.equal(dueStatus(m, { mileage: 99 }, "2026-10-01"), "Upcoming");
  const j = create(s, "jobs", {
    title: "Maintenance",
    vehicleId: "sample-prius",
  });
  s.complete(j.id, {
    version: j.version,
    date: "2027-01-31",
    mileage: 100,
    maintenanceIds: [m.id],
  });
  assert.equal(s.get(m.id).dueDate, "2027-02-28");
  assert.equal(s.get(m.id).dueMileage, 150);
  s.reopen(j.id, "Correction");
  assert.equal(s.get(m.id).dueMileage, 100);
});
test("transaction corrections retain audit history and restore stock without deleting spending records", (t) => {
  const s = fixture(t),
    i = create(s, "inventory", { title: "Part" });
  const tx = create(s, "transactions", {
    title: "Purchase",
    amountCents: 12345,
    date: "2026-10-07",
    itemId: i.id,
    quantity: 2,
  });
  s.reverseTransaction(tx.id, "Wrong entry", randomUUID());
  assert.equal(s.get(i.id).quantity, 0);
  assert.equal(s.state().transactions[0].reversed, true);
  assert.equal(s.events(tx.id).length, 2);
  assert.throws(
    () => s.reverseTransaction(tx.id, "Again", randomUUID()),
    /Already reversed/,
  );
});
test("plans convert with notes and links; jobs remain separate; state survives reopen", (t) => {
  const s = fixture(t);
  const p = create(s, "plans", {
    title: "Future car",
    notes: "Preserve this idea",
    links: ["https://example.org/car"],
  });
  const v = s.convert(p.id, randomUUID());
  assert.equal(v.notes, p.notes);
  assert.deepEqual(v.links, p.links);
  assert.equal(s.convert(p.id, randomUUID()).id, v.id);
  assert.equal(s.list("jobs").length, 0);
  s.close();
  const again = new Store(s.dir);
  assert.equal(again.get(v.id).notes, p.notes);
  again.close();
});
test("seven bounded snapshots include photos and restore consistent data", (t) => {
  const s = fixture(t);
  const uploads = path.join(s.dir, "uploads");
  mkdirSync(uploads);
  writeFileSync(path.join(uploads, "test.webp"), "test photo");
  for (let i = 0; i < 10; i++) backup(s, { force: true });
  assert.equal(backupStatus(s.dir).length, 7);
  assert.equal(readdirSync(path.join(s.dir, "backups")).length, 7);
  const latest = backupStatus(s.dir).sort((a, b) =>
    b.at.localeCompare(a.at),
  )[0];
  assert.equal(
    readFileSync(
      path.join(s.dir, "backups", latest.name, "uploads", "test.webp"),
      "utf8",
    ),
    "test photo",
  );
  const snapshot = new Store(path.join(s.dir, "backups", latest.name));
  assert.equal(snapshot.list("vehicles")[0].title, "2013 Toyota Prius");
  snapshot.close();
  assert.equal(backup(s), null);
});
test("password hash accepts short passwords; plaintext not stored; reset invalidates sessions", (t) => {
  const s = fixture(t);
  setPassword(s, "x");
  const owner = s.db.prepare("SELECT hash FROM owner").get();
  assert.ok(checkPassword("x", owner.hash));
  assert.ok(!checkPassword("wrong", owner.hash));
  assert.ok(!owner.hash.includes(":x"));
  s.db
    .prepare("INSERT INTO sessions VALUES(?,?,?)")
    .run("test", "csrf", Date.now() + 1000);
  setPassword(s, "y");
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM sessions").get().n, 0);
});
test("jobs use partial units of supplies and leave tools out of the cost", (t) => {
  const s = fixture(t);
  const wd40 = create(s, "inventory", {
    title: "WD-40",
    type: "Supply",
    quantity: 1,
    unit: "can",
    unitCostCents: 800,
  });
  const wrench = create(s, "inventory", { title: "Wrench", type: "Tool" });
  const use = (title, quantity) => {
    const j = create(s, "jobs", {
      title,
      vehicleId: "sample-prius",
      usage: [
        { itemId: wd40.id, quantity, costCents: Math.round(800 * quantity) },
        { itemId: wrench.id, quantity: 1 },
      ],
    });
    return s.complete(j.id, { version: j.version });
  };
  const first = use("Free a stuck bolt", 0.1);
  assert.equal(first.actualCostCents, 80);
  use("Lubricate hinges", 0.2);
  // Fractions are kept to four places, so 1 - 0.1 - 0.2 is exactly 0.7.
  assert.equal(s.get(wd40.id).quantity, 0.7);
  assert.equal(s.get(wrench.id).quantity, 0);
  assert.throws(() => use("Too much", 0.75), /Insufficient stock/);
  assert.throws(
    () =>
      create(s, "jobs", {
        title: "Nothing used",
        vehicleId: "sample-prius",
        usage: [{ itemId: wd40.id, quantity: 0.00001 }],
      }),
    /0\.0001/,
  );
});
test("a posted transaction can change only its spending type", (t) => {
  const s = fixture(t);
  const tx = create(s, "transactions", {
    title: "Floor jack",
    date: "2026-10-16",
    amountCents: 9000,
  });
  assert.equal(tx.spendKind, "");
  const tools = s.classifyTransaction(tx.id, "Tools");
  assert.equal(tools.spendKind, "Tools");
  assert.equal(tools.amountCents, 9000);
  assert.deepEqual(
    s.events(tx.id).find((e) => e.type === "Spending type changed").data,
    { before: "", after: "Tools" },
  );
  assert.throws(() => s.classifyTransaction(tx.id, "Ownership"));
  assert.throws(
    () => s.update(tx.id, { ...tools, amountCents: 1 }),
    /immutable/,
  );
  const job = create(s, "jobs", {
    title: "Quoted",
    vehicleId: "sample-prius",
    shopQuoteCents: 25000,
    shopQuoteSource: "Corner shop",
  });
  const done = s.complete(job.id, { version: job.version });
  // A quote can still be added or corrected after completion.
  const requoted = s.update(job.id, { ...done, shopQuoteCents: 27500 });
  assert.equal(requoted.shopQuoteCents, 27500);
});
test("completed jobs save edits without a reason and re-post their effects", (t) => {
  const s = fixture(t);
  const wd40 = create(s, "inventory", {
    title: "WD-40",
    type: "Supply",
    quantity: 1,
    unitCostCents: 800,
  });
  const rotor = create(s, "inventory", {
    title: "Rotor",
    type: "Part",
    quantity: 1,
    partNumber: "ROTOR-1",
  });
  const m = create(s, "maintenance", {
    title: "Brake check",
    vehicleId: "sample-prius",
    intervalMiles: 5000,
  });
  const j = create(s, "jobs", {
    title: "Brakes",
    vehicleId: "sample-prius",
    usage: [{ itemId: wd40.id, quantity: 0.25, costCents: 200 }],
  });
  const done = s.complete(j.id, {
    version: j.version,
    date: "2026-10-10",
    mileage: 100000,
    maintenanceIds: [m.id],
  });
  assert.equal(s.get(wd40.id).quantity, 0.75);
  assert.equal(s.get(m.id).dueMileage, 105000);

  // Notes alone are a plain edit.
  const noted = s.update(j.id, { ...done, notes: "Squeal gone" });
  assert.equal(noted.status, "Completed");
  assert.equal(noted.version, done.version + 1);

  const edited = s.update(j.id, {
    ...noted,
    completionMileage: 100100,
    usage: [
      { itemId: wd40.id, quantity: 0.1, costCents: 80 },
      { itemId: rotor.id, quantity: 1, componentId: "sample-prius:rotor-fl" },
    ],
  });
  assert.equal(edited.status, "Completed");
  assert.equal(edited.completionDate, "2026-10-10");
  assert.equal(edited.notes, "Squeal gone");
  // The old cost followed the old usage, so it is recalculated.
  assert.equal(edited.actualCostCents, null);
  assert.equal(s.get(wd40.id).quantity, 0.9);
  assert.equal(s.get(rotor.id).quantity, 0);
  assert.equal(s.get("sample-prius:rotor-fl").partNumber, "ROTOR-1");
  assert.equal(s.get(m.id).dueMileage, 105100);
  assert.ok(
    s
      .events(j.id)
      .some(
        (e) =>
          e.type === "Reopened" && e.data.reason === "Edited after completion",
      ),
  );

  // A failed re-post leaves the completed job and its effects untouched.
  assert.throws(
    () =>
      s.update(j.id, {
        ...edited,
        usage: [{ itemId: wd40.id, quantity: 5 }],
      }),
    /Insufficient stock/,
  );
  assert.equal(s.get(j.id).version, edited.version);
  assert.equal(s.get(wd40.id).quantity, 0.9);
  // Another status in the edit form undoes the completion with no reason.
  const moved = s.update(j.id, {
    ...edited,
    status: "In Progress",
    notes: "Needs another look",
  });
  assert.equal(moved.status, "In Progress");
  assert.equal(moved.notes, "Needs another look");
  assert.equal(moved.completionDate, "");
  assert.equal(moved.completionMileage, null);
  assert.equal(s.get(wd40.id).quantity, 1);
  assert.equal(s.get(rotor.id).quantity, 1);
  assert.notEqual(s.get("sample-prius:rotor-fl").partNumber, "ROTOR-1");
  assert.equal(s.get(m.id).dueMileage, null);
  assert.ok(
    s
      .events(j.id)
      .some(
        (e) =>
          e.type === "Reopened" &&
          e.data.reason === "Status changed to In Progress in the edit form",
      ),
  );
  const again = s.complete(j.id, { version: moved.version, mileage: 100200 });
  const cancelled = s.update(j.id, { ...again, status: "Cancelled" });
  assert.equal(cancelled.status, "Cancelled");
  assert.equal(s.get(wd40.id).quantity, 1);
});
test("a hand-entered actual allocation survives completion changes", (t) => {
  const s = fixture(t);
  const pads = create(s, "inventory", {
    title: "Pads",
    type: "Part",
    quantity: 2,
    unitCostCents: 4000,
  });
  const usage = [{ itemId: pads.id, quantity: 1, costCents: 4000 }];
  const j = create(s, "jobs", {
    title: "Pads",
    vehicleId: "sample-prius",
    usage,
  });
  let done = s.complete(j.id, { version: j.version });
  assert.equal(done.actualCostCents, 4000);
  assert.equal(done.actualCostManual, false);
  // Changing only the cost on a completed job is a plain edit.
  done = s.update(j.id, {
    ...done,
    actualCostCents: 3500,
    actualCostManual: true,
  });
  assert.equal(done.status, "Completed");
  assert.equal(s.get(pads.id).quantity, 1);
  assert.ok(!s.events(j.id).some((e) => e.type === "Reopened"));
  // Editing usage re-posts the completion but keeps the typed cost.
  done = s.update(j.id, {
    ...done,
    usage: [{ ...usage[0], quantity: 2, costCents: 8000 }],
  });
  assert.equal(done.actualCostCents, 3500);
  assert.equal(s.get(pads.id).quantity, 0);
  // Moving the job back to In Progress keeps it too.
  const open = s.update(j.id, { ...done, status: "In Progress" });
  assert.equal(open.actualCostCents, 3500);
  // Clearing it returns to the calculated amount on completion.
  const cleared = s.update(j.id, {
    ...open,
    actualCostCents: null,
    actualCostManual: false,
  });
  assert.equal(
    s.complete(j.id, { version: cleared.version }).actualCostCents,
    8000,
  );
});
test("correcting a part's count in the edit form logs the change", (t) => {
  const s = fixture(t);
  const pads = create(s, "inventory", {
    title: "Brake pads",
    type: "Part",
    quantity: 1,
    unitCostCents: 6000,
  });
  const fixed = s.update(pads.id, {
    ...pads,
    quantity: 2,
    unitCostCents: 3000,
  });
  assert.equal(fixed.quantity, 2);
  assert.deepEqual(
    s.events(pads.id).find((e) => e.type === "Stock adjustment").data,
    { quantity: 1, reason: "Count corrected in the edit form" },
  );
  assert.throws(() => s.update(pads.id, { ...fixed, quantity: -1 }));
});
