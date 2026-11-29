import { useEffect, useState } from "react";
import { catalog, isPrius } from "../shared/catalog.mjs";
import type { RecordData } from "./api";

export type VehicleView = "top" | "side" | "interior" | "engine" | "underbody";
export type VehicleSide = "left" | "right";
type Point = [number, number];
const overviewKeys = new Set(
  catalog.filter((c) => !("priusOnly" in c)).map((c) => c.key),
);
export const mapViews: { id: VehicleView; label: string }[] = [
  { id: "top", label: "Top" },
  { id: "side", label: "Side" },
  { id: "interior", label: "Interior" },
  { id: "engine", label: "Engine Bay" },
  { id: "underbody", label: "Underbody" },
];
// These are diagram coordinates, independent of database IDs and original 3D metadata.
export const componentLocations: Record<
  string,
  { view: VehicleView; point: Point }
> = {
  hood: { view: "top", point: [480, 123] },
  hatch: { view: "top", point: [480, 451] },
  "hv-battery": { view: "top", point: [475, 373] },
  "aux-battery": { view: "top", point: [557, 428] },
  engine: { view: "engine", point: [552, 280] },
  transaxle: { view: "engine", point: [425, 322] },
  inverter: { view: "engine", point: [420, 212] },
  "ac-compressor": { view: "engine", point: [546, 156] },
  "fuel-tank": { view: "underbody", point: [494, 355] },
  "hv-cable": { view: "underbody", point: [462, 283] },
  "rear-beam": { view: "underbody", point: [480, 421] },
};
for (const [corner, x, y] of [
  ["fl", 359, 164],
  ["fr", 601, 164],
  ["rl", 359, 418],
  ["rr", 601, 418],
] as const) {
  componentLocations[`wheel-${corner}`] = { view: "top", point: [x, y] };
  componentLocations[`door-${corner}`] = {
    view: "top",
    point: [x === 359 ? 373 : 587, y === 164 ? 244 : 331],
  };
  for (const [part, offset] of [
    ["rotor", 0],
    ["caliper", 22],
    ["suspension", -30],
  ] as const)
    componentLocations[`${part}-${corner}`] = {
      view: "underbody",
      point: [x, y + offset],
    };
}
for (const component of catalog) {
  if ("diagram" in component)
    componentLocations[component.key] = component.diagram as {
      view: VehicleView;
      point: Point;
    };
}
export function viewForComponent(key: string): VehicleView {
  return componentLocations[key]?.view || "top";
}
function sidePoint(key: string, side: VehicleSide): Point | null {
  const suffix = side === "left" ? "l" : "r";
  if (key === "hood") return [355, 260];
  if (key === "hatch") return [647, 236];
  if (key === `door-f${suffix}`) return [453, 275];
  if (key === `door-r${suffix}`) return [560, 275];
  if (key === `wheel-f${suffix}`) return [351, 347];
  if (key === `wheel-r${suffix}`) return [615, 347];
  if (key === `mirror-${side}`) return [410, 255];
  if (key === `window-f${suffix}`) return [447, 236];
  if (key === `window-r${suffix}`) return [550, 230];
  if (key === `quarter-glass-${side}`) return [607, 252];
  if (key === "windshield") return [410, 225];
  if (key === "rear-window-upper") return [623, 222];
  return null;
}
export default function VehicleMap({
  vehicle,
  components,
  view,
  side,
  system,
  selected,
  onView,
  onSide,
  onSelect,
}: {
  vehicle: RecordData;
  components: RecordData[];
  view: VehicleView;
  side: VehicleSide;
  system: string;
  selected: string;
  onView: (view: VehicleView) => void;
  onSide: (side: VehicleSide) => void;
  onSelect: (key: string) => void;
}) {
  const [mapPage, setMapPage] = useState(0);
  const mapped = components
    .flatMap((c) => {
      const location = componentLocations[c.key];
      const point =
        view === "side"
          ? sidePoint(c.key, side)
          : location?.view === view
            ? location.point
            : null;
      return point && (system === "All systems" || c.system === system)
        ? [{ component: c, point }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(overviewKeys.has(b.component.key)) -
          Number(overviewKeys.has(a.component.key)) ||
        a.point[1] - b.point[1] ||
        a.point[0] - b.point[0],
    );
  const groups = [
    mapped.filter((item) => item.point[0] < 480),
    mapped.filter((item) => item.point[0] >= 480),
  ];
  // Seven labels per column keep the expanded catalog readable without overlap.
  const pageCount = Math.max(
    1,
    ...groups.map((group) => Math.ceil(group.length / 7)),
  );
  const page = Math.min(mapPage, pageCount - 1);
  const selectedPage =
    groups.flatMap((group) => {
      const index = group.findIndex((item) => item.component.key === selected);
      return index < 0 ? [] : [Math.floor(index / 7)];
    })[0] ?? 0;
  useEffect(() => {
    setMapPage(selectedPage);
  }, [vehicle.id, view, side, system, selected, selectedPage]);
  const pins = groups.flatMap((group, column) =>
    group.slice(page * 7, (page + 1) * 7).map((item, i) => ({
      ...item,
      x: column ? 716 : 14,
      y: 68 + i * 61,
      column,
    })),
  );
  return (
    <div className="vehicle-map">
      <div className="map-toolbar">
        <div className="map-tabs" aria-label="Vehicle diagram views">
          {mapViews.map((v) => (
            <button
              key={v.id}
              aria-pressed={view === v.id}
              onClick={() => onView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
        {view === "side" && (
          <div className="side-switch" aria-label="Vehicle side">
            {(["left", "right"] as const).map((s) => (
              <button
                key={s}
                aria-pressed={side === s}
                onClick={() => onSide(s)}
              >
                {s === "left" ? "Left side" : "Right side"}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="diagram-stage" data-view={view}>
        <svg
          className="component-diagram"
          viewBox="0 0 960 580"
          role="img"
          aria-label={`${mapViews.find((v) => v.id === view)?.label} schematic of ${vehicle.title}`}
        >
          <defs>
            <pattern
              id="diagram-grid"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="1" cy="1" r=".7" fill="#94a69c" opacity=".16" />
            </pattern>
            <linearGradient id="body-paint" x1="0" x2="1">
              <stop stopColor="#203c46" />
              <stop offset=".5" stopColor="#395b66" />
              <stop offset="1" stopColor="#203c46" />
            </linearGradient>
          </defs>
          <rect width="960" height="580" fill="url(#diagram-grid)" />
          {view === "side" ? (
            <g className="diagram-body">
              <path
                d="M278 340 300 275 385 251 451 196 555 195 649 246 687 276 690 345Z"
                fill="url(#body-paint)"
                stroke="#8ca6a7"
                strokeWidth="2"
              />
              <path
                d="m399 250 59-43h89l69 43Z"
                fill="#15252b"
                stroke="#779496"
              />
              <path
                d="M487 210v122m68-71 7 70m-164-66 3 62"
                stroke="#779496"
                fill="none"
              />
              {[351, 615].map((x) => (
                <g key={x}>
                  <circle
                    cx={x}
                    cy="347"
                    r="43"
                    fill="#131d23"
                    stroke="#8ca6a7"
                    strokeWidth="2"
                  />
                  <circle
                    cx={x}
                    cy="347"
                    r="25"
                    fill="#34464b"
                    stroke="#8ca6a7"
                  />
                </g>
              ))}
              <text x="480" y="440" textAnchor="middle">
                {side === "left" ? "DRIVER’S LEFT" : "VEHICLE RIGHT"} · FRONT ←
              </text>
            </g>
          ) : (
            <g className="diagram-body">
              <text x="480" y="33" textAnchor="middle">
                FRONT ↑
              </text>
              <path
                d="M406 63 Q480 42 554 63 Q598 93 599 178 L590 418 Q587 493 552 515 Q480 536 408 515 Q373 493 370 418 L361 178 Q362 93 406 63Z"
                fill={
                  view === "top" || view === "interior"
                    ? "url(#body-paint)"
                    : "#18292e"
                }
                stroke="#8ca6a7"
                strokeWidth="2"
              />
              {[164, 418].flatMap((y) =>
                [345, 592].map((x) => (
                  <rect
                    key={`${x}-${y}`}
                    x={x}
                    y={y - 35}
                    width="24"
                    height="70"
                    rx="8"
                    fill="#121d21"
                    stroke="#829496"
                    strokeWidth="2"
                  />
                )),
              )}
              {view === "top" && (
                <>
                  <path
                    d="m396 191 168 0-14 64-140 0Z M410 343h140l18 55H392Z"
                    fill="#13262d"
                    stroke="#769496"
                  />
                  <rect
                    x="410"
                    y="265"
                    width="140"
                    height="70"
                    rx="8"
                    fill="#38565e"
                    stroke="#789399"
                  />
                  <path
                    d="M390 160h180M395 445h170M376 282h28m151 0h31"
                    stroke="#99b1b0"
                  />
                  <rect
                    x="424"
                    y="361"
                    width="102"
                    height="25"
                    rx="4"
                    fill="#9b7944"
                    stroke="#d9b977"
                  />
                  <rect
                    x="543"
                    y="413"
                    width="26"
                    height="33"
                    rx="3"
                    fill="#8a8969"
                  />
                </>
              )}
              {view === "engine" && (
                <>
                  <path
                    d="M392 124h176l10 323H382Z"
                    fill="#263b40"
                    stroke="#5d7575"
                  />
                  <rect
                    x="388"
                    y="171"
                    width="77"
                    height="85"
                    rx="10"
                    fill="#728e88"
                    stroke="#b3c4b2"
                    strokeWidth="2"
                  />
                  <rect
                    x="497"
                    y="204"
                    width="77"
                    height="140"
                    rx="12"
                    fill="#647b85"
                    stroke="#a7bcc1"
                    strokeWidth="2"
                  />
                  {[215, 237, 259, 281, 303].map((y) => (
                    <path
                      key={y}
                      d={`M510 ${y}h51`}
                      stroke="#b0c5c7"
                      strokeWidth="3"
                    />
                  ))}
                  <rect
                    x="394"
                    y="286"
                    width="76"
                    height="88"
                    rx="19"
                    fill="#526f72"
                    stroke="#9cb7b5"
                    strokeWidth="2"
                  />
                  <circle
                    cx="546"
                    cy="156"
                    r="30"
                    fill="#947b52"
                    stroke="#d5b16f"
                    strokeWidth="2"
                  />
                  <path
                    d="M421 254v32m50 43h27"
                    stroke="#d49754"
                    strokeWidth="7"
                    fill="none"
                  />
                  <rect
                    x="396"
                    y="108"
                    width="168"
                    height="18"
                    rx="4"
                    fill="#718581"
                  />
                </>
              )}
              {view === "interior" && (
                <>
                  <path
                    d="M398 176h164v54H398Z"
                    fill="#435a5c"
                    stroke="#a0b2a8"
                  />
                  <circle
                    cx="427"
                    cy="211"
                    r="20"
                    fill="none"
                    stroke="#d2bf8d"
                    strokeWidth="5"
                  />
                  {[412, 512].map((x) => (
                    <g key={x} fill="#78827a" stroke="#c1c4ae" strokeWidth="2">
                      <rect x={x} y="244" width="48" height="68" rx="10" />
                      <rect x={x + 6} y="235" width="36" height="17" rx="5" />
                      <path d={`M${x + 5} 277h38`} />
                    </g>
                  ))}
                  <rect
                    x="468"
                    y="245"
                    width="24"
                    height="67"
                    rx="6"
                    fill="#415651"
                    stroke="#b2b8a3"
                  />
                  <rect
                    x="407"
                    y="334"
                    width="146"
                    height="53"
                    rx="9"
                    fill="#78827a"
                    stroke="#c1c4ae"
                    strokeWidth="2"
                  />
                  {[415, 467, 520].map((x) => (
                    <rect
                      key={x}
                      x={x}
                      y="323"
                      width="26"
                      height="16"
                      rx="5"
                      fill="#78827a"
                      stroke="#c1c4ae"
                    />
                  ))}
                  <path d="M407 362h146m-73-28v28" stroke="#c1c4ae" />
                  <rect
                    x="403"
                    y="409"
                    width="154"
                    height="71"
                    rx="10"
                    fill="#435a50"
                    stroke="#8fa28a"
                  />
                  <text x="480" y="459" textAnchor="middle">
                    CARGO
                  </text>
                </>
              )}
              {view === "underbody" && (
                <>
                  <path
                    d="M401 110v347m158-347v347M399 166h162M396 421h168"
                    stroke="#6f8585"
                    strokeWidth="10"
                    fill="none"
                  />
                  <rect
                    x="442"
                    y="322"
                    width="95"
                    height="63"
                    rx="12"
                    fill="#576e73"
                    stroke="#9caeaa"
                  />
                  <path
                    d="M459 119v286"
                    stroke="#d4954a"
                    strokeWidth="7"
                    strokeDasharray="9 4"
                  />
                  {[164, 418].flatMap((y) =>
                    [359, 601].map((x) => (
                      <g key={`${x}-${y}`}>
                        <circle
                          cx={x}
                          cy={y}
                          r="26"
                          fill="#465e63"
                          stroke="#a4b8b5"
                          strokeWidth="3"
                        />
                        <circle cx={x} cy={y} r="10" fill="#1b3035" />
                        <rect
                          x={x - 9}
                          y={y + 13}
                          width="18"
                          height="18"
                          rx="3"
                          fill="#b78555"
                        />
                        <path
                          d={`M${x - 10} ${y - 60}l20 7-20 7 20 7-20 7`}
                          fill="none"
                          stroke="#b2bdb1"
                          strokeWidth="3"
                        />
                      </g>
                    )),
                  )}
                </>
              )}
              <text x="330" y="553" textAnchor="middle">
                LEFT
              </text>
              <text x="630" y="553" textAnchor="middle">
                RIGHT
              </text>
            </g>
          )}
          <g className="diagram-connectors">
            {pins.map(
              ({ component: c, point: [x, y], x: lx, y: ly, column }) => (
                <g key={c.key} className={selected === c.key ? "selected" : ""}>
                  <path
                    d={`M${column ? lx : lx + 230} ${ly + 22} L${column ? 682 : 276} ${ly + 22} L${x} ${y}`}
                  />
                  <circle cx={x} cy={y} r="6" />
                </g>
              ),
            )}
          </g>
        </svg>
        {pins.map(({ component: c, x, y }) => (
          <button
            key={c.key}
            className={`map-callout ${selected === c.key ? "selected" : ""}`}
            style={{ left: `${x / 9.6}%`, top: `${y / 5.8}%` }}
            aria-label={`Select ${c.title}`}
            aria-pressed={selected === c.key}
            data-component-key={c.key}
            onClick={() => onSelect(c.key)}
          >
            <i
              className={`part-condition condition-${String(c.status).toLowerCase()}`}
            />
            <span>
              {c.title}
              <small>{c.system}</small>
            </span>
          </button>
        ))}
        {!pins.length && (
          <p className="map-empty">
            No matching parts in this view. Choose another view or system; all
            records are in the directory below.
          </p>
        )}
      </div>
      {pageCount > 1 && (
        <nav className="map-pagination" aria-label="Component map pages">
          <button
            aria-label="Previous map page"
            disabled={page === 0}
            onClick={() => setMapPage(page - 1)}
          >
            Previous
          </button>
          <span role="status">
            Map page {page + 1} of {pageCount} · {mapped.length} components in
            this view
          </span>
          <button
            aria-label="Next map page"
            disabled={page + 1 === pageCount}
            onClick={() => setMapPage(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
      <div className="diagram-legend">
        <span>
          {isPrius(vehicle) ? "PRIUS · GENERATION 3" : "GENERIC COMPONENT MAP"}
        </span>
        <span>Left / right from the driver’s seat · Schematic locations</span>
      </div>
    </div>
  );
}
