import type { GarageState, RecordData } from "./api";
import { jobCost } from "../shared/money.mjs";
import { garageDate } from "../shared/time.mjs";

type Cell = string | number | null | undefined;

function csvCell(value: Cell) {
  let text = String(value ?? "");
  // Keep user-entered text from being interpreted as a spreadsheet formula.
  // Numeric values, including negative savings, remain numbers.
  if (
    typeof value === "string" &&
    (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))
  )
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

const usd = (cents: number | null | undefined) =>
  cents == null ? null : cents / 100;

export function jobsCsv(jobs: RecordData[], state: GarageState) {
  const headers = [
    "Job ID",
    "Title",
    "Vehicle",
    "Category",
    "Status",
    "Priority",
    "Description",
    "Planned date",
    "Planned mileage (mi)",
    "Started date",
    "Completion date",
    "Completion mileage (mi)",
    "Time spent (minutes)",
    "Estimated allocation (USD)",
    "Actual allocation (USD)",
    "Allocation source",
    "Job fees (USD)",
    "Your cost (USD)",
    "Items without cost",
    "Shop price (USD)",
    "Shop price source",
    "Saved (USD)",
    "Checklist",
    "Components",
    "Parts & supplies used",
    "Tools used",
    "Notes & findings",
    "Lessons for next time",
    "Reference links",
  ];
  const rows = jobs.map((job) => {
    const cost = jobCost(job, state);
    const componentTitle = (id: string) =>
      state.components.find((c) => c.id === id)?.title || id;
    const usage: { tool: boolean; text: string }[] = (job.usage || []).map(
      (u: { itemId: string; quantity: number; componentId?: string }) => {
        const item = state.inventory.find((i) => i.id === u.itemId);
        return {
          tool: item?.type === "Tool",
          text:
            `${item?.title || u.itemId} (${u.quantity} ${item?.unit || "each"})` +
            (u.componentId ? ` → ${componentTitle(u.componentId)}` : ""),
        };
      },
    );
    return [
      job.id,
      job.title,
      state.vehicles.find((v) => v.id === job.vehicleId)?.title ||
        job.vehicleId,
      job.category,
      job.status,
      job.priority,
      job.description,
      job.plannedDate,
      job.plannedMileage,
      job.startDate,
      job.completionDate,
      job.completionMileage,
      job.minutes,
      usd(job.estimatedCostCents),
      usd(cost.parts),
      cost.manual ? "Entered by hand" : "Calculated from parts & supplies",
      usd(cost.fees),
      usd(cost.total),
      cost.missing,
      usd(job.shopQuoteCents),
      job.shopQuoteSource,
      usd(cost.saved),
      (job.steps || [])
        .map(
          (s: { text: string; done: boolean }) =>
            `${s.done ? "[x]" : "[ ]"} ${s.text}`,
        )
        .join("\n"),
      (job.componentIds || []).map(componentTitle).join("\n"),
      usage
        .filter((u) => !u.tool)
        .map((u) => u.text)
        .join("\n"),
      usage
        .filter((u) => u.tool)
        .map((u) => u.text)
        .join("\n"),
      job.notes,
      job.lessons,
      (job.links || []).join("\n"),
    ];
  });
  // The UTF-8 marker preserves characters in Excel; quoted cells preserve
  // commas, quotes and multiline notes without creating extra rows.
  return (
    "\ufeff" +
    [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}

export function downloadJobsCsv(jobs: RecordData[], state: GarageState) {
  const url = URL.createObjectURL(
    new Blob([jobsCsv(jobs, state)], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `garage-ledger-jobs-${garageDate()}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  // Allow the browser to start reading the download before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
