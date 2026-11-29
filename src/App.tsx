import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CarFront,
  Wrench,
  Package,
  ReceiptText,
  Lightbulb,
  Search,
  Plus,
  ChevronRight,
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Settings,
  LogOut,
  ShieldCheck,
  Focus,
  RotateCcw,
  Layers,
  CheckCircle2,
  Clock3,
  CalendarDays,
  Pencil,
  Copy,
  Camera,
  ExternalLink,
  X,
  ArrowLeft,
  HardDrive,
  ArrowDownLeft,
  Maximize,
  Trash2,
  History,
  Download,
} from "lucide-react";
import {
  api,
  base,
  money,
  date,
  type RecordData,
  type GarageState,
} from "./api";
import { Editor, ActionDialog } from "./Editor";
import { Select } from "./Select";
import { formatAmount } from "./JobUsage";
import { partInstall } from "./parts";
import {
  spendKind,
  spendKinds,
  jobCost,
  moneyOverview,
} from "../shared/money.mjs";
import InventoryPurchaseDialog from "./InventoryPurchaseDialog";
import { catalog, sources, isPrius, systems } from "../shared/catalog.mjs";
import { GarageHome, stations, useStation, VehicleArtwork } from "./Garage";
import VehicleMap, {
  viewForComponent,
  type VehicleView,
  type VehicleSide,
} from "./VehicleMap";
import { useDialog } from "./useDialog";
import Timeline from "./Timeline";
import {
  maintenanceCounts,
  nextThresholds,
  odometerContext,
} from "../shared/scheduling.mjs";
import { downloadJobsCsv } from "./jobsCsv";
const empty: GarageState = {
  vehicles: [],
  jobs: [],
  inventory: [],
  transactions: [],
  plans: [],
  components: [],
  maintenance: [],
};
const textSearch = (r: RecordData, q: string) =>
  Object.entries(r)
    .filter(
      ([k]) =>
        !["id", "kind", "version", "createdAt", "updatedAt"].includes(k) &&
        !(r.kind === "inventory" && k === "category"),
    )
    .map(([, v]) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase());
