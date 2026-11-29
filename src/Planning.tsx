import { type RecordData, type GarageState } from "./api";
import { dateOf, dayOf } from "../shared/timeline.mjs";
import { odometerContext, planningGroups } from "../shared/scheduling.mjs";

export type JobActionsProps = {
  record: RecordData;
  onNew: (reminder?: RecordData) => void;
  onEdit: (record: RecordData) => void;
  onStart: (record: RecordData) => void;
  onComplete: (record: RecordData) => void;
};

export function JobActions({
  record,
  onNew,
  onEdit,
  onStart,
  onComplete,
}: JobActionsProps) {
  if (
    record.kind !== "maintenance" &&
    !["Planned", "In Progress"].includes(record.status)
  )
    return null;
  return (
    <div
      className="planning-actions"
      aria-label={`Actions for ${record.title}`}
    >
      <button onClick={() => onEdit(record)}>Edit schedule</button>
      {record.kind === "maintenance" ? (
        <button onClick={() => onNew(record)}>Create planned job</button>
      ) : (
        <>
          {record.status === "Planned" && (
            <button onClick={() => onStart(record)}>Start</button>
          )}
          <button onClick={() => onComplete(record)}>Complete</button>
        </>
      )}
    </div>
  );
}

export function MileageContext({
  state,
  vehicle,
  onReading,
}: {
  state: GarageState;
  vehicle: RecordData;
  onReading: () => void;
}) {
  const context = odometerContext(state, vehicle);
  return (
    <section className="mileage-context" aria-label="Mileage context">
      <div>
        <strong>
          {vehicle.mileage == null
            ? "Odometer not recorded"
            : `${vehicle.mileage.toLocaleString()} mi recorded`}
        </strong>
        <span>
          {context.date ? `Recorded ${context.date}` : "Reading date unknown"}
          {context.stale ? " · Reading is over 30 days old" : ""}
        </span>
        {(context.stale || !context.date) && (
          <small>
            Check the odometer to assess mileage-based maintenance accurately.
          </small>
        )}
      </div>
      <button onClick={onReading}>Log reading</button>
    </section>
  );
}

export function PlanningList({
  entries,
  onOpen,
  ...actions
}: {
  entries: any[];
  onOpen: (record: RecordData) => void;
} & Omit<JobActionsProps, "record">) {
  const groups = [...planningGroups, "Outside range assessment"];
  return (
    <section className="planning-list" aria-label="Upcoming maintenance">
      <h2>
        Upcoming maintenance <span className="count">{entries.length}</span>
      </h2>
      {entries.length === 0 && (
        <p className="muted">No maintenance matches this view.</p>
      )}
      {groups.map((group) => {
        const rows = entries.filter((entry) =>
          group === "Outside range assessment"
            ? entry.rangeUnknown
            : !entry.rangeUnknown && entry.urgency === group,
        );
        if (!rows.length) return null;
        return (
          <section
            key={group}
            className="planning-group"
            aria-label={
              group === "Outside range assessment"
                ? "Cannot assess this range"
                : group
            }
          >
            <h3>
              {group === "Outside range assessment"
                ? "Cannot assess this range"
                : group}{" "}
              <span className="count">{rows.length}</span>
            </h3>
            {rows.map((entry) => (
              <article key={entry.id} className="planning-row">
                <button
                  className="planning-open"
                  onClick={() => onOpen(entry.record)}
                >
                  <strong>{entry.title}</strong>
                  <span>
                    {[
                      entry.date,
                      entry.mileage != null
                        ? `${entry.mileage.toLocaleString()} mi`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" or ") || "No date or mileage set"}
                  </span>
                  {entry.forecastDay != null &&
                    (!entry.date || entry.forecastDay < dayOf(entry.date)) && (
                      <small>
                        ≈ {dateOf(entry.forecastDay)} from mileage history
                      </small>
                    )}
                  {entry.mileageUnknown && (
                    <small>Mileage unknown · log an odometer reading</small>
                  )}
                  {entry.rangeUnknown && (
                    <small>
                      More date or mileage information is needed for this range.
                    </small>
                  )}
                  <small>
                    {entry.source === "job" ? entry.record.status : "Reminder"}
                    {entry.rangeUnknown ? ` · ${entry.urgency}` : ""}
                  </small>
                </button>
                <JobActions record={entry.record} {...actions} />
              </article>
            ))}
          </section>
        );
      })}
    </section>
  );
}
