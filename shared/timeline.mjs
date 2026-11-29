// Vehicle timeline rules shared by the timeline view and tests. Everything a
// car's history knows about time and distance becomes one item; items missing
// one of the two can be placed by estimating it from the dated mileage points.

// Dates are stored as YYYY-MM-DD garage-calendar days, so they are converted to
// whole UTC day numbers to avoid any timezone drift.
export const dayOf = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};
export const dateOf = (day) =>
  new Date(Math.round(day) * 864e5).toISOString().slice(0, 10);

const ownership = [
  ["purchaseDate", "Purchased"],
  ["registrationDate", "Registered"],
  ["saleDate", "Sold"],
];

export function timelineItems(state, vehicle) {
  if (!vehicle) return [];
  const items = [];
  for (const j of state.jobs || []) {
    if (j.vehicleId !== vehicle.id) continue;
    items.push({
      id: j.id,
      source: "job",
      title: j.title,
      date: j.completionDate || j.startDate || j.plannedDate || null,
      mileage: j.completionMileage ?? j.plannedMileage ?? null,
      note: j.completionDate
        ? "Completed"
        : j.startDate
          ? "Started"
          : j.plannedDate
            ? "Planned"
            : "",
      status: j.status,
      future: j.status === "Planned" || j.status === "In Progress",
      record: j,
    });
  }
  for (const [field, label] of ownership)
    if (vehicle[field])
      items.push({
        id: `${vehicle.id}:${field}`,
        source: "ownership",
        title: label,
        date: vehicle[field],
        mileage: null,
        note: "",
        status: "",
        future: false,
        record: vehicle,
      });
  for (const m of state.maintenance || []) {
    if (m.vehicleId !== vehicle.id) continue;
    items.push({
      id: m.id,
      source: "maintenance",
      title: m.title,
      date: m.dueDate || null,
      mileage: m.dueMileage ?? null,
      note: "Due",
      status: m.dueStatus || "",
      future: !["Due", "Overdue"].includes(m.dueStatus),
      record: m,
    });
  }
  (vehicle.odometerReadings || []).forEach((r, index) =>
    items.push({
      id: `${vehicle.id}:reading:${index}`,
      source: "reading",
      title: "Odometer reading",
      date: r.date,
      mileage: r.mileage,
      note: "",
      status: "",
      future: false,
      record: vehicle,
      index,
    }),
  );
  return items;
}

// Builds date ⇄ mileage estimates from real observations: odometer readings
// and completed jobs with both a date and a mileage. Planned values and
// reminder thresholds are targets, not observations, so they never count.
// Returns null without two points showing the car being driven.
export function estimator(items) {
  const points = items
    .filter(
      (i) =>
        i.date &&
        i.mileage != null &&
        (i.source === "reading" ||
          (i.source === "job" &&
            i.record?.status === "Completed" &&
            i.record.completionDate &&
            i.record.completionMileage != null)),
    )
    .map((i) => ({ day: dayOf(i.date), miles: i.mileage }))
    .sort((a, b) => a.day - b.day || a.miles - b.miles);
  // One point per day, and an odometer never runs backwards: a reading lower
  // than an earlier one is treated as a typo and left out of the estimate.
  const anchors = [];
  for (const p of points) {
    const last = anchors.at(-1);
    if (last && p.miles < last.miles) continue;
    if (last && p.day === last.day) last.miles = p.miles;
    else anchors.push({ ...p });
  }
  const first = anchors[0],
    last = anchors.at(-1);
  if (anchors.length < 2 || last.miles <= first.miles) return null;
  const rate = (last.miles - first.miles) / (last.day - first.day);
  const segment = (key, value) => {
    for (let n = 1; n < anchors.length; n++)
      if (value <= anchors[n][key]) return [anchors[n - 1], anchors[n]];
  };
  return {
    anchors,
    milesPerDay: rate,
    milesAt(day) {
      if (day <= first.day)
        return Math.max(0, first.miles + (day - first.day) * rate);
      if (day >= last.day) return last.miles + (day - last.day) * rate;
      const [a, b] = segment("day", day);
      return a.miles + ((b.miles - a.miles) * (day - a.day)) / (b.day - a.day);
    },
    dayAt(miles) {
      if (miles <= first.miles) return first.day + (miles - first.miles) / rate;
      if (miles >= last.miles) return last.day + (miles - last.miles) / rate;
      const [a, b] = segment("miles", miles);
      if (b.miles === a.miles) return a.day;
      return (
        a.day + ((b.day - a.day) * (miles - a.miles)) / (b.miles - a.miles)
      );
    },
  };
}

// Positions items along one axis: "mileage" uses miles; "date" and "both" use
// days. An item missing that value is placed by estimate when possible and
// flagged, otherwise it is returned as unplaced with the reason.
export function placeItems(items, axis, est) {
  const placed = [],
    unplaced = [];
  for (const item of items) {
    const hasDate = !!item.date,
      hasMiles = item.mileage != null;
    if (axis === "mileage") {
      if (hasMiles) placed.push({ ...item, x: item.mileage, estimated: false });
      else if (hasDate && est)
        placed.push({
          ...item,
          x: est.milesAt(dayOf(item.date)),
          estimated: true,
        });
      else
        unplaced.push({
          ...item,
          reason: hasDate ? "No mileage" : "No date or mileage",
        });
      continue;
    }
    const byMiles = hasMiles && est ? est.dayAt(item.mileage) : null;
    // A reminder is due when either threshold is reached, so on the combined
    // view it sits at whichever comes first.
    if (
      hasDate &&
      byMiles != null &&
      axis === "both" &&
      (item.source === "maintenance" || item.planning) &&
      byMiles < dayOf(item.date)
    )
      placed.push({ ...item, x: byMiles, estimated: true });
    else if (hasDate)
      placed.push({ ...item, x: dayOf(item.date), estimated: false });
    else if (byMiles != null)
      placed.push({ ...item, x: byMiles, estimated: true });
    else
      unplaced.push({
        ...item,
        reason: hasMiles ? "No date" : "No date or mileage",
      });
  }
  placed.sort((a, b) => a.x - b.x);
  return { placed, unplaced };
}

// Adds (index -1), replaces, or removes (reading null) an odometer reading.
// A new newest-dated reading above the current odometer also updates it.
export function withReading(vehicle, reading, index = -1) {
  const readings = [...(vehicle.odometerReadings || [])];
  if (reading === null) readings.splice(index, 1);
  else if (index >= 0) readings[index] = reading;
  else readings.push(reading);
  readings.sort(
    (a, b) => a.date.localeCompare(b.date) || a.mileage - b.mileage,
  );
  const raise =
    reading &&
    readings.at(-1) === reading &&
    (vehicle.mileage == null || reading.mileage > vehicle.mileage);
  return {
    ...vehicle,
    odometerReadings: readings,
    mileage: raise ? reading.mileage : vehicle.mileage,
  };
}