export default function App() {
  const [station, navigate] = useStation();
  const [auth, setAuth] = useState<boolean | null>(null),
    [state, setState] = useState<GarageState>(empty),
    [vehicleId, setVehicleId] = useState(""),
    [search, setSearch] = useState(""),
    [selection, setSelection] = useState<RecordData | null>(null),
    [detailAction, setDetailAction] = useState(""),
    [edit, setEdit] = useState<{
      kind: string;
      record?: RecordData;
      initialValues?: Record<string, unknown>;
    } | null>(null),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [settings, setSettings] = useState(false);
  const contentRef = useRef<HTMLElement>(null);
  const previousStation = useRef(station);
  const stationInfo = stations.find(
    (s) => s.id === (station === "timeline" ? "car" : station),
  );
  const selectedVehicle =
    state.vehicles.find((v) => v.id === vehicleId) ||
    state.vehicles.find((v) => v.status === "Owned") ||
    state.vehicles[0];
  const page =
    station === "tools" || station === "parts" ? "inventory" : station;
  async function refresh() {
    const s = await api("/state");
    setState(s);
    return s as GarageState;
  }
  useEffect(() => {
    api("/session")
      .then(async () => {
        await refresh();
        setAuth(true);
      })
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
        setAuth(false);
      });
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    const previous = previousStation.current;
    previousStation.current = station;
    setSelection(null);
    setEdit(null);
    contentRef.current?.scrollTo(0, 0);
    if (station === "garage" && previous !== "garage")
      document
        .querySelector<HTMLButtonElement>(
          previous === "search"
            ? ".garage-search-launch"
            : ".hotspot-" + previous,
        )
        ?.focus({ preventScroll: true });
    else if (station === "search")
      document.querySelector<HTMLInputElement>(".garage-search input")?.focus();
    else if (!document.activeElement?.closest(".garage-search"))
      contentRef.current?.focus({ preventScroll: true });
  }, [station]);
  async function saved(r: RecordData) {
    await refresh();
    setEdit(null);
    setToast("Saved to your garage");
    if (r.kind === "vehicles") setVehicleId(r.id);
    setSelection(r);
    setDetailAction("");
  }
  const open = (r: RecordData) => {
    setDetailAction("");
    setSelection(r);
    if (r.vehicleId) setVehicleId(r.vehicleId);
  };
  if (auth === null) return <div className="loading">Opening your garage…</div>;
  if (!auth)
    return (
      <Login
        onLogin={async () => {
          await refresh();
          setAuth(true);
        }}
        initialError={error}
      />
    );
  const searchResults = search.trim()
    ? Object.values(state)
        .flat()
        .filter((r) => textSearch(r, search))
        .slice(0, 60)
    : [];
  return (
    <div
      className={"garage-app station-" + station}
      style={
        {
          "--station-origin": stationInfo?.origin || "50% 50%",
        } as CSSProperties
      }
    >
      {station === "garage" ? (
        <GarageHome
          onMaintenance={(view) =>
            navigate("timeline", `view=${view}&range=all`)
          }
          state={state}
          vehicle={selectedVehicle}
          navigate={navigate}
          onVehicle={(id) => {
            setVehicleId(id);
            setSelection(null);
          }}
          controls={
            <>
              {document.fullscreenEnabled && (
                <button
                  className="garage-control"
                  aria-label="Toggle fullscreen"
                  title="Toggle fullscreen"
                  onClick={async () => {
                    try {
                      if (document.fullscreenElement)
                        await document.exitFullscreen();
                      else await document.documentElement.requestFullscreen();
                    } catch {
                      setToast("Fullscreen is unavailable in this window");
                    }
                  }}
                >
                  <Maximize size={18} />
                </button>
              )}
              <button
                className="garage-control"
                title="Settings & backups"
                aria-label="Settings and backups"
                onClick={() => setSettings(true)}
              >
                <Settings size={18} />
              </button>
              <button
                className="garage-control"
                title="Sign out"
                aria-label="Sign out"
                onClick={async () => {
                  try {
                    await api("/logout", {});
                    setState(empty);
                    setSelection(null);
                    setAuth(false);
                    navigate("garage");
                  } catch (e: any) {
                    setToast(e.message);
                  }
                }}
              >
                <LogOut size={18} />
              </button>
            </>
          }
        />
      ) : (
        <div className="station-workspace" key={station}>
          <div className="station-scenery" aria-hidden="true" />
          <div className="station-heading">
            <button className="back-garage" onClick={() => navigate("garage")}>
              <ArrowLeft size={17} />
              Back to Garage
            </button>
            <span>
              {stationInfo?.description || "Find your way back to any detail."}
            </span>
            <Select
              aria-label="Go to station"
              value={station === "timeline" ? "car" : station}
              onChange={(e) => navigate(e.target.value as typeof station)}
            >
              <option value="search">Search</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <main ref={contentRef} tabIndex={-1} className="station-content">
            {station === "search" ? (
              <>
                <PageTitle
                  eyebrow="FIND IT AGAIN"
                  title="Garage search"
                  subtitle="Vehicles, components, jobs, learning notes, car parts, tools & supplies, transactions, and plans."
                />
                <div className="garage-search">
                  <Search size={16} />
                  <input
                    aria-label="Search the garage"
                    placeholder="Find anything…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                    }}
                  />
                  {search && (
                    <button
                      className="icon-button"
                      aria-label="Clear search"
                      onClick={() => setSearch("")}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                <div className="search-results">
                  {searchResults.length ? (
                    searchResults.map((r) => (
                      <button
                        key={r.id}
                        className="search-result"
                        onClick={() => open(r)}
                      >
                        <span className="tag">
                          {r.kind === "inventory"
                            ? r.type === "Part"
                              ? "Car Parts"
                              : "Tools & Supplies"
                            : r.kind}
                        </span>
                        <div>
                          <strong>{r.title}</strong>
                          <small>
                            {[
                              r.kind !== "inventory" && r.category,
                              r.status,
                              r.vehicleId
                                ? state.vehicles.find(
                                    (v) => v.id === r.vehicleId,
                                  )?.title
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </div>
                        <ArrowUpRight size={18} />
                      </button>
                    ))
                  ) : (
                    <Empty
                      icon={Search}
                      title={
                        search.trim()
                          ? "Nothing matches yet"
                          : "What are you looking for?"
                      }
                      text="Search above for a part, a job, a note, or a vehicle."
                    />
                  )}
                </div>
              </>
            ) : station === "car" ? (
              <VehiclePage
                state={state}
                vehicle={selectedVehicle}
                onVehicle={(id) => {
                  setVehicleId(id);
                  setSelection(null);
                }}
                onOpen={open}
                onEdit={(r) => setEdit({ kind: r.kind, record: r })}
                onNew={(kind) => setEdit({ kind })}
                onTimeline={() => navigate("timeline")}
                onMaintenance={(view) =>
                  navigate("timeline", `view=${view}&range=all`)
                }
              />
            ) : station === "timeline" ? (
              <Timeline
                key={selectedVehicle?.id}
                state={state}
                vehicle={selectedVehicle}
                onVehicle={(id) => {
                  setVehicleId(id);
                  setSelection(null);
                }}
                onOpen={open}
                onNew={(reminder) =>
                  setEdit({
                    kind: "jobs",
                    initialValues: reminder
                      ? {
                          title: reminder.title,
                          vehicleId: reminder.vehicleId,
                          maintenanceId: reminder.id,
                          plannedDate: reminder.dueDate,
                          plannedMileage: reminder.dueMileage,
                        }
                      : { vehicleId: selectedVehicle?.id },
                  })
                }
                onEdit={(record) => setEdit({ kind: record.kind, record })}
                onStart={async (record) => {
                  try {
                    await api(
                      "/records/" + record.id,
                      {
                        ...record,
                        status: "In Progress",
                        startDate: record.startDate || date(),
                      },
                      "PUT",
                    );
                    await refresh();
                    setToast("Job started");
                  } catch (error: any) {
                    setError(error.message);
                  }
                }}
                onComplete={(record) => {
                  setSelection(record);
                  setDetailAction("Complete job");
                }}
                onBack={() => navigate("car")}
                onChanged={async () => {
                  await refresh();
                  setToast("Saved to your garage");
                }}
              />
            ) : (
              <RecordsPage
                key={station}
                page={page}
                inventoryScope={
                  station === "tools"
                    ? "tools"
                    : station === "parts"
                      ? "parts"
                      : undefined
                }
                state={state}
                onOpen={open}
                onNew={() =>
                  setEdit({
                    kind: page,
                    initialValues:
                      page === "inventory"
                        ? { type: station === "tools" ? "Tool" : "Part" }
                        : undefined,
                  })
                }
              />
            )}
          </main>
        </div>
      )}
      {selection && (
        <Detail
          initialAction={detailAction}
          key={selection.id + ":" + selection.version}
          record={
            Object.values(state)
              .flat()
              .find((r) => r.id === selection.id) || selection
          }
          state={state}
          onClose={() => setSelection(null)}
          onEdit={(r) => setEdit({ kind: r.kind, record: r })}
          onOpen={open}
          onChanged={async (r) => {
            setDetailAction("");
            await refresh();
            if (r) setSelection(r);
            setToast("Garage updated");
          }}
          onDeleted={async () => {
            await refresh();
            setSelection(null);
            setToast("Job deleted");
            requestAnimationFrame(() =>
              contentRef.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
      {edit && (
        <Editor
          key={edit.record?.id || edit.kind}
          {...edit}
          state={state}
          vehicleId={selectedVehicle?.id}
          onClose={() => setEdit(null)}
          onSaved={saved}
        />
      )}
      {settings && <SettingsPanel onClose={() => setSettings(false)} />}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}

function Login({
  onLogin,
  initialError,
}: {
  onLogin: () => Promise<void>;
  initialError: string;
}) {
  const [password, setPassword] = useState(""),
    [error, setError] = useState(initialError),
    [busy, setBusy] = useState(false);
  return (
    <div className="login">
      <div className="login-art">
        <div className="login-wordmark">
          <CarFront size={32} />
          GARAGE LEDGER
        </div>
        <div>
          <span className="eyebrow">A PLACE FOR THE WORK.</span>
          <h1>
            Your cars.
            <br />
            Every detail.
            <br />
            <em>The next chapter.</em>
          </h1>
          <p>
            A personal workspace for the things you drive,
            <br />
            the jobs you do, and what you learn along the way.
          </p>
        </div>
        <span className="login-foot">BUILT FOR YOUR GARAGE</span>
      </div>
      <form
        className="login-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api("/login", { password });
            setPassword("");
            history.replaceState({}, "", base + "/" + location.hash);
            await onLogin();
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <span className="eyebrow">OWNER ACCESS</span>
        <h2>Back to the garage.</h2>
        <p className="muted">Sign in to your private workspace.</p>
        <label>
          Password
          <input
            autoFocus
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Opening…" : "Open garage"}
          <ArrowUpRight size={18} />
        </button>
        <p className="setup-note">
          <ShieldCheck size={15} />
          First visit? On this app’s host, run{" "}
          <code>npm run setup:password</code> to choose your password privately.
        </p>
      </form>
    </div>
  );
}
function PageTitle({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
function Empty({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: any;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: React.ReactNode;
  note: string;
}) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span
      className={"badge " + String(children).toLowerCase().replaceAll(" ", "-")}
    >
      {children}
    </span>
  );
}
function VehiclePage({
  state,
  vehicle,
  onVehicle,
  onOpen,
  onEdit,
  onNew,
  onTimeline,
  onMaintenance,
}: {
  state: GarageState;
  vehicle?: RecordData;
  onVehicle: (id: string) => void;
  onOpen: (r: RecordData) => void;
  onEdit: (r: RecordData) => void;
  onNew: (kind: string) => void;
  onTimeline: () => void;
  onMaintenance: (view: "due" | "upcoming") => void;
}) {
  const [system, setSystem] = useState("All systems"),
    [selected, setSelected] = useState(""),
    [view, setView] = useState<VehicleView>("top"),
    [side, setSide] = useState<VehicleSide>("left"),
    [mapReset, setMapReset] = useState(0),
    [query, setQuery] = useState("");
  useEffect(() => {
    setSelected("");
    setSystem("All systems");
    setView("top");
    setSide("left");
    setQuery("");
  }, [vehicle?.id]);
  if (!vehicle)
    return (
      <>
        <PageTitle
          eyebrow="YOUR WORKSPACE"
          title="My Cars"
          subtitle="A home for everything you drive."
        />
        <Empty
          icon={CarFront}
          title="Your garage starts here"
          text="Add a car now. Fill in the details as you go."
          action={
            <button className="primary" onClick={() => onNew("vehicles")}>
              <Plus size={16} />
              Add vehicle
            </button>
          }
        />
      </>
    );
  const components = state.components.filter((c) => c.vehicleId === vehicle.id);
  const component = components.find((c) => c.key === selected);
  const spec = catalog.find((c) => c.key === selected);
  const jobs = state.jobs.filter((j) => j.vehicleId === vehicle.id);
  const tx = state.transactions.filter(
    (t) =>
      (t.vehicleId === vehicle.id ||
        (!t.vehicleId && jobs.some((j) => j.id === t.jobId))) &&
      !t.reversed,
  );
  const spent = tx.reduce(
    (n, t) =>
      n +
      (t.direction === "Expense"
        ? t.amountCents
        : t.direction === "Refund"
          ? -t.amountCents
          : 0),
    0,
  );
  const maintenance = state.maintenance.filter(
    (m) => m.vehicleId === vehicle.id,
  );
  const counts = maintenanceCounts(state, vehicle);
  const mileageContext = odometerContext(state, vehicle);
  return (
    <>
      <PageTitle
        eyebrow="THE GARAGE"
        title="My Cars"
        subtitle="Know your car. Keep the story. Plan what’s next."
      >
        <button onClick={() => onNew("vehicles")}>
          <Plus size={16} />
          Add vehicle
        </button>
      </PageTitle>
      <div className="vehicle-heading">
        <div className="vehicle-identity">
          <div className="vehicle-miniature">
            <VehicleArtwork vehicle={vehicle} />
          </div>
          <div>
            <div className="vehicle-label">
              <Badge>{vehicle.status}</Badge>
              <span>
                {vehicle.year || "Year unknown"} ·{" "}
                {vehicle.color || "Color unknown"}
              </span>
            </div>
            <h2>{vehicle.title}</h2>
            <p>
              {vehicle.trim || "Trim not recorded"} <span>•</span>{" "}
              {isPrius(vehicle)
                ? "Prius liftback · generation reference"
                : "Generic component map"}
            </p>
          </div>
        </div>
        <div className="actions">
          <Select
            aria-label="Select vehicle"
            value={vehicle.id}
            onChange={(e) => onVehicle(e.target.value)}
          >
            {state.vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
                {v.status !== "Owned" ? ` · ${v.status}` : ""}
              </option>
            ))}
          </Select>
          <button onClick={onTimeline}>
            <History size={15} />
            Timeline
          </button>
          <button onClick={() => onEdit(vehicle)}>
            <Pencil size={15} />
            Edit profile
          </button>
        </div>
      </div>
      <div className="stats-row">
        <Stat
          label="ODOMETER"
          value={
            vehicle.mileage == null ? (
              <span className="unknown">Not recorded</span>
            ) : (
              <>
                {vehicle.mileage.toLocaleString()} <small>mi</small>
              </>
            )
          }
          note="Your latest recorded mileage"
        />
        <Stat
          label="ACTIVE JOBS"
          value={
            jobs.filter((j) => ["Planned", "In Progress"].includes(j.status))
              .length
          }
          note={`${jobs.filter((j) => j.status === "Completed").length} completed in this garage`}
        />
        <Stat
          label="RECORDED EXPENSES"
          value={money(spent)}
          note="Cash expenses less refunds"
        />
        <Stat
          label="MAINTENANCE"
          value={
            <span className="maintenance-counts">
              <button onClick={() => onMaintenance("due")}>
                {counts.due} due
              </button>
              <button onClick={() => onMaintenance("upcoming")}>
                {counts.soon} due soon
              </button>
            </span>
          }
          note={
            counts.unknown
              ? `${counts.unknown} schedules need information`
              : !mileageContext.date || mileageContext.stale
                ? "Update mileage to check your schedule"
                : "Jobs and reminders, counted together"
          }
        />
      </div>
      <section className="workbench">
        <div className="workbench-header">
          <div>
            <span className="live-dot" />
            <strong>Vehicle workbench</strong>
            <span className="muted">Explore by system or part</span>
          </div>
          <button
            className="text-button"
            onClick={() => {
              setSystem("All systems");
              setSelected("");
              setView("top");
              setSide("left");
              setMapReset((value) => value + 1);
            }}
          >
            <RotateCcw size={14} />
            Reset view
          </button>
        </div>
        <div className="workbench-body">
          <div className="model-area">
            <div className="model-controls">
              <label>
                <Layers size={15} />
                <Select
                  aria-label="Isolate system"
                  value={system}
                  onChange={(e) => {
                    setSystem(e.target.value);
                    const first = components.find(
                      (c) => c.system === e.target.value,
                    );
                    if (first) setView(viewForComponent(first.key));
                  }}
                >
                  {systems.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
              </label>
            </div>
            <VehicleMap
              key={`${vehicle.id}:${mapReset}`}
              vehicle={vehicle}
              components={components}
              selected={selected}
              system={system}
              view={view}
              side={side}
              onView={setView}
              onSide={setSide}
              onSelect={setSelected}
            />
          </div>

          <aside className="component-preview">
            {component ? (
              <>
                <span className="eyebrow">
                  {component.system} / SELECTED COMPONENT
                </span>
                <h3>{component.title}</h3>
                <Badge>{component.status}</Badge>
                <p className="component-description">
                  {isPrius(vehicle)
                    ? spec?.description
                    : "Generic location for organizing records. Model-specific construction and fitment have not been verified."}
                </p>
                <dl>
                  <dt>Installed part</dt>
                  <dd>
                    {component.partNumber ||
                      (component.partOrigin === "Factory stock (default)"
                        ? component.partOrigin
                        : "Not recorded")}
                  </dd>
                  <dt>Brand</dt>
                  <dd>
                    {component.brand ||
                      (component.partOrigin === "Factory stock (default)"
                        ? `${vehicle.make || "Manufacturer"} OEM (default)`
                        : "Not recorded")}
                  </dd>
                  <dt>Last installation</dt>
                  <dd>{component.installationDate || "History unknown"}</dd>
                </dl>
                <button className="primary" onClick={() => onOpen(component)}>
                  Component record
                  <ArrowUpRight size={15} />
                </button>
                <button
                  className="text-button"
                  onClick={() => onEdit(component)}
                >
                  Record known details
                </button>
              </>
            ) : (
              <>
                <span className="eyebrow">BUILT AROUND YOUR CAR</span>
                <div className="component-icon">
                  <Focus size={35} />
                </div>
                <h3>Every part has a story.</h3>
                <p>
                  Select a component on the map or search below to see what’s
                  installed, its history, and related work.
                </p>
                <div className="tip">
                  <Layers size={18} />
                  <span>Choose a view or filter by system to find a part.</span>
                </div>
              </>
            )}
            <div className="geometry-note">
              Reference layout, not a repair diagram. Dimensions and individual
              shapes are simplified. Verify fitment and safe procedures before
              work.
            </div>
          </aside>
        </div>
      </section>
      <div className="vehicle-lower">
        <section className="card component-browser">
          <div className="section-title">
            <h3>
              Component directory{" "}
              <span className="count">{components.length}</span>
            </h3>
            <span className="muted">
              Left / right viewed from the driver’s seat
            </span>
          </div>
          <div className="filter-search">
            <Search size={16} />
            <input
              aria-label="Search components"
              placeholder="Find a seat, mirror, filter, rotor…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="component-list">
            {components
              .filter(
                (c) =>
                  (system === "All systems" || system === c.system) &&
                  textSearch(c, query),
              )
              .sort(
                (a, b) =>
                  a.system.localeCompare(b.system) ||
                  a.title.localeCompare(b.title),
              )
              .map((c) => (
                <button
                  className={
                    selected === c.key
                      ? "component-row selected"
                      : "component-row"
                  }
                  key={c.id}
                  aria-label={c.title}
                  aria-description={c.system + " · " + c.status}
                  onClick={() => {
                    setSelected(c.key);
                    setView(viewForComponent(c.key));
                    onOpen(c);
                  }}
                >
                  <span className="component-dot" />
                  <span>
                    <strong>{c.title}</strong>
                    <small>
                      {c.system}
                      {c.partOrigin === "Factory stock (default)" &&
                        " · Factory stock"}
                    </small>
                  </span>
                  <Badge>{c.status}</Badge>
                  <ChevronRight size={14} />
                </button>
              ))}
          </div>
        </section>
        <div className="right-stack">
          <section className="card">
            <div className="section-title">
              <h3>Maintenance</h3>
              <button
                className="text-button"
                onClick={() => onNew("maintenance")}
              >
                <Plus size={15} />
                Add
              </button>
            </div>
            {maintenance.length ? (
              maintenance.map((m) => (
                <button
                  className="reminder"
                  key={m.id}
                  onClick={() => onOpen(m)}
                >
                  <CalendarDays size={18} />
                  <span>
                    <strong>{m.title}</strong>
                    <small>
                      {[
                        m.dueDate,
                        m.dueMileage != null
                          ? `${m.dueMileage.toLocaleString()} mi`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" or ") || "No threshold set"}
                    </small>
                  </span>
                  <Badge>{m.dueStatus}</Badge>
                </button>
              ))
            ) : (
              <div className="mini-empty">
                <Clock3 size={24} />
                <p>No maintenance schedule yet.</p>
                <small>Add reminders using dates, mileage, or both.</small>
              </div>
            )}
          </section>
          <section className="card">
            <div className="section-title">
              <h3>Vehicle record</h3>
              <button className="text-button" onClick={() => onOpen(vehicle)}>
                View profile
                <ArrowUpRight size={14} />
              </button>
            </div>
            <dl>
              <dt>VIN</dt>
              <dd>{vehicle.vin || "Not recorded"}</dd>
              <dt>Purchase</dt>
              <dd>{vehicle.purchaseDate || "Not recorded"}</dd>
              <dt>Condition</dt>
              <dd>{vehicle.condition || "Unknown"}</dd>
            </dl>
          </section>
          <section className="card reference-card">
            <h3>Reference, kept separate.</h3>
            <p>
              Your records describe your car. Manufacturer sources describe the
              model family; no trim or service history has been assumed.
            </p>
            <a href={sources.erg.url} target="_blank" rel="noreferrer">
              Toyota generation guide
              <ExternalLink size={13} />
            </a>
            <a href={sources.specs.url} target="_blank" rel="noreferrer">
              2013 model information
              <ExternalLink size={13} />
            </a>
          </section>
        </div>
      </div>
    </>
  );
}
function RecordsPage({
  page,
  inventoryScope,
  state,
  onOpen,
  onNew,
}: {
  page: string;
  inventoryScope?: "tools" | "parts";
  state: GarageState;
  onOpen: (r: RecordData) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState(""),
    [vehicle, setVehicle] = useState(""),
    [location, setLocation] = useState(""),
    [category, setCategory] = useState(""),
    [status, setStatus] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [sort, setSort] = useState<{ col: number; desc: boolean } | null>(null);
  const isParts = page === "inventory" && inventoryScope === "parts";
  const showPlannedMileage = page === "jobs" && status === "Planned";
  const selectJobStatus = (nextStatus: string) => {
    setStatus(nextStatus);
    if (nextStatus !== "Planned" && sort?.col === 4) setSort(null);
  };
  const inventory = state.inventory.filter((r) =>
    isParts ? r.type === "Part" : r.type !== "Part",
  );
  const installed = new Set(
    isParts
      ? inventory.filter((r) => partInstall(r, state)).map((r) => r.id)
      : [],
  );
  useEffect(() => {
    setQuery("");
    setVehicle("");
    setLocation("");
    setCategory("");
    setStatus("");
    setFrom("");
    setTo("");
    setSort(null);
  }, [page, inventoryScope]);
  const descriptions: Record<string, [string, string, string]> = {
    jobs: [
      "Jobs",
      "From the first plan to the lessons worth keeping.",
      "New job",
    ],
    inventory: [
      isParts ? "Car Parts" : "Tools & Supplies",
      isParts
        ? "Replacement parts for your cars, ready on the shelf."
        : "Your tools, supplies, and everything else that equips the garage.",
      isParts ? "Add part" : "Add item",
    ],
    transactions: [
      "Transactions",
      "A clear record of what went in, what went out, and where it went.",
      "Record transaction",
    ],
    plans: [
      "Plans",
      "Future cars, possibilities, and ideas worth coming back to.",
      "New plan",
    ],
  };
  const [title, subtitle, action] = descriptions[page];
  const rows = (page === "inventory" ? inventory : state[page] || []).filter(
    (r) =>
      textSearch(r, query) &&
      (!vehicle ||
        r.vehicleId === vehicle ||
        (page === "transactions" &&
          !r.vehicleId &&
          state.jobs.find((j) => j.id === r.jobId)?.vehicleId === vehicle)) &&
      (!category || r.category === category) &&
      (!location || r.location === location) &&
      (isParts
        ? // Car Parts opens on the shelf; parts used up by jobs are Installed.
          status === "All" ||
          (status === "Installed"
            ? installed.has(r.id)
            : !installed.has(r.id) &&
              (status === "In Stock"
                ? r.quantity > 0
                : status === "Out of Stock"
                  ? r.quantity <= 0
                  : true))
        : !status || (r.status || r.type || r.direction) === status) &&
      (!from || (r.date || r.plannedDate || r.createdAt) >= from) &&
      (!to || (r.date || r.plannedDate || r.createdAt).slice(0, 10) <= to),
  );
  const vehicleTitle = (r: RecordData) =>
    state.vehicles.find(
      (v) =>
        v.id ===
        (r.vehicleId ||
          (page === "transactions"
            ? state.jobs.find((j) => j.id === r.jobId)?.vehicleId
            : "")),
    )?.title;
  // What each column sorts by; blanks always sort last.
  const sortValue = (r: RecordData, col: number): string | number | null => {
    if (col === 0) return r.title.toLowerCase();
    if (col === 1)
      return (
        [
          page === "inventory" && !isParts ? r.type : vehicleTitle(r),
          page === "inventory" ? r.location : r.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase() || null
      );
    if (col === 2)
      return page === "jobs"
        ? ["Planned", "In Progress", "Completed", "Cancelled"].indexOf(r.status)
        : page === "inventory"
          ? r.quantity
          : (r.direction === "Expense" ? -1 : 1) * r.amountCents;
    if (col === 4) return r.plannedMileage ?? null;
    return page === "inventory"
      ? r.unitCostCents
      : r.date || r.completionDate || r.plannedDate || null;
  };
  if (sort)
    rows.sort((a, b) => {
      const x = sortValue(a, sort.col),
        y = sortValue(b, sort.col);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      const order = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -order : order;
    });
  // First click sorts ascending, the second descending, the third restores
  // the original order.
  const sortHeader = (col: number, label: string) => (
    <span>
      <button
        type="button"
        className="sort-header"
        aria-label={
          `Sort by ${label.toLowerCase()}` +
          (sort?.col === col
            ? sort.desc
              ? ", sorted descending"
              : ", sorted ascending"
            : "")
        }
        onClick={() =>
          setSort(
            sort?.col !== col
              ? { col, desc: false }
              : sort.desc
                ? null
                : { col, desc: true },
          )
        }
      >
        {label}
        {sort?.col === col ? (
          sort.desc ? (
            <ArrowDown size={12} aria-hidden="true" />
          ) : (
            <ArrowUp size={12} aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown size={12} aria-hidden="true" className="idle" />
        )}
      </button>
    </span>
  );
  const statuses =
    page === "jobs"
      ? ["Planned", "In Progress", "Completed", "Cancelled"]
      : page === "inventory"
        ? isParts
          ? ["In Stock", "Out of Stock", "Installed", "All"]
          : ["Tool", "Supply", "Miscellaneous"]
        : page === "transactions"
          ? ["Expense", "Income", "Refund"]
          : [];
  return (
    <>
      <PageTitle
        eyebrow={page === "plans" ? "LOOKING AHEAD" : "YOUR WORKSPACE"}
        title={title}
        subtitle={subtitle}
      >
        {page === "jobs" && (
          <button
            onClick={() => downloadJobsCsv(rows, state)}
            disabled={!rows.length}
            title="Export the jobs shown, using the current filters and sort order"
          >
            <Download size={16} />
            Export CSV
          </button>
        )}
        <button className="primary" onClick={onNew}>
          <Plus size={16} />
          {action}
        </button>
      </PageTitle>
      {page === "transactions" && <ExpenseSummary rows={rows} state={state} />}
      {page === "inventory" && (
        <div className="stats-row inventory-summary">
          {isParts ? (
            <>
              <Stat
                label="On the shelf"
                value={inventory.length - installed.size}
                note="Part records not yet installed"
              />
              <Stat
                label="In stock"
                value={inventory.filter((r) => r.quantity > 0).length}
                note="Parts with available stock"
              />
              <Stat
                label="Installed"
                value={installed.size}
                note="Used up by completed jobs"
              />
            </>
          ) : (
            <>
              <Stat
                label="Tools"
                value={inventory.filter((r) => r.type === "Tool").length}
                note="Reusable equipment"
              />
              <Stat
                label="Supplies"
                value={inventory.filter((r) => r.type === "Supply").length}
                note="Consumables for your jobs"
              />
              <Stat
                label="Other"
                value={
                  inventory.filter((r) => r.type === "Miscellaneous").length
                }
                note="Other garage items"
              />
            </>
          )}
        </div>
      )}
      {page === "jobs" && (
        <div className="status-tabs">
          <button
            className={!status ? "active" : ""}
            onClick={() => selectJobStatus("")}
          >
            All jobs <span>{state.jobs.length}</span>
          </button>
          {statuses.map((s) => (
            <button
              className={status === s ? "active" : ""}
              key={s}
              onClick={() => selectJobStatus(s)}
            >
              {s}
              <span>{state.jobs.filter((j) => j.status === s).length}</span>
            </button>
          ))}
        </div>
      )}
      {page === "inventory" && (
        <div className="status-tabs">
          <button
            className={!status ? "active" : ""}
            onClick={() => setStatus("")}
          >
            {isParts ? "On the Shelf" : "All Tools & Supplies"}
          </button>
          {statuses.map((s) => (
            <button
              className={status === s ? "active" : ""}
              key={s}
              onClick={() => setStatus(s)}
            >
              {s === "All"
                ? "All Parts"
                : isParts || s === "Miscellaneous"
                  ? s
                  : s === "Supply"
                    ? "Supplies"
                    : s + "s"}
            </button>
          ))}
        </div>
      )}
      <div className="filters">
        <div className="filter-search">
          <Search size={16} />
          <input
            aria-label={"Search " + title}
            placeholder={
              page === "jobs"
                ? "Search jobs, notes, lessons…"
                : "Search " + title.toLowerCase() + "…"
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {page === "inventory" && !isParts ? (
          <Select
            aria-label="Filter by storage location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="">All locations</option>
            {[...new Set(inventory.map((r) => r.location).filter(Boolean))]
              .sort()
              .map((l) => (
                <option key={l}>{l}</option>
              ))}
          </Select>
        ) : (
          <Select
            aria-label="Filter by vehicle"
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value)}
          >
            <option value="">All vehicles</option>
            {state.vehicles.map((v) => (
              <option value={v.id} key={v.id}>
                {v.title}
              </option>
            ))}
          </Select>
        )}
        {page !== "inventory" && (
          <Select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {[
              ...new Set(state[page].map((r) => r.category).filter(Boolean)),
            ].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        )}
        {page === "transactions" && (
          <Select
            aria-label="Transaction type"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All types</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        )}
        {page !== "inventory" && (
          <>
            <label className="date-filter">
              From
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="date-filter">
              To
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </>
        )}
      </div>
      {page === "plans" && (
        <p className="section-note">
          <Lightbulb size={16} />
          Keep ideas here. When you plan actual work, create a job in Jobs.
        </p>
      )}
      {rows.length ? (
        <div
          className={
            page === "plans"
              ? "plan-grid"
              : showPlannedMileage
                ? "record-table planned-jobs-table"
                : "record-table"
          }
        >
          {page !== "plans" && (
            <div className="table-head">
              {sortHeader(
                0,
                page === "jobs"
                  ? "JOB"
                  : page === "inventory"
                    ? isParts
                      ? "PART"
                      : "ITEM"
                    : "TRANSACTION",
              )}
              {sortHeader(
                1,
                page === "inventory"
                  ? isParts
                    ? "VEHICLE / SHELF"
                    : "TYPE / LOCATION"
                  : "VEHICLE / CATEGORY",
              )}
              {sortHeader(
                2,
                page === "jobs"
                  ? "STATUS"
                  : page === "inventory"
                    ? "AVAILABLE"
                    : "AMOUNT",
              )}
              {sortHeader(3, page === "inventory" ? "UNIT COST" : "DATE")}
              {showPlannedMileage && sortHeader(4, "PLANNED MILEAGE")}
              <span />
            </div>
          )}
          {rows.map((r) =>
            page === "plans" ? (
              <button
                key={r.id}
                className="plan-card"
                onClick={() => onOpen(r)}
              >
                <div className="plan-icon">
                  <Lightbulb size={22} />
                  <ArrowUpRight size={16} />
                </div>
                <span className="eyebrow">{r.category || "IDEA"}</span>
                <h3>{r.title}</h3>
                <p>{r.notes || "Room for a new possibility."}</p>
                <footer>
                  <span>
                    {r.budgetCents != null
                      ? money(r.budgetCents) + " budget"
                      : "No budget set"}
                  </span>
                  {r.convertedVehicleId && <Badge>In garage</Badge>}
                </footer>
              </button>
            ) : (
              <button
                key={r.id}
                className={"table-row " + (r.reversed ? "reversed" : "")}
                onClick={() => onOpen(r)}
              >
                <span>
                  <strong>{r.title}</strong>
                  <small>
                    {page === "jobs"
                      ? r.description
                      : page === "inventory"
                        ? [r.brand, r.partNumber].filter(Boolean).join(" · ")
                        : r.vendor}
                    {r.reversed ? " · Reversed" : ""}
                  </small>
                </span>
                <span>
                  {page === "inventory"
                    ? isParts
                      ? state.vehicles.find((v) => v.id === r.vehicleId)
                          ?.title || "No vehicle assigned"
                      : r.type
                    : state.vehicles.find(
                        (v) =>
                          v.id ===
                          (r.vehicleId ||
                            state.jobs.find((j) => j.id === r.jobId)
                              ?.vehicleId),
                      )?.title || "Garage-wide"}
                  <small>
                    {page === "inventory"
                      ? r.location || "Location not set"
                      : r.category || "Uncategorized"}
                  </small>
                </span>
                <span>
                  {page === "jobs" ? (
                    <Badge>{r.status}</Badge>
                  ) : page === "inventory" && installed.has(r.id) ? (
                    <>
                      <Badge>Installed</Badge>
                      <small>
                        {partInstall(r, state)?.component?.title ||
                          partInstall(r, state)?.job.title}
                      </small>
                    </>
                  ) : page === "inventory" ? (
                    <strong>
                      {formatAmount(r.quantity)}{" "}
                      <small className="inline">{r.unit}</small>
                    </strong>
                  ) : (
                    <>
                      <strong
                        className={r.direction === "Expense" ? "" : "positive"}
                      >
                        {r.direction === "Expense" ? "−" : "+"}
                        {money(r.amountCents)}
                      </strong>
                      <small>{r.direction}</small>
                    </>
                  )}
                </span>
                <span className="muted">
                  {page === "inventory"
                    ? money(r.unitCostCents)
                    : r.date ||
                      r.completionDate ||
                      r.plannedDate ||
                      (showPlannedMileage ? "—" : "Not scheduled")}
                </span>
                {showPlannedMileage && (
                  <span className="muted planned-mileage">
                    {r.plannedMileage == null
                      ? "—"
                      : `${r.plannedMileage.toLocaleString()} mi`}
                  </span>
                )}
                <ChevronRight size={16} />
              </button>
            ),
          )}
        </div>
      ) : (
        <Empty
          icon={
            page === "jobs"
              ? Wrench
              : page === "inventory"
                ? Package
                : page === "plans"
                  ? Lightbulb
                  : ReceiptText
          }
          title={
            query || vehicle || location || category || status || from || to
              ? "No matching records"
              : `Your ${title.toLowerCase()} start here`
          }
          text={
            page === "jobs"
              ? "Plan the next repair or document work you have done."
              : page === "inventory"
                ? isParts
                  ? "Add a replacement part, assign its vehicle, and keep track of shelf stock."
                  : "Add tools, supplies, and other garage items you own or purchase."
                : page === "plans"
                  ? "Save a future car, a restoration idea, or a possibility."
                  : "Record real spending when you are ready. No example transactions are included."
          }
          action={
            <button onClick={onNew}>
              <Plus size={15} />
              {action}
            </button>
          }
        />
      )}
    </>
  );
}
function ExpenseSummary({
  rows,
  state,
}: {
  rows: RecordData[];
  state: GarageState;
}) {
  const [group, setGroup] = useState("kind");
  const overview = moneyOverview(state);
  const active = rows.filter((t) => !t.reversed);
  const expenses = active
    .filter((t) => t.direction === "Expense")
    .reduce((a, t) => a + t.amountCents, 0);
  const refunds = active
    .filter((t) => t.direction === "Refund")
    .reduce((a, t) => a + t.amountCents, 0);
  const income = active
    .filter((t) => t.direction === "Income")
    .reduce((a, t) => a + t.amountCents, 0);
  const groups: Record<string, number> = {};
  active
    .filter((t) => t.direction !== "Income")
    .forEach((t) => {
      const k =
        group === "kind"
          ? spendKind(t, state)
          : group === "month"
            ? t.date.slice(0, 7)
            : group === "vehicle"
              ? state.vehicles.find(
                  (v) =>
                    v.id ===
                    (t.vehicleId ||
                      state.jobs.find((j) => j.id === t.jobId)?.vehicleId),
                )?.title || "Garage-wide"
              : group === "job"
                ? state.jobs.find((j) => j.id === t.jobId)?.title ||
                  (t.jobId ? "Deleted job" : "No job")
                : t.category || "Uncategorized";
      groups[k] =
        (groups[k] || 0) +
        (t.direction === "Refund" ? -t.amountCents : t.amountCents);
    });
  const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <section className="card money-overview" aria-label="Maintenance money">
        <div className="section-title">
          <h3>Maintenance money · all time</h3>
        </div>
        <div className="stats-row">
          <Stat
            label="MAINTENANCE COST"
            value={money(overview.maintenance)}
            note={
              `Parts, supplies & fees used on ${overview.jobs} completed job${overview.jobs === 1 ? "" : "s"}` +
              (overview.missing
                ? ` · ${overview.missing} item${overview.missing === 1 ? "" : "s"} with no cost`
                : "") +
              ` · ${money(overview.onShelf)} still on the shelf`
            }
          />
          <Stat
            label="TOOLS BOUGHT"
            value={money(overview.toolsBought)}
            note="One-time cost of reusable tools and equipment"
          />
          <Stat
            label="SAVED VS. A SHOP"
            value={money(overview.saved)}
            note={
              `Across ${overview.quotedJobs} job${overview.quotedJobs === 1 ? "" : "s"} with a shop price` +
              (overview.unquotedJobs
                ? ` · ${overview.unquotedJobs} completed without one`
                : "")
            }
          />
          <Stat
            label="TOOL PAYBACK"
            value={
              overview.toolPayoff >= 0
                ? "Paid off"
                : money(-overview.toolPayoff) + " to go"
            }
            note={
              overview.toolPayoff >= 0
                ? `Savings exceed tool spending by ${money(overview.toolPayoff)}`
                : "Savings still needed to cover your tools"
            }
          />
        </div>
      </section>
      <div className="stats-row">
        <Stat
          label="EXPENSES"
          value={money(expenses)}
          note="Posted cash outflows"
        />
        <Stat
          label="REFUNDS"
          value={money(refunds)}
          note="Money returned to you"
        />
        <Stat
          label="NET INVESTMENT"
          value={money(expenses - refunds)}
          note="Expenses less refunds"
        />
        <Stat
          label={income ? "NET RESULT" : "REVENUE"}
          value={money(income ? income - expenses + refunds : income)}
          note={
            income ? "Income less net investment" : "Ready for future sales"
          }
        />
      </div>
      <section className="card expense-breakdown">
        <div className="section-title">
          <h3>Where it goes</h3>
          <Select
            aria-label="Group expenses"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="kind">By spending type</option>
            <option value="category">By category</option>
            <option value="vehicle">By vehicle</option>
            <option value="job">By job</option>
            <option value="month">Over time</option>
          </Select>
        </div>
        {sorted.length ? (
          <div className="bar-list">
            {sorted.map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <div className="bar-track">
                  <i
                    style={{
                      width:
                        (Math.max(0, value) /
                          Math.max(1, ...sorted.map((t) => t[1]))) *
                          100 +
                        "%",
                    }}
                  />
                </div>
                <strong>{money(value)}</strong>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            Your expense breakdown will appear after the first transaction.
          </p>
        )}
        <small className="muted">
          Summaries follow the filters below. Reversed entries are excluded. Job
          allocations never add cash expenses.
        </small>
      </section>
    </>
  );
}
function Detail({
  record: r,
  state,
  onClose,
  onEdit,
  onOpen,
  onChanged,
  onDeleted,
  initialAction = "",
}: {
  record: RecordData;
  state: GarageState;
  onClose: () => void;
  onEdit: (r: RecordData) => void;
  onOpen: (r: RecordData) => void;
  onChanged: (r?: RecordData) => Promise<void>;
  onDeleted: () => Promise<void>;
  initialAction?: string;
}) {
  const dialogRef = useDialog(onClose);
  const [detail, setDetail] = useState<any>(null),
    [error, setError] = useState(""),
    [action, setAction] = useState(initialAction),
    [purchaseOpen, setPurchaseOpen] = useState(false),
    [reason, setReason] = useState(""),
    [delta, setDelta] = useState(""),
    [completionDate, setCompletionDate] = useState(date()),
    [mileage, setMileage] = useState(r.completionMileage ?? ""),
    [reminders, setReminders] = useState<string[]>([]),
    [createNextJob, setCreateNextJob] = useState(true),
    [uploading, setUploading] = useState(false),
    [commandKey, setCommandKey] = useState(crypto.randomUUID());
  const usage: { u: any; item?: RecordData }[] = (r.usage || []).map(
    (u: any) => ({
      u,
      item: state.inventory.find((t) => t.id === u.itemId),
    }),
  );
  const consumed = usage.filter((x) => x.item?.type !== "Tool");
  const cost = jobCost(r, state);
  const linkedReminder = state.maintenance.find(
    (reminder) => reminder.id === r.maintenanceId,
  );
  const recurringReminder =
    linkedReminder &&
    (linkedReminder.intervalMonths || linkedReminder.intervalMiles)
      ? linkedReminder
      : null;
  const nextSchedule = recurringReminder
    ? nextThresholds(
        recurringReminder,
        completionDate,
        mileage === "" ? null : Number(mileage),
      )
    : null;
  const install = r.kind === "inventory" ? partInstall(r, state) : null;
  const toolsUsed = usage.filter((x) => x.item?.type === "Tool");
  async function reload() {
    try {
      setDetail(await api("/records/" + encodeURIComponent(r.id)));
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    reload();
  }, [r.id, r.version]);
  async function run(fn: () => Promise<RecordData>) {
    try {
      const next = await fn();
      await onChanged(next);
      setAction("");
      await reload();
    } catch (e: any) {
      setError(e.message);
    }
  }
  const item = state.inventory.find((i) => i.id === r.currentItemId),
    vehicle = state.vehicles.find((v) => v.id === r.vehicleId),
    source =
      r.kind === "components" ? catalog.find((c) => c.key === r.key) : null;
  const relationButton = (record: RecordData | undefined) =>
    record ? (
      <button
        className="related-link"
        key={record.id}
        onClick={() => onOpen(record)}
      >
        <span>
          <small>
            {record.kind === "inventory"
              ? record.type === "Part"
                ? "Car Parts"
                : "Tools & Supplies"
              : record.kind}
          </small>
          {record.title}
        </span>
        <ArrowUpRight size={15} />
      </button>
    ) : null;
  const linkedTransactions = state.transactions.filter(
    (t) => t.jobId === r.id || t.itemId === r.id || t.vehicleId === r.id,
  );
  const jobButton = (id: string) =>
    id
      ? relationButton(state.jobs.find((j) => j.id === id)) || (
          <span className="muted">Deleted job</span>
        )
      : null;
  const recordedPurchases = linkedTransactions.filter(
    (t) => t.itemId === r.id && t.direction === "Expense" && !t.reversed,
  );
  const linkedJobs = state.jobs.filter(
    (j) =>
      j.vehicleId === r.id ||
      j.componentIds.includes(r.id) ||
      j.usage.some((u: any) => u.itemId === r.id || u.componentId === r.id),
  );
  const startAction = (s: string) => {
    setCommandKey(crypto.randomUUID());
    setAction(s);
    setReason("");
    setError("");
    setCreateNextJob(true);
  };
  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        ref={dialogRef}
        tabIndex={-1}
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={r.title}
      >
        <header>
          <button className="text-button" onClick={onClose}>
            <ArrowLeft size={16} />
            Back to workspace
          </button>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close record"
          >
            <X />
          </button>
        </header>
        <div className="detail-scroll">
          <div className="eyebrow">
            {r.kind === "inventory"
              ? r.type === "Part"
                ? "CAR PARTS"
                : "TOOLS & SUPPLIES"
              : r.kind.toUpperCase()}
            {r.system ? " / " + r.system : ""}
          </div>
          <h2>{r.title}</h2>
          <div className="detail-meta">
            {r.status && <Badge>{r.status}</Badge>}
            {r.kind !== "inventory" && r.category && <span>{r.category}</span>}
            {vehicle && <span>{vehicle.title}</span>}
          </div>
          <div className="detail-actions">
            {r.kind !== "transactions" && (
              <button onClick={() => onEdit(r)}>
                <Pencil size={15} />
                Edit details
              </button>
            )}
            {r.kind === "jobs" && (
              <>
                <button
                  onClick={() =>
                    run(() =>
                      api(
                        "/jobs/" + r.id + "/repeat",
                        {},
                        undefined,
                        commandKey,
                      ),
                    )
                  }
                >
                  <Copy size={15} />
                  Repeat job
                </button>
                {["Planned", "In Progress"].includes(r.status) && (
                  <button
                    className="primary"
                    onClick={() => startAction("Complete job")}
                  >
                    <CheckCircle2 size={15} />
                    Complete job
                  </button>
                )}
                {r.status === "Completed" && (
                  <button onClick={() => startAction("Reopen for correction")}>
                    Reopen for correction
                  </button>
                )}
                <button
                  className="danger"
                  onClick={() => startAction("Delete job")}
                >
                  <Trash2 size={15} />
                  Delete job
                </button>
              </>
            )}
            {r.kind === "inventory" && (
              <>
                <button
                  className="primary"
                  disabled={!detail}
                  onClick={() => setPurchaseOpen(true)}
                >
                  <ReceiptText size={15} />
                  {recordedPurchases.length
                    ? "Record another purchase"
                    : "Record purchase"}
                </button>
                <button onClick={() => startAction("Adjust stock")}>
                  Adjust stock
                </button>
              </>
            )}
            {r.kind === "transactions" && !r.reversed && (
              <button onClick={() => startAction("Reverse transaction")}>
                Reverse transaction
              </button>
            )}
            {r.kind === "plans" && !r.convertedVehicleId && (
              <button
                className="primary"
                onClick={() => startAction("Move into My Cars")}
              >
                <CarFront size={15} />
                Move into My Cars
              </button>
            )}
          </div>
          {error && <p className="error">{error}</p>}
          {r.kind === "components" && (
            <>
              <section className="detail-section">
                <h3>Installed part</h3>
                <dl>
                  <dt>Part setup</dt>
                  <dd>{r.partOrigin || "Unknown"}</dd>
                  <dt>Brand / part number</dt>
                  <dd>
                    {[r.brand, r.partNumber].filter(Boolean).join(" · ") ||
                      (r.partOrigin === "Factory stock (default)"
                        ? `${vehicle?.make || "Manufacturer"} OEM (default)`
                        : "Not recorded")}
                  </dd>
                  <dt>Installed</dt>
                  <dd>
                    {r.installationDate || "Unknown"}
                    {r.installationMileage != null
                      ? ` · ${r.installationMileage.toLocaleString()} mi`
                      : ""}
                  </dd>
                  <dt>Purchased</dt>
                  <dd>{r.purchaseDate || "Unknown"}</dd>
                  <dt>Allocation cost</dt>
                  <dd>{money(r.costCents)}</dd>
                </dl>
                {r.partOrigin === "Factory stock (default)" && (
                  <p className="muted">
                    Factory-stock baseline. Update this when you identify or
                    replace a part. Exact part numbers are not recorded yet.
                  </p>
                )}
                {relationButton(item)}
                {jobButton(r.currentJobId)}
              </section>
              {source && (
                <section className="reference-box">
                  <span className="eyebrow">
                    MANUFACTURER / MODEL REFERENCE
                  </span>
                  <p>
                    {isPrius(vehicle)
                      ? source.description
                      : "Generic position; vehicle-specific construction and fitment unverified."}
                  </p>
                  <a
                    href={sources[source.reference as keyof typeof sources].url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {sources[source.reference as keyof typeof sources].title}
                    <ExternalLink size={13} />
                  </a>
                  <small>
                    Simplified geometry and approximate placement. This does not
                    describe the condition of your installed part.
                  </small>
                </section>
              )}
            </>
          )}
          {r.kind === "vehicles" && (
            <section className="detail-section">
              <h3>Vehicle profile</h3>
              <dl>
                {[
                  [
                    "Year / make / model",
                    [r.year, r.make, r.model].filter(Boolean).join(" "),
                  ],
                  ["Trim", r.trim],
                  ["Color", r.color],
                  ["VIN", r.vin],
                  ["Plate", r.plate],
                  [
                    "Odometer",
                    r.mileage == null ? "" : `${r.mileage.toLocaleString()} mi`,
                  ],
                  ["Condition", r.condition],
                  ["Engine", r.engine],
                  ["Transmission", r.transmission],
                  ["Fuel", r.fuel],
                  ["Purchase date", r.purchaseDate],
                  ["Purchase price", money(r.purchasePriceCents)],
                  ["Seller", r.seller],
                  ["Registration", r.registrationDate],
                  ["Insurance", r.insurance],
                  ["Sale date", r.saleDate],
                  ["Sale price", money(r.salePriceCents)],
                  ["Buyer", r.buyer],
                ].map(([k, v]) => (
                  <Pair key={k} label={k} value={v} />
                ))}
              </dl>
            </section>
          )}
          {r.kind === "inventory" && (
            <section className="detail-section">
              <h3>
                {install
                  ? "Installed"
                  : r.type === "Part"
                    ? "Part on the shelf"
                    : "Workshop stock"}
              </h3>
              {install && (
                <div className="tip install-tip">
                  <p>
                    Off the shelf: installed
                    {install.component
                      ? ` at ${install.component.title}`
                      : ""}{" "}
                    by a completed job
                    {install.job.completionDate
                      ? ` on ${install.job.completionDate}`
                      : ""}
                    . Recording a new purchase puts it back on the shelf.
                  </p>
                  {relationButton(install.job)}
                  {relationButton(install.component)}
                </div>
              )}
              <div className="quantity-display">
                {formatAmount(r.quantity)}
                <span>
                  {r.unit}
                  {install ? " left" : ""}
                </span>
              </div>
              <dl>
                {[
                  ["Type", r.type],
                  [
                    r.type === "Part" ? "Shelf / bin" : "Storage location",
                    r.location,
                  ],
                  ["Condition", r.condition],
                  ["Brand", r.brand],
                  [
                    r.type === "Part" ? "Part number" : "Model / reference",
                    r.partNumber,
                  ],
                  ["Unit allocation", money(r.unitCostCents)],
                  ["Purchase date", r.purchaseDate],
                  ["Vendor", r.vendor],
                ].map(([k, v]) => (
                  <Pair key={k} label={k} value={v} />
                ))}
              </dl>
              {r.type === "Tool" && (
                <p className="tip">
                  Reusable tool: completing jobs never consumes this item.
                </p>
              )}
            </section>
          )}
          {r.kind === "transactions" && (
            <section className="detail-section">
              <div className="quantity-display">
                {money(r.amountCents)}
                <span>
                  {r.direction}
                  {r.reversed ? " · Reversed" : ""}
                </span>
              </div>
              <dl>
                {[
                  ["Date", r.date],
                  ["Vendor / source", r.vendor],
                  [
                    r.stockAlreadyRecorded
                      ? "Purchased quantity"
                      : "Stock quantity",
                    r.quantity == null ? "" : String(r.quantity),
                  ],
                ].map(([k, v]) => (
                  <Pair key={k} label={k} value={v} />
                ))}
              </dl>
              <label className="spend-kind">
                Spending type
                <Select
                  value={r.spendKind || ""}
                  onChange={(e) =>
                    run(() =>
                      api(
                        "/transactions/" + r.id + "/classify",
                        { spendKind: e.target.value },
                        "POST",
                      ),
                    )
                  }
                >
                  <option value="">
                    Automatic · {spendKind({ ...r, spendKind: "" }, state)}
                  </option>
                  {spendKinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </Select>
              </label>
              {r.stockAlreadyRecorded && (
                <p className="tip">
                  Stock was already in inventory. This transaction records the
                  expense without changing quantity.
                </p>
              )}
              {jobButton(r.jobId)}
              {relationButton(state.inventory.find((i) => i.id === r.itemId))}
            </section>
          )}
          {r.kind === "jobs" && (
            <>
              <section className="detail-section">
                <p className="prose">
                  {r.description || "No description recorded."}
                </p>
                <dl>
                  {[
                    ["Priority", r.priority],
                    ["Planned date", r.plannedDate],
                    [
                      "Planned mileage",
                      r.plannedMileage == null ? "" : `${r.plannedMileage} mi`,
                    ],
                    ["Started", r.startDate],
                    ["Completed", r.completionDate],
                    [
                      "Completion mileage",
                      r.completionMileage == null
                        ? ""
                        : `${r.completionMileage} mi`,
                    ],
                    [
                      "Time spent",
                      r.minutes == null ? "" : `${r.minutes} minutes`,
                    ],
                  ].map(([k, v]) => (
                    <Pair key={k} label={k} value={v} />
                  ))}
                </dl>
                {r.repeatOf && (
                  <>
                    <p className="muted">
                      {state.jobs.some((j) => j.id === r.repeatOf)
                        ? "Steps reused from this job. Its notes remain available:"
                        : "Steps reused from a deleted job."}
                    </p>
                    {relationButton(
                      state.jobs.find((j) => j.id === r.repeatOf),
                    )}
                  </>
                )}
              </section>
              <section className="detail-section job-cost">
                <h3>Your cost vs. a shop</h3>
                <dl>
                  <Pair
                    label="Actual allocation"
                    value={
                      money(cost.parts) +
                      (cost.manual
                        ? " · entered by hand"
                        : " · parts & supplies used")
                    }
                  />
                  <Pair label="Job fees" value={money(cost.fees)} />
                  <Pair
                    label="Your cost"
                    value={
                      money(cost.total) +
                      (cost.missing
                        ? ` + ${cost.missing} item${cost.missing === 1 ? "" : "s"} with no cost`
                        : "")
                    }
                  />
                  <Pair
                    label="Shop price"
                    value={
                      r.shopQuoteCents == null
                        ? ""
                        : money(r.shopQuoteCents) +
                          (r.shopQuoteSource ? ` · ${r.shopQuoteSource}` : "")
                    }
                  />
                  <Pair
                    label={
                      cost.saved != null && cost.saved < 0
                        ? "Cost more by"
                        : "Saved"
                    }
                    value={
                      cost.saved == null
                        ? "Add a shop price to compare"
                        : money(Math.abs(cost.saved))
                    }
                  />
                </dl>
                {r.status !== "Completed" && (
                  <p className="muted">
                    Your cost becomes final when the job is completed.
                  </p>
                )}
              </section>
              <section className="detail-section">
                <h3>Checklist</h3>
                {r.steps.length ? (
                  r.steps.map((s: any, i: number) => (
                    <label className="detail-step" key={i}>
                      <input
                        type="checkbox"
                        checked={s.done}
                        onChange={(e) =>
                          run(() =>
                            api(
                              "/records/" + r.id,
                              {
                                ...r,
                                steps: r.steps.map((v: any, n: number) =>
                                  n === i
                                    ? { ...v, done: e.target.checked }
                                    : v,
                                ),
                              },
                              "PUT",
                            ),
                          )
                        }
                      />
                      <span>{s.text}</span>
                    </label>
                  ))
                ) : (
                  <p className="muted">No steps recorded yet.</p>
                )}
              </section>
              <section className="detail-section">
                <h3>Parts & supplies used</h3>
                {consumed.length ? (
                  consumed.map(({ u, item }, i) => (
                    <div className="usage-detail" key={i}>
                      {relationButton(item)}
                      <small>
                        {formatAmount(u.quantity)} {item?.unit || ""} used
                        {u.componentId
                          ? " → " +
                            state.components.find((c) => c.id === u.componentId)
                              ?.title
                          : ""}{" "}
                        · {money(u.costCents)}
                      </small>
                    </div>
                  ))
                ) : (
                  <p className="muted">No parts or supplies assigned.</p>
                )}
                {r.componentIds.map((id: string) =>
                  relationButton(state.components.find((c) => c.id === id)),
                )}
              </section>
              <section className="detail-section">
                <h3>Tools used</h3>
                {toolsUsed.length ? (
                  toolsUsed.map(({ item }, i) => (
                    <div className="usage-detail" key={i}>
                      {relationButton(item)}
                      <small>Reusable · not consumed</small>
                    </div>
                  ))
                ) : (
                  <p className="muted">No tools assigned.</p>
                )}
              </section>
              <section className="detail-section">
                <h3>Notes & findings</h3>
                <p className="prose">{r.notes || "Nothing recorded yet."}</p>
              </section>
              <section className="detail-section lessons">
                <h3>Lessons for next time</h3>
                <p className="prose">{r.lessons || "Nothing recorded yet."}</p>
              </section>
            </>
          )}
          {r.kind === "plans" && (
            <section className="detail-section">
              <dl>
                <Pair label="Budget" value={money(r.budgetCents)} />
                <Pair
                  label="Future vehicle"
                  value={[r.year, r.make, r.model].filter(Boolean).join(" ")}
                />
              </dl>
              {relationButton(
                state.vehicles.find((v) => v.id === r.convertedVehicleId),
              )}
            </section>
          )}
          {r.kind === "maintenance" && (
            <section className="detail-section">
              <Badge>{r.dueStatus}</Badge>
              <dl>
                <Pair label="Due date" value={r.dueDate} />
                <Pair
                  label="Due mileage"
                  value={r.dueMileage == null ? "" : `${r.dueMileage} mi`}
                />
                <Pair
                  label="Recurrence"
                  value={[
                    r.intervalMonths ? `${r.intervalMonths} months` : "",
                    r.intervalMiles ? `${r.intervalMiles} mi` : "",
                  ]
                    .filter(Boolean)
                    .join(" or ")}
                />
              </dl>
              {relationButton(
                state.components.find((c) => c.id === r.componentId),
              )}
              {jobButton(r.lastJobId)}
            </section>
          )}
          {r.kind !== "jobs" && (
            <section className="detail-section">
              <h3>Notes</h3>
              <p className="prose">{r.notes || "Nothing recorded yet."}</p>
            </section>
          )}
          <section className="detail-section">
            <div className="section-title">
              <h3>{r.kind === "transactions" ? "Receipt photos" : "Photos"}</h3>
              <label className="upload-button">
                <Camera size={15} />
                {uploading ? "Uploading…" : "Add photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic"
                  disabled={uploading}
                  onChange={async (e) => {
                    if (!e.target.files?.[0]) return;
                    const form = new FormData();
                    form.append("photo", e.target.files[0]);
                    setUploading(true);
                    try {
                      await api("/records/" + r.id + "/photos", form);
                      await reload();
                    } catch (e: any) {
                      setError(e.message);
                    } finally {
                      setUploading(false);
                      e.target.value = "";
                    }
                  }}
                />
              </label>
            </div>
            <div className="photo-grid">
              {detail?.photos.map((p: any) => (
                <a
                  key={p.id}
                  href={base + "/uploads/" + p.filename}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img
                    src={base + "/uploads/" + p.filename}
                    alt={p.caption || r.title + " photo"}
                  />
                </a>
              ))}
            </div>
            {!detail?.photos.length && (
              <p className="muted">
                Photos stay private and are included in backups.
              </p>
            )}
          </section>
          <section className="detail-section">
            <h3>Reference links</h3>
            {r.links?.length ? (
              r.links.map((link: string) => (
                <a
                  className="external-link"
                  key={link}
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                >
                  {link}
                  <ExternalLink size={13} />
                </a>
              ))
            ) : (
              <p className="muted">Add links using Edit details.</p>
            )}
          </section>
          {(linkedJobs.length > 0 || linkedTransactions.length > 0) && (
            <section className="detail-section">
              <h3>Connected records</h3>
              {linkedJobs.map(relationButton)}
              {linkedTransactions.map(relationButton)}
            </section>
          )}
          <section className="detail-section">
            <h3>
              {r.kind === "components"
                ? "Part & replacement history"
                : "Record history"}
            </h3>
            {detail?.events.length ? (
              detail.events.map((e: any) => (
                <div className="history-event" key={e.id}>
                  <span className="history-dot" />
                  <div>
                    <strong>{e.type}</strong>
                    <small>{new Date(e.created_at).toLocaleString()}</small>
                    {e.data.reason && <p>{e.data.reason}</p>}
                    {e.data.quantity != null && (
                      <p>
                        Stock {e.data.quantity > 0 ? "+" : ""}
                        {e.data.quantity}
                      </p>
                    )}
                    {e.data.purchaseQuantity != null && (
                      <p>
                        Purchased quantity: {e.data.purchaseQuantity} · stock
                        unchanged
                      </p>
                    )}
                    {e.type === "Installed" && (
                      <p>
                        {[e.data.after.brand, e.data.after.partNumber]
                          .filter(Boolean)
                          .join(" · ") || "Part details unknown"}
                        <br />
                        Previous:{" "}
                        {[e.data.before.brand, e.data.before.partNumber]
                          .filter(Boolean)
                          .join(" · ") ||
                          (e.data.before.partOrigin ===
                          "Factory stock (default)"
                            ? "Factory stock (default)"
                            : "Unrecorded installed part")}
                      </p>
                    )}
                    {jobButton(e.job_id)}
                    {e.data.transactionId &&
                      relationButton(
                        state.transactions.find(
                          (t) => t.id === e.data.transactionId,
                        ),
                      )}
                  </div>
                </div>
              ))
            ) : (
              <p className="muted">History is unknown until you record it.</p>
            )}
          </section>
        </div>
      </aside>
      {purchaseOpen && (
        <InventoryPurchaseDialog
          item={r}
          events={detail?.events || []}
          purchases={recordedPurchases}
          onClose={() => setPurchaseOpen(false)}
          onSaved={async (transaction) => {
            await onChanged(transaction);
            setPurchaseOpen(false);
          }}
          onOpen={(transaction) => {
            setPurchaseOpen(false);
            onOpen(transaction);
          }}
        />
      )}
      {action && (
        <ActionDialog
          title={action}
          description={
            action === "Delete job"
              ? `Delete “${r.title}” from Jobs and search? Existing transactions, stock changes, installed parts, and reminders are kept, along with their history. This cannot be undone in the app.${r.status === "Completed" ? " To undo completion effects, cancel and use Reopen for correction before deleting." : ""}`
              : action === "Complete job"
                ? "This posts inventory usage and installations together. Repeated completion requests cannot post them twice."
                : action === "Move into My Cars"
                  ? "Create an owned vehicle using this idea’s identity, notes, links, and photos. The original plan is retained."
                  : "The original record and the correction reason stay in the history."
          }
          destructive={action === "Delete job"}
          onClose={() => setAction("")}
          onSubmit={async () => {
            if (action === "Delete job") {
              await api("/jobs/" + r.id, { version: r.version }, "DELETE");
              await onDeleted();
              return;
            }
            let next: RecordData;
            if (action === "Complete job")
              next = await api("/jobs/" + r.id + "/complete", {
                version: r.version,
                date: completionDate,
                mileage: mileage === "" ? null : Number(mileage),
                maintenanceIds: reminders,
                createNextJob: !!recurringReminder && createNextJob,
              });
            else if (action === "Adjust stock")
              next = await api(
                "/inventory/" + r.id + "/adjust",
                { delta: Number(delta), reason },
                undefined,
                commandKey,
              );
            else if (action === "Reopen for correction")
              next = await api("/jobs/" + r.id + "/reopen", { reason });
            else if (action === "Move into My Cars")
              next = await api(
                "/plans/" + r.id + "/convert",
                {},
                undefined,
                commandKey,
              );
            else
              next = await api(
                "/transactions/" + r.id + "/reverse",
                { reason },
                undefined,
                commandKey,
              );
            await onChanged(next);
            setAction("");
            await reload();
          }}
        >
          {action === "Complete job" ? (
            <>
              <label>
                Completion date
                <input
                  type="date"
                  required
                  value={completionDate}
                  onChange={(e) => setCompletionDate(e.target.value)}
                />
              </label>
              <label>
                Completion mileage · mi (optional)
                <input
                  type="number"
                  min="0"
                  value={mileage}
                  onChange={(e) => setMileage(e.target.value)}
                />
              </label>
              {linkedReminder && (
                <p className="form-help">
                  The linked reminder “{linkedReminder.title}” advances with
                  this completion.
                </p>
              )}
              {recurringReminder && (
                <fieldset className="recurrence-preview">
                  <legend>Next maintenance</legend>
                  <p>
                    {[
                      nextSchedule?.dueDate,
                      nextSchedule?.dueMileage != null
                        ? `${nextSchedule.dueMileage.toLocaleString()} mi`
                        : recurringReminder.intervalMiles
                          ? "Enter completion mileage"
                          : "",
                    ]
                      .filter(Boolean)
                      .join(" or ")}
                  </p>
                  <label className="detail-step">
                    <input
                      type="checkbox"
                      checked={createNextJob}
                      onChange={(event) =>
                        setCreateNextJob(event.target.checked)
                      }
                    />
                    <span>Create next planned job</span>
                  </label>
                  <small>
                    The reminder advances even if you leave this unchecked.
                  </small>
                </fieldset>
              )}
              {state.maintenance
                .filter(
                  (m) =>
                    m.id !== r.maintenanceId &&
                    !state.jobs.some(
                      (job) =>
                        job.id !== r.id &&
                        ["Planned", "In Progress"].includes(job.status) &&
                        job.maintenanceId === m.id,
                    ) &&
                    m.vehicleId === r.vehicleId &&
                    (!m.componentId ||
                      r.componentIds.includes(m.componentId) ||
                      r.usage.some(
                        (u: any) => u.componentId === m.componentId,
                      )),
                )
                .map((m) => (
                  <label className="detail-step" key={m.id}>
                    <input
                      type="checkbox"
                      checked={reminders.includes(m.id)}
                      onChange={(e) =>
                        setReminders(
                          e.target.checked
                            ? [...reminders, m.id]
                            : reminders.filter((id) => id !== m.id),
                        )
                      }
                    />
                    <span>Advance reminder: {m.title}</span>
                  </label>
                ))}
            </>
          ) : ["Move into My Cars", "Delete job"].includes(action) ? null : (
            <>
              {action === "Adjust stock" && (
                <label>
                  Quantity change · positive or negative
                  <input
                    required
                    type="number"
                    step="any"
                    value={delta}
                    onChange={(e) => setDelta(e.target.value)}
                  />
                </label>
              )}
              <label>
                Reason
                <textarea
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            </>
          )}
        </ActionDialog>
      )}
    </div>
  );
}
function Pair({ label, value }: { label: string; value: any }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value || "Not recorded"}</dd>
    </>
  );
}
function SettingsPanel({ onClose }: { onClose: () => void }) {
  const dialogRef = useDialog(onClose);
  const [snapshots, setSnapshots] = useState<any[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api("/backups")
      .then(setSnapshots)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <div className="modal-backdrop">
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Settings and backups"
      >
        <header>
          <h2>Settings & backups</h2>
          <button
            className="icon-button"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X />
          </button>
        </header>
        <section>
          <h3>
            <ShieldCheck size={18} />
            Private by design
          </h3>
          <p>
            Your data is stored on this app’s host and shared across your
            signed-in computers. Password changes happen on the host with{" "}
            <code>npm run setup:password</code>.
          </p>
          <p>Currency: USD · Distance: miles · Dark theme</p>
        </section>
        <section>
          <div className="section-title">
            <h3>
              <HardDrive size={18} />
              Backups
            </h3>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api("/backups", {});
                  setSnapshots(await api("/backups"));
                  setError("");
                } catch (e: any) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Saving…" : "Back up now"}
            </button>
          </div>
          <p>
            Automatic daily snapshots include the database and photos. Seven
            rotating slots keep storage bounded. A backup on this host does not
            protect against losing the host’s disk.
          </p>
          {snapshots.map((s) => (
            <div className="snapshot" key={s.name}>
              <span>{s.name}</span>
              <span>{new Date(s.at).toLocaleString()}</span>
              <small>{s.photos} photos</small>
            </div>
          ))}
          <p className="muted">
            To restore: stop the local Garage Ledger server, then run{" "}
            <code>npm run restore -- slot-0</code> on the host (substitute your
            chosen slot). Restart from Hub. The previous state is preserved in
            one recovery folder.
          </p>
        </section>
        <section>
          <h3>Model sources & limitations</h3>
          <p>
            The garage and Prius are original generated illustrations, paired
            with interactive schematic component maps. This is not Toyota CAD, a
            fitment guarantee, or a service manual. Prius components start with
            an editable factory-stock default; exact installed-part details come
            from your records.
          </p>
          {Object.values(sources).map((s) => (
            <a
              className="external-link"
              key={s.url}
              href={s.url}
              target="_blank"
              rel="noreferrer"
            >
              {s.title}
              <ExternalLink size={14} />
            </a>
          ))}
        </section>
        {error && <p className="error">{error}</p>}
      </section>
    </div>
  );
}
