import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  CarFront,
  Wrench,
  Package,
  ClipboardList,
  ReceiptText,
  Lightbulb,
  ArrowUpRight,
  Search,
} from "lucide-react";
import { isPrius } from "../shared/catalog.mjs";
import type { GarageState, RecordData } from "./api";
import prius from "./assets/prius.webp";
import { Select } from "./Select";
import { maintenanceCounts } from "../shared/scheduling.mjs";

export const stations = [
  {
    id: "car",
    label: "My Car",
    icon: CarFront,
    x: 51,
    y: 83,
    origin: "50% 75%",
    description: "Every part. Every chapter.",
  },
  {
    id: "tools",
    label: "Tools & Supplies",
    icon: Wrench,
    x: 10,
    y: 65,
    origin: "8% 65%",
    description: "Ready for the next job.",
  },
  {
    id: "parts",
    label: "Car Parts",
    icon: Package,
    x: 88,
    y: 65,
    origin: "92% 55%",
    description: "Know what’s on the shelf.",
  },
  {
    id: "jobs",
    label: "Jobs",
    icon: ClipboardList,
    x: 28,
    y: 33,
    origin: "27% 32%",
    description: "Make the next job easier.",
  },
  {
    id: "transactions",
    label: "Transactions",
    icon: ReceiptText,
    x: 76,
    y: 49,
    origin: "77% 49%",
    description: "Keep track of what goes in.",
  },
  {
    id: "plans",
    label: "Plans",
    icon: Lightbulb,
    x: 72,
    y: 29,
    origin: "72% 29%",
    description: "Room for what comes next.",
  },
] as const;
// The timeline is a view inside My Car rather than a room in the garage, so it
// has a hash of its own but no hotspot.
export type StationId =
  "garage" | "search" | "timeline" | (typeof stations)[number]["id"];
