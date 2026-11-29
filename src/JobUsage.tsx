import { useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { type RecordData, type GarageState } from "./api";
import { Select } from "./Select";
import { partInstall } from "./parts";

export type Usage = {
  itemId: string;
  quantity: number | string;
  componentId: string;
  costCents: number | null;
  costText?: string;
  // Which list a row belongs to before an item is chosen; not saved.
  group?: "consumables" | "tools";
};
type Group = NonNullable<Usage["group"]>;

const isTool = (item?: RecordData) => item?.type === "Tool";

// Car parts for the job's vehicle come first, then unassigned parts, parts for
// other cars, and finally supplies.
function rank(item: RecordData, vehicleId: string) {
  if (item.type !== "Part") return 3;
  if (vehicleId && item.vehicleId === vehicleId) return 0;
  return item.vehicleId ? 2 : 1;
}

// A consumable's allocation follows the amount used, so a quarter of a can
// costs a quarter of the can's unit cost.
export function scaledCost(item: RecordData | undefined, quantity: unknown) {
  const amount = Number(quantity);
  if (isTool(item) || item?.unitCostCents == null || !(amount > 0)) return null;
  return Math.round(item.unitCostCents * amount);
}

export function usageFor(item?: RecordData, group?: Group): Usage {
  return {
    itemId: item?.id || "",
    quantity: 1,
    componentId: "",
    costCents: scaledCost(item, 1),
    group: item ? (isTool(item) ? "tools" : "consumables") : group,
  };
}

export const formatAmount = (n: number) =>
  Number.isInteger(n) ? String(n) : String(Math.round(n * 1e4) / 1e4);

function ItemSearch({
  label,
  placeholder,
  items,
  vehicleTitle,
  onPick,
  createLabel,
  onCreate,
}: {
  label: string;
  placeholder: string;
  items: RecordData[];
  vehicleTitle: (id?: string) => string | undefined;
  onPick: (item: RecordData) => void;
  createLabel: string;
  onCreate: (title: string) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? items
        .filter((t) => {
          const text = [
            t.title,
            t.brand,
            t.partNumber,
            t.location,
            t.category,
            t.type === "Part" ? "car part" : t.type,
            vehicleTitle(t.vehicleId),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return words.every((w) => text.includes(w));
        })
        .slice(0, 8)
    : [];
  const pick = (item: RecordData) => {
    onPick(item);
    setQuery("");
  };
  return (
    <>
      <div className="filter-search usage-search">
        <Search size={16} />
        <input
          type="search"
          aria-label={label}
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (matches[0]) pick(matches[0]);
          }}
        />
      </div>
      {words.length > 0 && (
        <div className="usage-results" aria-label={"Matches for " + label}>
          {matches.map((t) => (
            <button
              type="button"
              className="usage-result"
              key={t.id}
              onClick={() => pick(t)}
            >
              <span>
                <strong>{t.title}</strong>
                <small>
                  {[
                    t.type === "Part" ? "Car part" : t.type,
                    vehicleTitle(t.vehicleId),
                    [t.brand, t.partNumber].filter(Boolean).join(" "),
                    `${formatAmount(t.quantity)} ${t.unit} on hand`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <Plus size={15} aria-hidden="true" />
            </button>
          ))}
          {!matches.length && (
            <p className="muted">
              Nothing on your shelves matches “{query.trim()}”.
            </p>
          )}
          <button
            type="button"
            className="subtle"
            onClick={() => {
              onCreate(query.trim());
              setQuery("");
            }}
          >
            <Plus size={15} />
            Add “{query.trim()}” as {createLabel}
          </button>
        </div>
      )}
    </>
  );
}

export function JobUsage({
  usage,
  setUsage,
  inventory,
  state,
  vehicleId,
  onNewItem,
}: {
  usage: Usage[];
  setUsage: (change: (usage: Usage[]) => Usage[]) => void;
  inventory: RecordData[];
  state: GarageState;
  vehicleId: string;
  onNewItem: (type: "Part" | "Supply" | "Tool", title: string) => void;
}) {
  const sorted = [...inventory].sort(
    (a, b) =>
      rank(a, vehicleId) - rank(b, vehicleId) || a.title.localeCompare(b.title),
  );
  const tools = sorted.filter(isTool);
  // Parts already installed by other jobs are off the shelf, so they are not
  // offered again unless this job already lists them.
  const consumables = sorted.filter(
    (t) =>
      !isTool(t) &&
      (!partInstall(t, state) || usage.some((u) => u.itemId === t.id)),
  );
  const find = (id: string) => inventory.find((t) => t.id === id);
  const groupOf = (u: Usage): Group =>
    u.itemId ? (isTool(find(u.itemId)) ? "tools" : "consumables") : u.group!;
  const vehicleTitle = (id?: string) =>
    state.vehicles?.find((v) => v.id === id)?.title;
  const add = (item?: RecordData, group?: Group) =>
    setUsage((all) => [...all, usageFor(item, group)]);
  const update = (i: number, change: Partial<Usage>) =>
    setUsage((all) => all.map((u, n) => (n === i ? { ...u, ...change } : u)));
  const remove = (i: number) =>
    setUsage((all) => all.filter((_, n) => n !== i));
  const rows = (group: Group) =>
    usage.map((u, i) => [u, i] as const).filter(([u]) => groupOf(u) === group);
  const removeButton = (i: number) => (
    <button
      type="button"
      className="icon-button"
      aria-label="Remove usage"
      onClick={() => remove(i)}
    >
      <Trash2 size={16} />
    </button>
  );
  const itemSelect = (u: Usage, i: number, items: RecordData[]) => (
    <Select
      required
      value={u.itemId}
      onChange={(e) => {
        const item = find(e.target.value);
        update(i, {
          itemId: e.target.value,
          componentId: "",
          costText: undefined,
          costCents: scaledCost(item, u.quantity),
        });
      }}
    >
      <option value="">Choose an item</option>
      {items.map((t) => (
        <option key={t.id} value={t.id}>
          {t.title} · {formatAmount(t.quantity)} {t.unit}
        </option>
      ))}
    </Select>
  );
  return (
    <>
      <fieldset>
        <legend>Parts & supplies used · consumable</legend>
        <p className="form-help">
          Stock is deducted only when you complete the job. Partial amounts are
          fine: enter 0.25 if you used a quarter of a can. Assign each
          replacement part to one physical location.
        </p>
        <ItemSearch
          label="Search parts & supplies"
          placeholder="Search car parts & supplies by name, brand, or part number…"
          items={consumables}
          vehicleTitle={vehicleTitle}
          onPick={(item) => add(item)}
          createLabel="a new car part"
          onCreate={(title) => onNewItem("Part", title)}
        />
        {rows("consumables").map(([u, i]) => {
          const item = find(u.itemId);
          return (
            <div className="usage-row" key={i}>
              <label>
                Part or supply
                {itemSelect(u, i, consumables)}
              </label>
              <label>
                Amount used{item?.unit ? " · " + item.unit : ""}
                <input
                  required
                  type="number"
                  min="0.0001"
                  step="any"
                  value={u.quantity}
                  onChange={(e) =>
                    update(i, {
                      quantity: e.target.value,
                      ...(u.costText === undefined && {
                        costCents: scaledCost(item, e.target.value),
                      }),
                    })
                  }
                />
              </label>
              <label>
                Install at
                <Select
                  value={u.componentId}
                  disabled={!!item && item.type !== "Part"}
                  onChange={(e) => update(i, { componentId: e.target.value })}
                >
                  <option value="">
                    {item && item.type !== "Part"
                      ? "Not installed"
                      : "Use without installation"}
                  </option>
                  {state.components
                    .filter((c) => c.vehicleId === vehicleId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                </Select>
              </label>
              <label>
                Total allocation · USD
                <input
                  inputMode="decimal"
                  value={
                    u.costText ??
                    (u.costCents == null ? "" : (u.costCents / 100).toFixed(2))
                  }
                  onChange={(e) => update(i, { costText: e.target.value })}
                />
              </label>
              {removeButton(i)}
            </div>
          );
        })}
        <div className="usage-actions">
          <button
            type="button"
            className="subtle"
            onClick={() => add(undefined, "consumables")}
          >
            <Plus size={15} />
            Add part or supply
          </button>
          <button
            type="button"
            className="subtle"
            onClick={() => onNewItem("Part", "")}
          >
            <Plus size={15} />
            New car part
          </button>
          <button
            type="button"
            className="subtle"
            onClick={() => onNewItem("Supply", "")}
          >
            <Plus size={15} />
            New supply
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Tools used · reusable</legend>
        <p className="form-help">
          Tools are listed for reference and never consumed or charged to the
          job.
        </p>
        <ItemSearch
          label="Search tools"
          placeholder="Search tools by name, brand, or model…"
          items={tools}
          vehicleTitle={vehicleTitle}
          onPick={(item) => add(item)}
          createLabel="a new tool"
          onCreate={(title) => onNewItem("Tool", title)}
        />
        {rows("tools").map(([u, i]) => (
          <div className="usage-row tool-row" key={i}>
            <label>
              Tool
              {itemSelect(u, i, tools)}
            </label>
            {removeButton(i)}
          </div>
        ))}
        <div className="usage-actions">
          <button
            type="button"
            className="subtle"
            onClick={() => add(undefined, "tools")}
          >
            <Plus size={15} />
            Add tool
          </button>
          <button
            type="button"
            className="subtle"
            onClick={() => onNewItem("Tool", "")}
          >
            <Plus size={15} />
            New tool
          </button>
        </div>
      </fieldset>
    </>
  );
}
