import { garageDate } from "./time.mjs";
import { dayOf, estimator, timelineItems } from "./timeline.mjs";

export const planningGroups = [
  "Overdue",
  "Due",
  "Due soon",
  "Upcoming",
  "Needs information",
];

export const activeJob = (job) =>
  ["Planned", "In Progress"].includes(job.status);

export function scheduleStatus(date, mileage, vehicle, today = garageDate()) {
  const dateDelta = date ? dayOf(date) - dayOf(today) : null;
  const mileDelta =
    mileage != null && vehicle?.mileage != null
      ? mileage - vehicle.mileage
      : null;
  if (
    (dateDelta != null && dateDelta < 0) ||
    (mileDelta != null && mileDelta < 0)
  )
    return "Overdue";
  if (dateDelta === 0 || mileDelta === 0) return "Due";
  if (
    (dateDelta != null && dateDelta <= 30) ||
    (mileDelta != null && mileDelta <= 1000)
  )
    return "Due soon";
  if ((!date && mileage == null) || (mileage != null && mileDelta == null))
    return "Needs information";
  return "Upcoming";
}

export function planningEntries(state, vehicle, today = garageDate()) {
  if (!vehicle) return [];
  const estimate = estimator(timelineItems(state, vehicle));
  const jobs = (state.jobs || []).filter(
    (job) => job.vehicleId === vehicle.id && activeJob(job),
  );
  const linked = new Set(jobs.map((job) => job.maintenanceId).filter(Boolean));
  const entries = [
    ...jobs.map((job) => ({
      id: job.id,
      source: "job",
      record: job,
      title: job.title,
      date: job.plannedDate || null,
      mileage: job.plannedMileage ?? null,
      status: job.status,
      note: "Planned",
    })),
    ...(state.maintenance || [])
      .filter(
        (reminder) =>
          reminder.vehicleId === vehicle.id && !linked.has(reminder.id),
      )
      .map((reminder) => ({
        id: reminder.id,
        source: "maintenance",
        record: reminder,
        title: reminder.title,
        date: reminder.dueDate || null,
        mileage: reminder.dueMileage ?? null,
        status: reminder.dueStatus || "",
        note: "Due",
      })),
  ].map((entry) => {
    const urgency = scheduleStatus(entry.date, entry.mileage, vehicle, today);
    const dateDay = entry.date ? dayOf(entry.date) : null;
    const forecastDay =
      entry.mileage != null && estimate ? estimate.dayAt(entry.mileage) : null;
    const days = [dateDay, forecastDay].filter((value) => value != null);
    return {
      ...entry,
      planning: true,
      urgency,
      future: !["Due", "Overdue"].includes(urgency),
      forecastDay,
      forecastMileage:
        dateDay != null && estimate ? estimate.milesAt(dateDay) : null,
      sortDay: days.length ? Math.min(...days) : null,
      mileageUnknown: entry.mileage != null && vehicle.mileage == null,
    };
  });
  return entries.sort((first, second) => {
    const group =
      planningGroups.indexOf(first.urgency) -
      planningGroups.indexOf(second.urgency);
    if (group) return group;
    if (first.sortDay != null || second.sortDay != null)
      return (
        (first.sortDay ?? Infinity) - (second.sortDay ?? Infinity) ||
        first.title.localeCompare(second.title) ||
        first.id.localeCompare(second.id)
      );
    return (
      (first.mileage ?? Infinity) - (second.mileage ?? Infinity) ||
      first.title.localeCompare(second.title) ||
      first.id.localeCompare(second.id)
    );
  });
}

export function inPlanningRange(entries, range, vehicle, today = garageDate()) {
  return entries.flatMap((entry) => {
    if (range === "all" || ["Due", "Overdue"].includes(entry.urgency))
      return [{ ...entry, rangeUnknown: false }];
    const byDate = range.endsWith("days");
    const limit = Number.parseInt(range, 10);
    const values = byDate
      ? [entry.date ? dayOf(entry.date) : null, entry.forecastDay]
      : [entry.mileage, entry.forecastMileage];
    const known = values.filter((value) => value != null);
    const current = byDate ? dayOf(today) : vehicle?.mileage;
    if (!known.length || current == null)
      return [{ ...entry, rangeUnknown: true }];
    return Math.min(...known) <= current + limit
      ? [{ ...entry, rangeUnknown: false }]
      : [];
  });
}

export function maintenanceCounts(state, vehicle, today = garageDate()) {
  const entries = planningEntries(state, vehicle, today);
  return {
    due: entries.filter((entry) => ["Due", "Overdue"].includes(entry.urgency))
      .length,
    soon: entries.filter((entry) => entry.urgency === "Due soon").length,
    unknown: entries.filter((entry) => entry.urgency === "Needs information")
      .length,
  };
}

export function odometerContext(state, vehicle, today = garageDate()) {
  const observations = [
    ...(vehicle?.odometerReadings || []),
    ...(state.jobs || [])
      .filter(
        (job) =>
          job.vehicleId === vehicle?.id &&
          job.status === "Completed" &&
          job.completionDate &&
          job.completionMileage != null,
      )
      .map((job) => ({
        date: job.completionDate,
        mileage: job.completionMileage,
      })),
  ].filter(
    (reading) => reading.date <= today && reading.mileage === vehicle?.mileage,
  );
  observations.sort((first, second) => second.date.localeCompare(first.date));
  const date = observations[0]?.date || null;
  return { date, stale: !!date && dayOf(today) - dayOf(date) > 30 };
}

export function nextThresholds(reminder, date, mileage) {
  let dueDate = "";
  if (reminder.intervalMonths && date) {
    const next = new Date(date + "T12:00:00Z");
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + reminder.intervalMonths);
    const end = new Date(
      Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
    ).getUTCDate();
    next.setUTCDate(Math.min(day, end));
    dueDate = next.toISOString().slice(0, 10);
  }
  return {
    dueDate,
    dueMileage:
      reminder.intervalMiles && mileage != null
        ? mileage + reminder.intervalMiles
        : null,
  };
}
