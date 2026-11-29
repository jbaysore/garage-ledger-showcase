import type { GarageState, RecordData } from "./api";

// A car part whose stock was used up by completed jobs has left the shelf: it
// is installed. Returns the latest such job and the component it went into,
// or null while the part is still on the shelf (or ran out some other way).
export function partInstall(part: RecordData, state: GarageState) {
  if (part.type !== "Part" || part.quantity > 0) return null;
  const job = (state.jobs || [])
    .filter(
      (j) =>
        j.status === "Completed" &&
        j.usage?.some((u: any) => u.itemId === part.id),
    )
    .sort((a, b) =>
      (b.completionDate || "").localeCompare(a.completionDate || ""),
    )[0];
  if (!job) return null;
  const usage = job.usage.find(
    (u: any) => u.itemId === part.id && u.componentId,
  );
  const component = usage
    ? state.components?.find((c) => c.id === usage.componentId)
    : undefined;
  return { job, component };
}
