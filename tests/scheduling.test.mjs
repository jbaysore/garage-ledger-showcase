import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Store } from "../server/db.mjs";
import {
  dayOf,
  estimator,
  placeItems,
  timelineItems,
} from "../shared/timeline.mjs";
import {
  inPlanningRange,
  maintenanceCounts,
  nextThresholds,
  odometerContext,
  planningEntries,
  scheduleStatus,
} from "../shared/scheduling.mjs";

const today = "2026-10-20";
const vehicle = { id: "car", mileage: 100000, odometerReadings: [] };
const create = (store, kind, data) => store.create(kind, data, randomUUID());
function fixture(context) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "garage-scheduling-"));
  const store = new Store(directory);
  context.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return store;
}
function recurringJob(store, overrides = {}) {
  return create(store, "jobs", {
    title: "Oil service",
    vehicleId: "sample-prius",
    plannedDate: "2026-10-01",
    plannedMileage: 100000,
    recurrence: { intervalMonths: 6, intervalMiles: 5000 },
    ...overrides,
  });
}

test("job urgency uses actual thresholds, inclusive notice windows and either threshold", () => {
  for (const [date, mileage, expected] of [
    ["2026-10-19", null, "Overdue"],
    [today, null, "Due"],
    ["2026-11-19", null, "Due soon"],
    ["2026-11-20", null, "Upcoming"],
    ["", 99999, "Overdue"],
    ["", 100000, "Due"],
    ["", 101000, "Due soon"],
    ["", 101001, "Upcoming"],
    ["2027-01-01", 99000, "Overdue"],
    [today, 110000, "Due"],
    ["", null, "Needs information"],
  ])
    assert.equal(scheduleStatus(date, mileage, vehicle, today), expected);
  assert.equal(
    scheduleStatus("2027-01-01", 120000, { mileage: null }, today),
    "Needs information",
  );
  assert.equal(scheduleStatus(today, 120000, { mileage: null }, today), "Due");
});

test("planning combines explicit links, isolates vehicles, orders urgency and never derives due from forecasts", () => {
  const car = {
    ...vehicle,
    odometerReadings: [
      { date: "2026-01-01", mileage: 90000 },
      { date: "2026-01-11", mileage: 91000 },
    ],
  };
  const state = {
    jobs: [
      {
        id: "linked",
        title: "Linked service",
        kind: "jobs",
        vehicleId: "car",
        status: "In Progress",
        startDate: "2026-01-01",
        plannedDate: "2027-01-01",
        plannedMileage: 110000,
        maintenanceId: "reminder",
      },
      {
        id: "due",
        title: "Due today",
        vehicleId: "car",
        status: "Planned",
        plannedDate: today,
      },
      {
        id: "late",
        title: "Late",
        vehicleId: "car",
        status: "Planned",
        plannedMileage: 99000,
      },
      {
        id: "undated",
        title: "Unscheduled",
        vehicleId: "car",
        status: "Planned",
      },
      {
        id: "completed",
        title: "Old",
        vehicleId: "car",
        status: "Completed",
        plannedDate: today,
      },
      {
        id: "cancelled",
        title: "Cancelled",
        vehicleId: "car",
        status: "Cancelled",
        plannedDate: today,
      },
      {
        id: "other",
        title: "Other car",
        vehicleId: "other",
        status: "Planned",
        plannedDate: today,
      },
    ],
    maintenance: [
      {
        id: "reminder",
        title: "Shared reminder",
        vehicleId: "car",
        dueDate: "2027-01-01",
      },
      {
        id: "unlinked",
        title: "Linked service",
        vehicleId: "car",
        dueDate: "2026-10-30",
      },
    ],
  };
  const entries = planningEntries(state, car, today);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["late", "due", "unlinked", "linked", "undated"],
  );
  assert.equal(
    entries.find((entry) => entry.id === "linked").urgency,
    "Upcoming",
  );
  assert.equal(
    entries.find((entry) => entry.id === "linked").date,
    "2027-01-01",
  );
  assert.deepEqual(maintenanceCounts(state, car, today), {
    due: 2,
    soon: 1,
    unknown: 1,
  });
  assert.deepEqual(planningEntries(state, undefined, today), []);
  const planning = planningEntries(state, car, today).find(
    (entry) => entry.id === "linked",
  );
  const estimate = estimator(timelineItems(state, car));
  assert.equal(
    placeItems([planning], "both", estimate).placed[0].estimated,
    true,
  );
  assert.equal(
    placeItems(
      timelineItems(state, car).filter((entry) => entry.id === "linked"),
      "both",
      estimate,
    ).placed[0].x,
    dayOf("2026-01-01"),
  );
});

