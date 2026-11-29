import test from "node:test";
import assert from "node:assert/strict";
import {
  dayOf,
  dateOf,
  timelineItems,
  estimator,
  placeItems,
  withReading,
} from "../shared/timeline.mjs";

const vehicle = {
  id: "car",
  title: "Test car",
  mileage: 102000,
  purchaseDate: "2026-01-01",
  registrationDate: "",
  saleDate: "",
  odometerReadings: [
    { date: "2026-01-01", mileage: 100000 },
    { date: "2026-01-11", mileage: 101000 },
  ],
};
const state = {
  jobs: [
    {
      id: "brakes",
      vehicleId: "car",
      title: "Test brakes",
      status: "Completed",
      completionDate: "2026-01-21",
      completionMileage: 102000,
      startDate: "2026-01-20",
    },
    {
      id: "wipers",
      vehicleId: "car",
      title: "Test wipers",
      status: "Planned",
      plannedMileage: 103000,
      completionMileage: null,
    },
    {
      id: "wash",
      vehicleId: "car",
      title: "Test wash",
      status: "Planned",
      completionMileage: null,
      plannedMileage: null,
    },
    { id: "other", vehicleId: "other-car", title: "Test elsewhere" },
  ],
  maintenance: [
    {
      id: "oil",
      vehicleId: "car",
      title: "Test oil",
      dueDate: "2026-12-01",
      dueMileage: 104000,
      dueStatus: "Upcoming",
    },
  ],
};

test("timeline items come from the car's jobs, ownership, reminders and readings", () => {
  const items = timelineItems(state, vehicle);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(items.length, 7);
  assert.equal(byId.other, undefined);
  assert.deepEqual(
    [byId.brakes.date, byId.brakes.mileage, byId.brakes.note],
    ["2026-01-21", 102000, "Completed"],
  );
  assert.deepEqual([byId.wipers.date, byId.wipers.mileage], [null, 103000]);
  assert.equal(byId.wipers.future, true);
  assert.equal(byId["car:purchaseDate"].title, "Purchased");
  assert.equal(byId["car:registrationDate"], undefined);
  assert.deepEqual([byId.oil.date, byId.oil.mileage], ["2026-12-01", 104000]);
  assert.equal(byId["car:reading:1"].index, 1);
  assert.deepEqual(timelineItems(state, undefined), []);
});

test("estimates interpolate between observations and extrapolate at the average pace", () => {
  const est = estimator(timelineItems(state, vehicle));
  // Readings and the completed job count; planned and reminder values do not.
  assert.equal(est.anchors.length, 3);
  assert.equal(est.milesPerDay, 100);
  assert.equal(est.milesAt(dayOf("2026-01-06")), 100500);
  assert.equal(est.milesAt(dayOf("2026-01-31")), 103000);
  assert.equal(dateOf(est.dayAt(101500)), "2026-01-16");
  assert.equal(dateOf(est.dayAt(103000)), "2026-01-31");
  assert.equal(est.milesAt(dayOf("2020-01-01")), 0);
});

test("estimates need two observations with the car being driven", () => {
  const one = { ...vehicle, odometerReadings: [vehicle.odometerReadings[0]] };
  assert.equal(estimator(timelineItems({}, one)), null);
  const flat = {
    ...vehicle,
    odometerReadings: [
      { date: "2026-01-01", mileage: 100000 },
      { date: "2026-02-01", mileage: 100000 },
    ],
  };
  assert.equal(estimator(timelineItems({}, flat)), null);
  // A reading lower than an earlier one is left out as a typo.
  const typo = {
    ...vehicle,
    odometerReadings: [
      { date: "2026-01-01", mileage: 100000 },
      { date: "2026-01-05", mileage: 10000 },
      { date: "2026-01-11", mileage: 101000 },
    ],
  };
  assert.equal(estimator(timelineItems({}, typo)).anchors.length, 2);
});

test("items are placed by date, mileage or both, estimating what is missing", () => {
  const items = timelineItems(state, vehicle);
  const est = estimator(items);
  const at = (axis, e = est) => {
    const { placed, unplaced } = placeItems(items, axis, e);
    return {
      placed: Object.fromEntries(placed.map((p) => [p.id, p])),
      unplaced: Object.fromEntries(unplaced.map((u) => [u.id, u.reason])),
    };
  };
  const byDate = at("date");
  assert.equal(byDate.placed.brakes.x, dayOf("2026-01-21"));
  assert.equal(byDate.placed.wipers.estimated, true);
  assert.equal(dateOf(byDate.placed.wipers.x), "2026-01-31");
  assert.equal(byDate.placed.oil.x, dayOf("2026-12-01"));
  assert.equal(byDate.unplaced.wash, "No date or mileage");
  const byMiles = at("mileage");
  assert.equal(byMiles.placed.wipers.x, 103000);
  assert.equal(byMiles.placed["car:purchaseDate"].x, 100000);
  assert.equal(byMiles.placed["car:purchaseDate"].estimated, true);
  // A reminder sits at whichever threshold comes first on the combined view.
  const both = at("both");
  assert.equal(dateOf(both.placed.oil.x), "2026-02-10");
  assert.equal(both.placed.oil.estimated, true);
  // Without an estimate, items missing the axis value are left unplaced.
  const none = at("mileage", null);
  assert.equal(none.unplaced["car:purchaseDate"], "No mileage");
  assert.equal(at("date", null).unplaced.wipers, "No date");
});

test("logging a reading keeps readings in order and raises the odometer only for the newest", () => {
  let v = withReading(vehicle, { date: "2026-02-01", mileage: 105000 });
  assert.equal(v.odometerReadings.length, 3);
  assert.equal(v.mileage, 105000);
  v = withReading(vehicle, { date: "2025-06-01", mileage: 90000 });
  assert.equal(v.odometerReadings[0].date, "2025-06-01");
  assert.equal(v.mileage, 102000);
  v = withReading(vehicle, { date: "2026-01-11", mileage: 101500 }, 1);
  assert.deepEqual(v.odometerReadings[1], {
    date: "2026-01-11",
    mileage: 101500,
  });
  assert.equal(v.mileage, 102000);
  v = withReading(vehicle, null, 0);
  assert.deepEqual(v.odometerReadings, [
    { date: "2026-01-11", mileage: 101000 },
  ]);
  assert.equal(v.mileage, 102000);
});
