import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CarFront,
  Crosshair,
  Gauge,
  KeyRound,
  Maximize2,
  Minus,
  Plus,
  Wrench,
} from "lucide-react";
import { api, date as today, type GarageState, type RecordData } from "./api";
import { ActionDialog } from "./Editor";
import { Select } from "./Select";
import {
  JobActions,
  MileageContext,
  PlanningList,
  type JobActionsProps,
} from "./Planning";
import { inPlanningRange, planningEntries } from "../shared/scheduling.mjs";
import {
  dayOf,
  estimator,
  placeItems,
  timelineItems,
  withReading,
} from "../shared/timeline.mjs";

type Axis = "date" | "mileage" | "both";
type Source = "job" | "ownership" | "maintenance" | "reading";
type Item = {
  id: string;
  source: Source;
  title: string;
  date: string | null;
  mileage: number | null;
  note: string;
  status: string;
  future: boolean;
  urgency?: string;
  record: RecordData;
  index?: number;
};
type Placed = Item & { x: number; estimated: boolean };
type Unplaced = Item & { reason: string };
type Estimator = {
  anchors: { day: number; miles: number }[];
  milesPerDay: number;
  milesAt: (day: number) => number;
  dayAt: (miles: number) => number;
};

const sources: { id: Source; label: string; icon: typeof Wrench }[] = [
  { id: "job", label: "Jobs", icon: Wrench },
  { id: "maintenance", label: "Maintenance", icon: CalendarClock },
  { id: "ownership", label: "Ownership", icon: KeyRound },
  { id: "reading", label: "Odometer", icon: Gauge },
];
const icon = (s: Source) => sources.find((x) => x.id === s)!.icon;
const reasons: Record<string, string> = {
  "No date or mileage": "Add a date or mileage to place these on the timeline.",
  "No date":
    "Add a date, or log odometer readings so the timeline can estimate one.",
  "No mileage":
    "Add mileage, or log odometer readings so the timeline can estimate it.",
};
// Card geometry in pixels. Cards sit in lanes above and below the axis band.
const CARD_W = 200,
  CARD_H = 108,
  LANE = 122,
  BAND = 64,
  GAP = 12;
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});
const showDay = (day: number) => fullDate.format(new Date(day * 864e5));
const showMiles = (n: number) => Math.round(n).toLocaleString() + " mi";
const shortMiles = (n: number) =>
  n >= 1000
    ? `${(n / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })}k mi`
    : `${n} mi`;
// The next 1, 2 or 5 × 10ⁿ step at or above raw.
function nice(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  return [1, 2, 5, 10].map((f) => f * pow).find((v) => v >= raw)!;
}
function dateTicks(lo: number, hi: number, scale: number) {
  const ticks: { x: number; label: string; major: boolean }[] = [];
  const first = new Date(lo * 864e5).getUTCFullYear(),
    last = new Date(hi * 864e5).getUTCFullYear();
  const months = 30.4 * scale >= 52;
  const every = Math.max(1, Math.ceil(70 / (365.25 * scale)));
  for (let y = first; y <= last + 1; y++)
    for (let m = 0; m < (months ? 12 : 1); m++) {
      const x = Date.UTC(y, m, 1) / 864e5;
      if (x < lo || x > hi || (!months && y % every)) continue;
      ticks.push({
        x,
        // Months name their year too once there is room, so a zoomed-in,
        // scrolled view never loses track of it.
        label: m
          ? monthName.format(new Date(x * 864e5)) +
            (30.4 * scale >= 90 ? " " + y : "")
          : String(y),
        major: m === 0,
      });
    }
  return ticks;
}