test("planning ranges retain due work and separate entries that cannot be assessed", () => {
  const state = {
    jobs: [
      {
        id: "due",
        title: "Due",
        vehicleId: "car",
        status: "Planned",
        plannedDate: "2020-01-01",
      },
      {
        id: "edge",
        title: "Boundary",
        vehicleId: "car",
        status: "Planned",
        plannedMileage: 101000,
      },
      {
        id: "later",
        title: "Later",
        vehicleId: "car",
        status: "Planned",
        plannedMileage: 110000,
      },
      { id: "missing", title: "Missing", vehicleId: "car", status: "Planned" },
    ],
  };
  const entries = planningEntries(state, vehicle, today);
  const miles = inPlanningRange(entries, "1000miles", vehicle, today);
  assert.deepEqual(
    miles.map((entry) => entry.id),
    ["due", "edge", "missing"],
  );
  assert.equal(miles.at(-1).rangeUnknown, true);
  const dates = inPlanningRange(entries, "30days", vehicle, today);
  assert.equal(dates.find((entry) => entry.id === "edge").rangeUnknown, true);
  assert.equal(inPlanningRange(entries, "all", vehicle, today).length, 4);
  assert.ok(
    inPlanningRange(entries, "1000miles", { mileage: null }, today).find(
      (entry) => entry.id === "edge",
    ).rangeUnknown,
  );
});

test("freshness uses dated observations matching the current odometer and ignores future or planned values", () => {
  const car = {
    ...vehicle,
    odometerReadings: [
      { date: "2026-09-19", mileage: 100000 },
      { date: "2026-10-21", mileage: 100000 },
      { date: today, mileage: 99000 },
    ],
  };
  assert.deepEqual(odometerContext({}, car, today), {
    date: "2026-09-19",
    stale: true,
  });
  const jobs = [
    {
      vehicleId: "car",
      status: "Completed",
      completionDate: "2026-09-20",
      completionMileage: 100000,
    },
  ];
  assert.deepEqual(odometerContext({ jobs }, car, today), {
    date: "2026-09-20",
    stale: false,
  });
  assert.deepEqual(
    odometerContext(
      {
        jobs: [{ ...jobs[0], completionMileage: null, plannedMileage: 100000 }],
      },
      vehicle,
      today,
    ),
    { date: null, stale: false },
  );
  assert.deepEqual(odometerContext({}, { ...vehicle, mileage: null }, today), {
    date: null,
    stale: false,
  });
});

test("recurrence derives month-end and mileage thresholds from actual completion", () => {
  assert.deepEqual(
    nextThresholds(
      { intervalMonths: 1, intervalMiles: 5000 },
      "2027-01-31",
      120200,
    ),
    { dueDate: "2027-02-28", dueMileage: 125200 },
  );
  assert.equal(
    nextThresholds({ intervalMonths: 1 }, "2028-01-31", null).dueDate,
    "2028-02-29",
  );
  assert.deepEqual(nextThresholds({ intervalMiles: 5000 }, today, null), {
    dueDate: "",
    dueMileage: null,
  });
});

test("completed jobs with missing actual observations cannot establish a mileage forecast", () => {
  const state = {
    jobs: [
      {
        id: "old",
        title: "Old service",
        vehicleId: "car",
        status: "Completed",
        plannedDate: "2026-01-01",
        plannedMileage: 90000,
        completionDate: today,
        completionMileage: null,
      },
    ],
  };
  const car = {
    ...vehicle,
    odometerReadings: [{ date: today, mileage: 100000 }],
  };
  assert.equal(estimator(timelineItems(state, car)), null);
});

