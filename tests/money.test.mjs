import test from "node:test";
import assert from "node:assert/strict";
import { spendKind, jobCost, moneyOverview } from "../shared/money.mjs";

const state = {
  inventory: [
    { id: "pads", type: "Part", quantity: 1, unitCostCents: 4000 },
    { id: "wd40", type: "Supply", quantity: 0.75, unitCostCents: 800 },
    { id: "jack", type: "Tool", quantity: 1, unitCostCents: 9000 },
    { id: "rag", type: "Miscellaneous", quantity: 1 },
  ],
  jobs: [
    {
      id: "brakes",
      status: "Completed",
      shopQuoteCents: 30000,
      usage: [
        { itemId: "pads", quantity: 1, costCents: 4000 },
        { itemId: "wd40", quantity: 0.25, costCents: 200 },
        { itemId: "jack", quantity: 1, costCents: null },
      ],
    },
    {
      id: "wipers",
      status: "Completed",
      usage: [{ itemId: "rag", quantity: 1, costCents: null }],
    },
    { id: "planned", status: "Planned", shopQuoteCents: 9999, usage: [] },
  ],
  transactions: [
    { direction: "Expense", amountCents: 9000, itemId: "jack" },
    { direction: "Refund", amountCents: 1000, itemId: "jack" },
    { direction: "Expense", amountCents: 8000, itemId: "pads" },
    { direction: "Expense", amountCents: 500, jobId: "brakes" },
    { direction: "Expense", amountCents: 700, jobId: "brakes", reversed: true },
    {
      direction: "Expense",
      amountCents: 2500,
      itemId: "pads",
      jobId: "brakes",
    },
    { direction: "Expense", amountCents: 300, spendKind: "Tools" },
    { direction: "Expense", amountCents: 100 },
  ],
};

test("spending type follows the item or job unless chosen", () => {
  const kinds = state.transactions.map((t) => spendKind(t, state));
  assert.deepEqual(kinds, [
    "Tools",
    "Tools",
    "Maintenance",
    "Maintenance",
    "Maintenance",
    "Maintenance",
    "Tools",
    "Other",
  ]);
  assert.equal(spendKind({ itemId: "rag" }, state), "Other");
  assert.equal(
    spendKind({ itemId: "jack", spendKind: "Maintenance" }, state),
    "Maintenance",
  );
});

test("a job costs its parts, supplies and direct fees but not its tools", () => {
  const brakes = jobCost(state.jobs[0], state);
  // Reversed fees and purchases of stocked items are not job fees.
  assert.deepEqual(brakes, {
    parts: 4200,
    manual: false,
    fees: 500,
    missing: 0,
    total: 4700,
    saved: 25300,
  });
  const wipers = jobCost(state.jobs[1], state);
  assert.equal(wipers.missing, 1);
  assert.equal(wipers.saved, null);
  // A hand-entered actual allocation replaces the calculated parts cost.
  const typed = jobCost(
    { ...state.jobs[1], actualCostManual: true, actualCostCents: 650 },
    state,
  );
  assert.equal(typed.parts, 650);
  assert.equal(typed.manual, true);
  assert.equal(typed.missing, 0);
  // A calculated value stored at completion is not treated as typed.
  assert.equal(
    jobCost({ ...state.jobs[0], actualCostCents: 1 }, state).parts,
    4200,
  );
});

test("the overview totals completed maintenance, tools and savings", () => {
  assert.deepEqual(moneyOverview(state), {
    maintenance: 4700,
    jobs: 2,
    missing: 1,
    onShelf: 4000 + 600,
    toolsBought: 9000 - 1000 + 300,
    saved: 25300,
    quotedJobs: 1,
    unquotedJobs: 1,
    toolPayoff: 25300 - 8300,
  });
});