const views = ["upcoming", "due", "history"] as const;
const ranges = ["all", "30days", "90days", "1000miles", "5000miles"];
function clearPlanningLink() {
  if (location.hash.includes("?"))
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#timeline",
    );
}
function preferences(vehicleId?: string) {
  let saved: any = {};
  try {
    saved = JSON.parse(
      localStorage.getItem("garage-planning:" + vehicleId) || "{}",
    );
  } catch {}
  const query = new URLSearchParams(location.hash.split("?")[1] || "");
  const view = query.get("view") || saved?.view;
  const range = query.get("range") || saved?.range;
  return {
    view: views.includes(view)
      ? (view as (typeof views)[number])
      : ("upcoming" as const),
    range: ranges.includes(range) ? range : "all",
    axis: ["date", "mileage", "both"].includes(saved?.axis)
      ? (saved.axis as Axis)
      : ("date" as Axis),
    hidden: Array.isArray(saved?.hidden)
      ? (saved.hidden.filter((source: Source) =>
          sources.some((entry) => entry.id === source),
        ) as Source[])
      : [],
  };
}

export default function Timeline({
  state,
  vehicle,
  onVehicle,
  onOpen,
  onBack,
  onChanged,
  onNew,
  onEdit,
  onStart,
  onComplete,
}: {
  state: GarageState;
  vehicle?: RecordData;
  onVehicle: (id: string) => void;
  onOpen: (r: RecordData) => void;
  onBack: () => void;
  onChanged: () => Promise<void>;
} & Omit<JobActionsProps, "record">) {
  const [axis, setAxis] = useState<Axis>(() => preferences(vehicle?.id).axis);
  const [hidden, setHidden] = useState<Source[]>(
    () => preferences(vehicle?.id).hidden,
  );
  const [view, setView] = useState(() => preferences(vehicle?.id).view);
  const [range, setRange] = useState(() => preferences(vehicle?.id).range);
  useEffect(() => {
    try {
      localStorage.setItem(
        "garage-planning:" + vehicle?.id,
        JSON.stringify({ view, range, axis, hidden }),
      );
    } catch {}
  }, [vehicle?.id, view, range, axis, hidden]);
  useEffect(() => {
    const changed = () => {
      const query = new URLSearchParams(location.hash.split("?")[1] || "");
      const nextView = query.get("view");
      if (views.includes(nextView as (typeof views)[number]))
        setView(nextView as (typeof views)[number]);
      const nextRange = query.get("range");
      if (nextRange && ranges.includes(nextRange)) setRange(nextRange);
    };
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  const [zoom, setZoom] = useState(1);
  const [reading, setReading] = useState<number | null>(null);
  const [width, setWidth] = useState(960);
  const scroller = useRef<HTMLDivElement>(null);
  const keepCenter = useRef<number | null>(null);
  const markerPx = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, [vehicle?.id]);
  // Zooming keeps whatever was in the middle of the view in the middle.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && keepCenter.current != null) {
      el.scrollLeft = keepCenter.current * el.scrollWidth - el.clientWidth / 2;
      keepCenter.current = null;
    }
  }, [zoom]);
  // A timeline wider than the view opens with today (or the current odometer)
  // in view, since recent history is what's usually wanted.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && markerPx.current != null)
      el.scrollLeft = markerPx.current - el.clientWidth * 0.6;
  }, [axis, vehicle?.id, width]);
  const items = useMemo(
    () => timelineItems(state, vehicle) as Item[],
    [state, vehicle],
  );
  const est = useMemo(() => estimator(items) as Estimator | null, [items]);
  if (!vehicle)
    return (
      <div className="timeline-view">
        <TimelineTitle onBack={onBack} />
        <div className="empty">
          <span className="empty-icon">
            <CarFront size={25} />
          </span>
          <h3>Add a car first</h3>
          <p>The timeline shows a car's jobs, reminders and mileage.</p>
        </div>
      </div>
    );
  const planning = inPlanningRange(
    planningEntries(state, vehicle),
    view === "due" ? "all" : range,
    vehicle,
  ).filter(
    (entry: Item & { urgency: string }) =>
      (view !== "due" || ["Due", "Overdue"].includes(entry.urgency)) &&
      !hidden.includes(entry.source as Source),
  );
  const visible = (view === "history" ? items : (planning as Item[])).filter(
    (item) => !hidden.includes(item.source),
  );
  const actions = { onNew, onEdit, onStart, onComplete };
  const { placed, unplaced } = placeItems(visible, axis, est) as {
    placed: Placed[];
    unplaced: Unplaced[];
  };
  const todayDay = dayOf(today());
  const marker =
    axis === "mileage"
      ? vehicle.mileage != null
        ? { x: vehicle.mileage, label: "Now · " + showMiles(vehicle.mileage) }
        : null
      : { x: todayDay, label: "Today" };
  // Horizontal scale: Fit (zoom 1) shows everything across the view. On a
  // phone it keeps cards about 120px apart on average instead, so the
  // timeline scrolls rather than stacking every card in one column.
  const xs = [...placed.map((p) => p.x), ...(marker ? [marker.x] : [])];
  let lo = Math.min(...xs),
    hi = Math.max(...xs);
  if (!xs.length) {
    lo = 0;
    hi = axis === "mileage" ? 2000 : 90;
  }
  const minSpan = axis === "mileage" ? 2000 : 90;
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const pad = (hi - lo) * 0.04;
  lo -= pad;
  hi += pad;
  const margin = Math.min(CARD_W / 2 + 20, width * 0.15);
  const fit =
    Math.max(width - 2 * margin, width < 700 ? placed.length * 120 : 0, 1) /
    (hi - lo);
  const maxZoom = Math.max(1, (axis === "mileage" ? 2 : 24) / fit);
  const scale = fit * Math.min(zoom, maxZoom);
  const trackWidth = Math.max(width, (hi - lo) * scale + 2 * margin);
  const px = (x: number) => margin + (x - lo) * scale;
  markerPx.current = marker ? px(marker.x) : null;
  // Cards alternate sides and take the nearest free lane, so none overlap.
  const lanes: Record<"top" | "bottom", number[]> = { top: [], bottom: [] };
  const cards = placed.map((p, i) => {
    const center = px(p.x);
    const left = Math.min(
      Math.max(center - CARD_W / 2, 8),
      trackWidth - CARD_W - 8,
    );
    const prefer = i % 2 ? "bottom" : "top";
    const sides = [prefer, prefer === "top" ? "bottom" : "top"] as const;
    for (let lane = 0; ; lane++)
      for (const side of sides)
        if ((lanes[side][lane] ?? -Infinity) + GAP <= left) {
          lanes[side][lane] = left + CARD_W;
          return { ...p, center, left, side, lane };
        }
  });
  const bandTop = Math.max(lanes.top.length, 1) * LANE + 20;
  const lineY = bandTop + BAND / 2;
  const height = bandTop + BAND + Math.max(lanes.bottom.length, 1) * LANE + 20;
  const topRuler =
    axis === "mileage"
      ? mileTicks(lo, hi, scale, (m) => m)
      : dateTicks(lo, hi, scale);
  // On the combined view the mileage ruler follows the estimate, so its
  // uneven spacing shows how much the car was driven.
  const bottomRuler =
    axis === "both" && est
      ? spaced(
          mileTicks(
            est.milesAt(lo),
            est.milesAt(hi),
            (scale * (hi - lo)) /
              Math.max(est.milesAt(hi) - est.milesAt(lo), 1),
            (m) => est.dayAt(m),
          ),
          px,
        )
      : [];
  const changeZoom = (next: number) => {
    const el = scroller.current;
    if (el)
      keepCenter.current =
        (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
    setZoom(Math.min(Math.max(next, 1), maxZoom));
  };
  const counts = (s: Source) =>
    (view === "history" ? items : planningEntries(state, vehicle)).filter(
      (item) => item.source === s,
    ).length;
  const estimate = (i: Item) => ({
    date: i.date
      ? showDay(dayOf(i.date))
      : i.mileage != null && est
        ? "≈ " + showDay(est.dayAt(i.mileage))
        : "No date",
    miles:
      i.mileage != null
        ? showMiles(i.mileage)
        : i.date && est
          ? "≈ " + showMiles(est.milesAt(dayOf(i.date)))
          : "No mileage",
  });
  const groups = Object.keys(reasons)
    .map((reason) => ({
      reason,
      items: unplaced.filter((u) => u.reason === reason),
    }))
    .filter((g) => g.items.length);
  return (
    <div className="timeline-view">
      <TimelineTitle onBack={onBack}>
        <Select
          aria-label="Select vehicle"
          value={vehicle.id}
          onChange={(e) => {
            onVehicle(e.target.value);
            setZoom(1);
          }}
        >
          {state.vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
              {v.status !== "Owned" ? ` · ${v.status}` : ""}
            </option>
          ))}
        </Select>
        <button className="primary" onClick={() => onNew()}>
          <Plus size={15} />
          New scheduled job
        </button>
      </TimelineTitle>
      <MileageContext
        state={state}
        vehicle={vehicle}
        onReading={() => setReading(-1)}
      />
      <div className="planning-controls">
        <div className="segmented" role="group" aria-label="Planning view">
          {views.map((option) => (
            <button
              key={option}
              aria-pressed={view === option}
              onClick={() => {
                clearPlanningLink();
                setView(option);
                setZoom(1);
              }}
            >
              {option === "upcoming"
                ? "Upcoming work"
                : option === "due"
                  ? "Due now"
                  : "All history"}
            </button>
          ))}
        </div>
        {view === "upcoming" && (
          <label>
            Planning range
            <Select
              aria-label="Planning range"
              value={range}
              onChange={(event) => {
                clearPlanningLink();
                setRange(event.target.value);
                setZoom(1);
              }}
            >
              <option value="all">All upcoming</option>
              <option value="30days">Next 30 days</option>
              <option value="90days">Next 90 days</option>
              <option value="1000miles">Next 1,000 miles</option>
              <option value="5000miles">Next 5,000 miles</option>
            </Select>
          </label>
        )}
      </div>
      {view !== "history" && (
        <PlanningList entries={planning} onOpen={onOpen} {...actions} />
      )}
      <div className="timeline-controls">
        <div className="segmented" role="group" aria-label="Arrange by">
          {(
            [
              ["date", "Date"],
              ["mileage", "Mileage"],
              ["both", "Both"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={axis === id}
              onClick={() => {
                setAxis(id);
                setZoom(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="timeline-legend" role="group" aria-label="Show">
          {sources.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={"legend-chip source-" + id}
              aria-pressed={!hidden.includes(id)}
              onClick={() =>
                setHidden((h) =>
                  h.includes(id) ? h.filter((s) => s !== id) : [...h, id],
                )
              }
            >
              <span className="swatch" aria-hidden="true" />
              <Icon size={14} aria-hidden="true" />
              {label}
              <span className="count">{counts(id)}</span>
            </button>
          ))}
        </div>
        <div className="timeline-zoom">
          <button
            className="icon-button"
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => changeZoom(zoom / 2)}
          >
            <Minus size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="Zoom in"
            disabled={zoom >= maxZoom}
            onClick={() => changeZoom(zoom * 2)}
          >
            <Plus size={15} />
          </button>
          <button
            className="text-button"
            disabled={zoom === 1}
            onClick={() => changeZoom(1)}
          >
            <Maximize2 size={14} />
            Fit
          </button>
          {marker && (
            <button
              className="text-button"
              onClick={() =>
                scroller.current?.scrollTo({
                  left: px(marker.x) - scroller.current.clientWidth / 2,
                  behavior: "smooth",
                })
              }
            >
              <Crosshair size={14} />
              {axis === "mileage" ? "Current odometer" : "Today"}
            </button>
          )}
        </div>
      </div>
      <p className="timeline-note">
        {est
          ? `Values marked ≈ are estimated from ${est.anchors.length} dated mileage points (about ${Math.round(est.milesPerDay * 30.44).toLocaleString()} mi a month).`
          : "Log odometer readings, or complete jobs with both a date and mileage, so the timeline can estimate missing dates and mileage."}
      </p>
      <div
        ref={scroller}
        className="timeline-scroller"
        tabIndex={0}
        role="region"
        aria-label={`Timeline of ${vehicle.title} by ${axis === "both" ? "date and mileage" : axis}`}
      >
        {placed.length ? (
          <div className="timeline-track" style={{ width: trackWidth, height }}>
            {marker && (
              <div
                className="timeline-marker"
                style={{ left: px(marker.x) }}
                aria-hidden="true"
              >
                <span>{marker.label}</span>
              </div>
            )}
            <div
              className="timeline-band"
              style={{ top: bandTop, height: BAND }}
              aria-hidden="true"
            >
              <div className="timeline-line" style={{ top: BAND / 2 }} />
              {spaced(topRuler, px).map((t) => (
                <span
                  key={"t" + t.x}
                  className={"tick top" + (t.major ? " major" : "")}
                  style={{ left: px(t.x) }}
                >
                  {t.label}
                </span>
              ))}
              {bottomRuler.map((t) => (
                <span
                  key={"b" + t.x}
                  className="tick bottom"
                  style={{ left: px(t.x) }}
                >
                  {t.label}
                </span>
              ))}
            </div>
            {cards.map((c) => {
              const Icon = icon(c.source);
              const shown = estimate(c);
              const top =
                c.side === "top"
                  ? bandTop - 14 - c.lane * LANE - CARD_H
                  : bandTop + BAND + 14 + c.lane * LANE;
              return (
                <div key={c.id}>
                  <span
                    className={"timeline-stem source-" + c.source}
                    style={{
                      left: c.center,
                      top: c.side === "top" ? top + CARD_H : lineY,
                      height:
                        c.side === "top" ? lineY - top - CARD_H : top - lineY,
                    }}
                    aria-hidden="true"
                  />
                  <span
                    className={
                      "timeline-dot source-" +
                      c.source +
                      (c.estimated ? " estimated" : "")
                    }
                    style={{ left: c.center, top: lineY }}
                    aria-hidden="true"
                  />
                  <div
                    className={
                      "timeline-card source-" +
                      c.source +
                      (c.estimated ? " estimated" : "") +
                      (c.future ? " future" : "") +
                      (c.status === "Cancelled" ? " cancelled" : "")
                    }
                    style={{ left: c.left, top, width: CARD_W, height: CARD_H }}
                  >
                    <button
                      className="timeline-card-main"
                      onClick={() =>
                        c.source === "reading"
                          ? setReading(c.index!)
                          : onOpen(c.record)
                      }
                    >
                      <span className="card-kind">
                        <Icon size={13} aria-hidden="true" />
                        {[sources.find((s) => s.id === c.source)!.label, c.note]
                          .filter(Boolean)
                          .join(" · ")}
                        {(c.urgency || c.status) && (
                          <span
                            className={
                              "badge " +
                              c.status.toLowerCase().replaceAll(" ", "-")
                            }
                          >
                            {c.urgency || c.status}
                          </span>
                        )}
                      </span>
                      <strong>{c.title}</strong>
                      <small>
                        {shown.date} · {shown.miles}
                      </small>
                    </button>
                    <JobActions record={c.record} {...actions} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mini-empty">
            <CalendarClock size={24} />
            <p>Nothing to place yet.</p>
            <small>
              Jobs, reminders, ownership dates and odometer readings with a date
              or mileage appear here.
            </small>
          </div>
        )}
      </div>
      {groups.length > 0 && (
        <section className="timeline-unplaced" aria-label="Not on the timeline">
          <h3>
            Not on the timeline <span className="count">{unplaced.length}</span>
          </h3>
          {groups.map((g) => (
            <div key={g.reason} className="unplaced-group">
              <p>
                <strong>{g.reason}.</strong> {reasons[g.reason]}
              </p>
              <div className="unplaced-items">
                {g.items.map((u) => {
                  const Icon = icon(u.source);
                  return (
                    <button
                      key={u.id}
                      className={"unplaced-chip source-" + u.source}
                      onClick={() => onOpen(u.record)}
                    >
                      <Icon size={14} aria-hidden="true" />
                      {u.title}
                      {u.status && <small>{u.status}</small>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}
      {reading !== null && (
        <ReadingDialog
          key={vehicle.id + ":" + reading}
          vehicle={vehicle}
          index={reading}
          onClose={() => setReading(null)}
          onSaved={async () => {
            setReading(null);
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

// Round-number mileage ticks about 110px apart, positioned by at().
function mileTicks(
  from: number,
  to: number,
  pxPerMile: number,
  at: (m: number) => number,
) {
  const step = nice(110 / pxPerMile);
  const ticks: { x: number; label: string; major: boolean }[] = [];
  for (let m = Math.ceil(Math.max(from, 0) / step) * step; m <= to; m += step)
    ticks.push({ x: at(m), label: shortMiles(m), major: false });
  return ticks;
}

// Drops labels that would crowd the one before them.
function spaced<T extends { x: number }>(
  ticks: T[],
  px: (x: number) => number,
) {
  let last = -Infinity;
  return ticks.filter((t) => {
    if (px(t.x) - last < 64) return false;
    last = px(t.x);
    return true;
  });
}

function TimelineTitle({
  onBack,
  children,
}: {
  onBack: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">THE GARAGE</div>
        <h1>Timeline</h1>
        <p>Jobs, reminders and ownership in order of date or mileage.</p>
      </div>
      <div className="actions">
        <button onClick={onBack}>
          <ArrowLeft size={15} />
          Back to My Car
        </button>
        {children}
      </div>
    </div>
  );
}

function ReadingDialog({
  vehicle,
  index,
  onClose,
  onSaved,
}: {
  vehicle: RecordData;
  index: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const existing = index >= 0 ? vehicle.odometerReadings[index] : null;
  const [day, setDay] = useState<string>(existing?.date || today());
  const [mileage, setMileage] = useState(
    existing
      ? String(existing.mileage)
      : vehicle.mileage != null
        ? String(vehicle.mileage)
        : "",
  );
  const [deleteError, setDeleteError] = useState("");
  const save = async (reading: { date: string; mileage: number } | null) => {
    await api(
      "/records/" + vehicle.id,
      withReading(vehicle, reading, index),
      "PUT",
    );
    await onSaved();
  };
  return (
    <ActionDialog
      title={existing ? "Save reading" : "Log reading"}
      description="A reading newer and higher than the current odometer also updates it."
      onClose={onClose}
      onSubmit={async () => {
        const n = Number(mileage);
        if (!day) throw Error("Enter the reading date");
        if (mileage === "" || !Number.isFinite(n) || n < 0)
          throw Error("Enter the odometer mileage");
        await save({ date: day, mileage: n });
      }}
    >
      <label>
        Reading date
        <input
          type="date"
          required
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      <label>
        Odometer · miles
        <input
          type="number"
          min="0"
          step="any"
          required
          autoFocus
          value={mileage}
          onChange={(e) => setMileage(e.target.value)}
        />
      </label>
      {existing && (
        <button
          type="button"
          className="text-button danger-text"
          onClick={async () => {
            setDeleteError("");
            try {
              await save(null);
            } catch (e: any) {
              setDeleteError(e.message);
            }
          }}
        >
          Delete reading
        </button>
      )}
      {deleteError && (
        <p className="error" role="alert">
          {deleteError}
        </p>
      )}
    </ActionDialog>
  );
}
