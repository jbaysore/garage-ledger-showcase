// Maintenance money rules shared by the job page, the money overview and tests.
// Ownership costs (buying, registering, insuring a car) are tracked elsewhere,
// so every expense here is maintenance, tools, or other.

export const spendKinds = ["Maintenance", "Tools", "Other"];

const live = (transactions) => (transactions || []).filter((t) => !t.reversed);
const signed = (t) =>
  t.direction === "Expense"
    ? t.amountCents
    : t.direction === "Refund"
      ? -t.amountCents
      : 0;

// A transaction's spending type: the one chosen on it, otherwise what it was
// for. Tool purchases are Tools; parts, supplies and job fees are Maintenance.
export function spendKind(t, state) {
  if (t.spendKind) return t.spendKind;
  const item = t.itemId && state.inventory?.find((i) => i.id === t.itemId);
  if (item)
    return item.type === "Tool"
      ? "Tools"
      : item.type === "Miscellaneous"
        ? "Other"
        : "Maintenance";
  return t.jobId ? "Maintenance" : "Other";
}

// What a job cost you: the parts and supplies it used plus fees charged to it
// directly (disposal, tool rental). Purchases of stocked items are excluded
// because their cost reaches the job through the usage allocation instead.
export function jobCost(job, state) {
  const consumed = (job.usage || []).filter(
    (u) => state.inventory?.find((i) => i.id === u.itemId)?.type !== "Tool",
  );
  // An actual allocation entered by hand replaces the calculated one.
  const manual = !!job.actualCostManual && job.actualCostCents != null;
  const parts = manual
    ? job.actualCostCents
    : consumed.reduce((a, u) => a + (u.costCents ?? 0), 0);
  const fees = live(state.transactions)
    .filter((t) => t.jobId === job.id && !t.itemId)
    .reduce((a, t) => a + signed(t), 0);
  const missing = manual
    ? 0
    : consumed.filter((u) => u.costCents == null).length;
  const total = parts + fees;
  const quote = job.shopQuoteCents;
  return {
    parts,
    manual,
    fees,
    missing,
    total,
    saved: quote == null ? null : quote - total,
  };
}

export function moneyOverview(state) {
  const completed = (state.jobs || []).filter((j) => j.status === "Completed");
  const costs = completed.map((j) => ({ job: j, ...jobCost(j, state) }));
  const quoted = costs.filter((c) => c.saved != null);
  const toolsBought = live(state.transactions)
    .filter((t) => spendKind(t, state) === "Tools")
    .reduce((a, t) => a + signed(t), 0);
  const saved = quoted.reduce((a, c) => a + c.saved, 0);
  return {
    maintenance: costs.reduce((a, c) => a + c.total, 0),
    jobs: completed.length,
    missing: costs.reduce((a, c) => a + c.missing, 0),
    onShelf: (state.inventory || [])
      .filter((i) => i.type !== "Tool" && i.quantity > 0)
      .reduce((a, i) => a + Math.round(i.quantity * (i.unitCostCents ?? 0)), 0),
    toolsBought,
    saved,
    quotedJobs: quoted.length,
    unquotedJobs: completed.length - quoted.length,
    // Positive once savings have covered what the tools cost.
    toolPayoff: saved - toolsBought,
  };
}