const valid = new Set<string>([
  "garage",
  "search",
  "timeline",
  ...stations.map((s) => s.id),
]);
function readStation(): StationId {
  const value = location.hash.slice(1).split("?")[0];
  return valid.has(value) ? (value as StationId) : "garage";
}
export function useStation() {
  const [station, setStation] = useState<StationId>(readStation);
  useEffect(() => {
    const changed = () => setStation(readStation());
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  const navigate = (next: StationId, query = "") => {
    const hash = next + (query ? "?" + query : "");
    if (location.hash.slice(1) !== hash) location.hash = hash;
    setStation(next);
  };
  return [station, navigate] as const;
}
export function VehicleArtwork({ vehicle }: { vehicle?: RecordData }) {
  const [failed, setFailed] = useState(false);
  return vehicle && isPrius(vehicle) && !failed ? (
    <img
      className="vehicle-artwork"
      src={prius}
      alt="Illustrated blue third-generation Prius"
      onError={() => setFailed(true)}
    />
  ) : (
    <div className="generic-car">
      <svg viewBox="0 0 720 320" aria-hidden="true">
        <path
          d="M60 210 85 150 210 125 300 65 460 65 565 140 650 165 668 235 52 235Z"
          fill="#596b70"
          stroke="#c5c7b8"
          strokeWidth="3"
        />
        <path
          d="m230 128 80-48h138l79 57Z"
          fill="#18242a"
          stroke="#99a9a7"
          strokeWidth="3"
        />
        <path
          d="m378 80 3 148M523 148l-8 82M219 145l-8 84"
          fill="none"
          stroke="#b0bab5"
          strokeWidth="2"
        />
        {[180, 555].map((x) => (
          <g key={x}>
            <circle
              cx={x}
              cy="229"
              r="55"
              fill="#14191b"
              stroke="#7c8888"
              strokeWidth="5"
            />
            <circle
              cx={x}
              cy="229"
              r="31"
              fill="#7a888b"
              stroke="#c1c7c4"
              strokeWidth="5"
            />
          </g>
        ))}
      </svg>
      <span>
        {vehicle
          ? "Generic vehicle illustration"
          : "Your next chapter starts here"}
      </span>
    </div>
  );
}
export function GarageHome({
  state,
  vehicle,
  navigate,
  onVehicle,
  controls,
  onMaintenance,
}: {
  state: GarageState;
  vehicle?: RecordData;
  navigate: (station: StationId) => void;
  onVehicle: (id: string) => void;
  controls: ReactNode;
  onMaintenance: (view: "due" | "upcoming") => void;
}) {
  const { due, soon, unknown } = maintenanceCounts(state, vehicle);
  const counts: Record<string, string> = {
    car: vehicle
      ? due
        ? `${due} maintenance due`
        : soon
          ? `${soon} maintenance due soon`
          : unknown
            ? `${unknown} schedules need information`
            : vehicle.title
      : "Add your first vehicle",
    tools: `${state.inventory.filter((i) => i.type !== "Part").length} tools & supplies`,
    parts: `${state.inventory.filter((i) => i.type === "Part").length} parts recorded`,
    jobs: `${state.jobs.filter((j) => j.status === "In Progress").length} in progress`,
    transactions: `${state.transactions.filter((t) => !t.reversed).length} entries`,
    plans: `${state.plans.length} ideas & future cars`,
  };
  return (
    <main className="garage-home" aria-label="Interactive garage">
      <div className="garage-stage">
        <div className="garage-room" aria-hidden="true" />
        <div className="garage-welcome">
          <span className="eyebrow">YOUR PERSONAL WORKSHOP</span>
          <h1>Welcome to the garage.</h1>
          <p>A place for the work. And everything that comes next.</p>
        </div>
        <aside className="garage-console" aria-label="Garage controls">
          <button
            className="garage-search-launch"
            onClick={() => navigate("search")}
          >
            <Search size={17} />
            Search the garage
            <ArrowUpRight size={15} />
          </button>
          <div className="garage-console-actions">
            <span>WORKSHOP CONTROLS</span>
            {controls}
          </div>
        </aside>
        <button
          className="parked-car"
          aria-label="Explore selected vehicle"
          onClick={() => navigate("car")}
        >
          <VehicleArtwork vehicle={vehicle} />
        </button>
        <nav className="station-hotspots" aria-label="Garage stations">
          {stations.map(({ id, label, icon: Icon, x, y }, index) => {
            const button = (
              <button
                key={id}
                aria-label={label}
                aria-description={counts[id]}
                className={`station-hotspot hotspot-${id}`}
                style={{ "--x": `${x}%`, "--y": `${y}%` } as CSSProperties}
                onClick={() => navigate(id)}
              >
                <span className="station-number">0{index + 1}</span>
                <Icon size={20} />
                <span>
                  <strong>{label}</strong>
                  <small>{counts[id]}</small>
                </span>
                <ArrowUpRight className="station-arrow" size={17} />
              </button>
            );
            return id === "car" ? (
              <div
                className="garage-car-station"
                key={id}
                style={{ "--x": `${x}%`, "--y": `${y}%` } as CSSProperties}
              >
                {button}
                <label className="garage-vehicle-label">
                  PARKED IN YOUR GARAGE
                  <Select
                    aria-label="Select garage vehicle"
                    value={vehicle?.id || ""}
                    onChange={(e) => onVehicle(e.target.value)}
                  >
                    {!vehicle && <option value="">No vehicles yet</option>}
                    {state.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                        {v.status !== "Owned" ? " · " + v.status : ""}
                      </option>
                    ))}
                  </Select>
                </label>
                {vehicle && (
                  <div
                    className="garage-maintenance-alerts"
                    aria-label="Maintenance alerts"
                  >
                    <button onClick={() => onMaintenance("due")}>
                      {due} due
                    </button>
                    <button onClick={() => onMaintenance("upcoming")}>
                      {soon} due soon
                    </button>
                  </div>
                )}
              </div>
            ) : (
              button
            );
          })}
        </nav>
        <div className="garage-caption">
          <span>
            <i className="live-dot" /> YOUR SPACE. YOUR PACE.
          </span>
          <span>Choose a station to get started</span>
        </div>
      </div>
    </main>
  );
}
