import test from "node:test";
import assert from "node:assert/strict";
import { jobsCsv } from "../src/jobsCsv.ts";

function readCsv(csv) {
  const width = csv.slice(1).split("\r\n")[0].split(",").length;
  const cells = [...csv.matchAll(/"((?:[^"]|"")*)"/g)].map((m) =>
    m[1].replaceAll('""', '"'),
  );
  assert.equal(cells.length % width, 0);
  const headers = cells.splice(0, width);
  const rows = [];
  while (cells.length)
    rows.push(Object.fromEntries(headers.map((h) => [h, cells.shift()])));
  return { headers, rows };
}

const state = {
  vehicles: [{ id: "car", title: "Blue Prius" }],
  components: [{ id: "rotor", title: "Front left brake rotor" }],
  inventory: [
    { id: "pads", title: "Brake pads", type: "Part", unit: "set" },
    { id: "spray", title: "Brake cleaner", type: "Supply", unit: "can" },
    { id: "jack", title: "Floor jack", type: "Tool", unit: "each" },
  ],
  transactions: [
    { jobId: "brakes", direction: "Expense", amountCents: 500 },
    { jobId: "brakes", direction: "Refund", amountCents: 100 },
    { jobId: "brakes", direction: "Expense", amountCents: 900, reversed: true },
    {
      jobId: "brakes",
      itemId: "pads",
      direction: "Expense",
      amountCents: 4200,
    },
    { jobId: "other", direction: "Expense", amountCents: 999 },
  ],
};

test("jobs CSV preserves job details, multiline text, names and USD job costs", () => {
  const csv = jobsCsv(
    [
      {
        id: "brakes",
        title: 'Brakes, "front" — café',
        vehicleId: "car",
        category: "Brakes",
        status: "Completed",
        priority: "High",
        description: "Inspect, then replace\r\nTest drive",
        plannedDate: "2026-10-01",
        plannedMileage: 189000,
        startDate: "2026-10-02",
        completionDate: "2026-10-03",
        completionMileage: 189100,
        minutes: 90,
        estimatedCostCents: 5000,
        shopQuoteCents: 30000,
        shopQuoteSource: "Local shop",
        steps: [
          { text: "Inspect pads", done: true },
          { text: "Recheck", done: false },
        ],
        componentIds: ["rotor"],
        usage: [
          {
            itemId: "pads",
            quantity: 1,
            componentId: "rotor",
            costCents: 4000,
          },
          { itemId: "spray", quantity: 0.25, costCents: 201 },
          { itemId: "jack", quantity: 1, costCents: 9000 },
        ],
        notes: 'Smooth stop, no "squeak"\nChecked twice.',
        lessons: "Use a torque wrench.",
        links: ["https://example.com/manual", "https://example.com/torque"],
      },
    ],
    state,
  );
  assert.ok(csv.startsWith("\ufeff"));
  assert.ok(csv.endsWith("\r\n"));
  assert.ok(csv.includes('"Brakes, ""front"" — café"'));
  const { rows } = readCsv(csv);
  assert.deepEqual(rows, [
    {
      "Job ID": "brakes",
      Title: 'Brakes, "front" — café',
      Vehicle: "Blue Prius",
      Category: "Brakes",
      Status: "Completed",
      Priority: "High",
      Description: "Inspect, then replace\r\nTest drive",
      "Planned date": "2026-10-01",
      "Planned mileage (mi)": "189000",
      "Started date": "2026-10-02",
      "Completion date": "2026-10-03",
      "Completion mileage (mi)": "189100",
      "Time spent (minutes)": "90",
      "Estimated allocation (USD)": "50",
      "Actual allocation (USD)": "42.01",
      "Allocation source": "Calculated from parts & supplies",
      "Job fees (USD)": "4",
      "Your cost (USD)": "46.01",
      "Items without cost": "0",
      "Shop price (USD)": "300",
      "Shop price source": "Local shop",
      "Saved (USD)": "253.99",
      Checklist: "[x] Inspect pads\n[ ] Recheck",
      Components: "Front left brake rotor",
      "Parts & supplies used":
        "Brake pads (1 set) → Front left brake rotor\nBrake cleaner (0.25 can)",
      "Tools used": "Floor jack (1 each)",
      "Notes & findings": 'Smooth stop, no "squeak"\nChecked twice.',
      "Lessons for next time": "Use a torque wrench.",
      "Reference links":
        "https://example.com/manual\nhttps://example.com/torque",
    },
  ]);
});

test("CSV keeps selected row order, blank optional fields, zeroes and manual allocations", () => {
  const { rows } = readCsv(
    jobsCsv(
      [
        {
          id: "manual",
          title: "Manual",
          actualCostManual: true,
          actualCostCents: 2500,
          shopQuoteCents: 0,
          completionMileage: 0,
          minutes: 0,
        },
        {
          id: "unknown",
          title: "Unknown",
          vehicleId: "missing-car",
          componentIds: ["missing-component"],
          usage: [{ itemId: "missing-item", quantity: 0.5 }],
        },
      ],
      state,
    ),
  );
  assert.deepEqual(
    rows.map((r) => r.Title),
    ["Manual", "Unknown"],
  );
  assert.equal(rows[0]["Actual allocation (USD)"], "25");
  assert.equal(rows[0]["Allocation source"], "Entered by hand");
  assert.equal(rows[0]["Shop price (USD)"], "0");
  assert.equal(rows[0]["Saved (USD)"], "-25");
  assert.equal(rows[0]["Completion mileage (mi)"], "0");
  assert.equal(rows[0]["Time spent (minutes)"], "0");
  assert.equal(rows[1]["Completion mileage (mi)"], "");
  assert.equal(rows[1]["Shop price (USD)"], "");
  assert.equal(rows[1]["Saved (USD)"], "");
  assert.equal(rows[1]["Items without cost"], "1");
  assert.equal(rows[1].Vehicle, "missing-car");
  assert.equal(rows[1].Components, "missing-component");
  assert.equal(rows[1]["Parts & supplies used"], "missing-item (0.5 each)");
});

test("CSV treats formula-like user text as literal spreadsheet text", () => {
  for (const title of [
    "=1+1",
    "+SUM(1,2)",
    "-1+1",
    "@SUM(1,2)",
    "  =1+1",
    "\t=1+1",
    "\rtext",
    "\ntext",
  ]) {
    const { rows } = readCsv(jobsCsv([{ id: "formula", title }], state));
    assert.equal(rows[0].Title, "'" + title);
  }
});

test("an empty selection produces only the CSV header", () => {
  const { headers, rows } = readCsv(jobsCsv([], state));
  assert.ok(headers.includes("Title"));
  assert.ok(headers.includes("Notes & findings"));
  assert.equal(new Set(headers).size, headers.length);
  assert.deepEqual(rows, []);
});