test("recurring schedules and retry protection survive restart", (context) => {
  const store = fixture(context);
  const job = recurringJob(store, {
    recurrence: { intervalMonths: 1, intervalMiles: null },
  });
  const completion = {
    version: job.version,
    date: "2027-01-31",
    createNextJob: true,
  };
  store.complete(job.id, completion);
  const reopened = new Store(store.dir);
  try {
    reopened.complete(job.id, completion);
    assert.equal(
      reopened.list("jobs").filter((entry) => entry.repeatOf === job.id).length,
      1,
    );
    assert.equal(reopened.get(job.maintenanceId).dueDate, "2027-02-28");
  } finally {
    reopened.close();
  }
});

test("linked schedules synchronize both ways, reject stale edits and preserve reminders after cancellation or deletion", (context) => {
  const store = fixture(context);
  let job = recurringJob(store);
  let reminder = store.get(job.maintenanceId);
  assert.equal(reminder.dueDate, job.plannedDate);
  reminder = store.update(reminder.id, {
    ...reminder,
    dueDate: "2026-12-01",
    intervalMiles: 6000,
  });
  assert.equal(store.get(job.id).plannedDate, "2026-12-01");
  assert.throws(() => store.update(job.id, job), /changed/);
  job = store.get(job.id);
  job = store.update(job.id, {
    ...job,
    plannedMileage: 101000,
    recurrence: { intervalMonths: 3, intervalMiles: 7000 },
  });
  reminder = store.get(reminder.id);
  assert.equal(reminder.dueMileage, 101000);
  assert.equal(reminder.intervalMonths, 3);
  assert.throws(
    () => recurringJob(store, { maintenanceId: reminder.id }),
    /active job/,
  );
  store.update(job.id, { ...job, status: "Cancelled" });
  assert.equal(
    planningEntries(store.state(), store.get("sample-prius"), today)[0].source,
    "maintenance",
  );
  const replacement = recurringJob(store, { maintenanceId: reminder.id });
  store.deleteJob(replacement.id, replacement.version);
  assert.equal(store.get(reminder.id).dueDate, replacement.plannedDate);
});

test("recurring completion makes one clean next job, advances its reminder and retries without duplicates", (context) => {
  const store = fixture(context);
  const supply = create(store, "inventory", {
    title: "Oil",
    quantity: 2,
    unitCostCents: 100,
  });
  const job = recurringJob(store, {
    steps: [{ text: "Drain oil", done: true }],
    usage: [{ itemId: supply.id, quantity: 1 }],
    notes: "Findings",
    lessons: "Old lesson",
    shopQuoteCents: 20000,
    links: ["https://example.com/service"],
  });
  const input = {
    version: job.version,
    date: "2026-10-20",
    mileage: 100200,
    createNextJob: true,
  };
  const done = store.complete(job.id, input);
  assert.equal(store.complete(job.id, input).id, done.id);
  const next = store.list("jobs").filter((entry) => entry.repeatOf === job.id);
  assert.equal(next.length, 1);
  assert.equal(next[0].plannedDate, "2027-04-20");
  assert.equal(next[0].plannedMileage, 105200);
  assert.equal(next[0].maintenanceId, job.maintenanceId);
  assert.equal(next[0].steps[0].done, false);
  assert.deepEqual(next[0].links, job.links);
  for (const field of ["notes", "lessons", "completionDate", "startDate"])
    assert.equal(next[0][field], "");
  assert.deepEqual(next[0].usage, []);
  assert.equal(next[0].actualCostCents, null);
  assert.equal(next[0].shopQuoteCents, null);
  assert.equal(store.get(supply.id).quantity, 1);
  assert.equal(
    planningEntries(store.state(), store.get("sample-prius"), today).length,
    1,
  );
  assert.equal(
    store.events(job.id).find((event) => event.type === "Completed").data
      .nextJob.id,
    next[0].id,
  );
});

test("declining the next job keeps the advanced reminder visible and legacy callers create no job", (context) => {
  const store = fixture(context);
  const job = recurringJob(store);
  store.complete(job.id, {
    version: job.version,
    date: today,
    mileage: 100200,
  });
  assert.equal(store.list("jobs").length, 1);
  const entries = planningEntries(
    store.state(),
    store.get("sample-prius"),
    today,
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source, "maintenance");
  assert.equal(entries[0].date, "2027-04-20");
});

test("missing mileage, invalid recurrence and failed next-job creation roll back every effect", (context) => {
  const store = fixture(context);
  const supply = create(store, "inventory", { title: "Fluid", quantity: 2 });
  const job = recurringJob(store, {
    usage: [{ itemId: supply.id, quantity: 1 }],
  });
  assert.throws(
    () =>
      store.complete(job.id, {
        version: job.version,
        date: today,
        createNextJob: false,
      }),
    /completion mileage/,
  );
  assert.equal(store.get(supply.id).quantity, 2);
  const insert = store.insert;
  store.insert = function (kind, input, ...rest) {
    if (kind === "jobs" && input.repeatOf) throw Error("Injected failure");
    return insert.call(this, kind, input, ...rest);
  };
  assert.throws(
    () =>
      store.complete(job.id, {
        version: job.version,
        date: today,
        mileage: 100200,
        createNextJob: true,
      }),
    /Injected failure/,
  );
  store.insert = insert;
  assert.equal(store.get(job.id).status, "Planned");
  assert.equal(store.get(job.maintenanceId).dueDate, "2026-10-01");
  assert.equal(store.get(supply.id).quantity, 2);
  assert.equal(store.list("jobs").length, 1);
  assert.throws(
    () =>
      recurringJob(store, {
        recurrence: { intervalMonths: 0, intervalMiles: 0 },
      }),
    /greater|small/,
  );
  assert.equal(store.list("maintenance").length, 1);
});

test("reopening removes an untouched generated occurrence and restores the shared schedule", (context) => {
  const store = fixture(context);
  const job = recurringJob(store);
  store.complete(job.id, {
    version: job.version,
    date: today,
    mileage: 100200,
    createNextJob: true,
  });
  const child = store.list("jobs").find((entry) => entry.repeatOf === job.id);
  const reopened = store.reopen(job.id, "Wrong completion");
  assert.equal(reopened.status, "In Progress");
  assert.throws(() => store.get(child.id), /not found/);
  assert.equal(store.get(job.maintenanceId).dueMileage, 100000);
  store.complete(job.id, {
    version: reopened.version,
    date: today,
    mileage: 100300,
    createNextJob: true,
  });
  assert.equal(
    store.list("jobs").filter((entry) => entry.repeatOf === job.id).length,
    1,
  );
});

test("completion corrections regenerate next thresholds and protect edited or started successors", (context) => {
  const store = fixture(context);
  const job = recurringJob(store);
  const done = store.complete(job.id, {
    version: job.version,
    date: today,
    mileage: 100200,
    createNextJob: true,
  });
  const corrected = store.update(done.id, {
    ...done,
    completionDate: "2026-10-21",
    completionMileage: 100300,
  });
  let child = store.list("jobs").find((entry) => entry.repeatOf === job.id);
  assert.equal(child.plannedDate, "2027-04-21");
  assert.equal(child.plannedMileage, 105300);
  child = store.update(child.id, {
    ...child,
    status: "In Progress",
    startDate: today,
  });
  assert.throws(
    () => store.reopen(job.id, "Correction"),
    /next recurring job changed/,
  );
  assert.throws(
    () =>
      store.update(corrected.id, { ...corrected, completionMileage: 100400 }),
    /next recurring job changed/,
  );
  assert.equal(store.get(job.id).completionMileage, 100300);
  assert.equal(store.get(child.id).status, "In Progress");
});

test("recurrence references belong to the vehicle and unrelated jobs cannot advance linked schedules", (context) => {
  const store = fixture(context);
  const job = recurringJob(store);
  const other = create(store, "vehicles", { title: "Other car" });
  assert.throws(
    () =>
      create(store, "jobs", {
        title: "Wrong car",
        vehicleId: other.id,
        maintenanceId: job.maintenanceId,
      }),
    /selected vehicle/,
  );
  const unrelated = create(store, "jobs", {
    title: "Other service",
    vehicleId: job.vehicleId,
  });
  assert.throws(
    () =>
      store.complete(unrelated.id, {
        version: unrelated.version,
        date: today,
        mileage: 100200,
        maintenanceIds: [job.maintenanceId],
      }),
    /linked job/,
  );
  assert.equal(store.get(job.maintenanceId).dueMileage, 100000);
});
