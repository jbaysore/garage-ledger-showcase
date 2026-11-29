import { useState } from "react";
import { useDialog } from "./useDialog";
import { Plus, Trash2, Save, X } from "lucide-react";
import { JobUsage, usageFor } from "./JobUsage";
import { Select, SuggestInput } from "./Select";
import { spendKind, spendKinds } from "../shared/money.mjs";
import {
  api,
  money,
  parseMoney,
  type RecordData,
  type GarageState,
  date,
} from "./api";
type Field = [string, string, string?, string[]?];
const fields: Record<string, Field[]> = {
  vehicles: [
    ["make", "Make"],
    ["model", "Model"],
    ["year", "Year", "number"],
    ["trim", "Trim"],
    ["color", "Color"],
    ["mileage", "Odometer · miles", "number"],
    ["status", "Ownership", "select", ["Owned", "Sold", "Archived"]],
    ["vin", "VIN"],
    ["plate", "License plate"],
    ["condition", "Condition"],
    ["engine", "Engine (recorded)"],
    ["transmission", "Transmission (recorded)"],
    ["fuel", "Fuel (recorded)"],
    ["purchaseDate", "Purchase date", "date"],
    ["purchasePriceCents", "Purchase price · USD", "money"],
    ["seller", "Seller"],
    ["registrationDate", "Registration date", "date"],
    ["insurance", "Insurance notes"],
    ["saleDate", "Sale date", "date"],
    ["salePriceCents", "Sale price · USD", "money"],
    ["buyer", "Buyer"],
  ],
  inventory: [
    ["type", "Item type", "select", ["Tool", "Supply", "Miscellaneous"]],
    ["quantity", "Opening quantity", "number"],
    ["unit", "Unit"],
    ["location", "Storage location"],
    ["condition", "Condition"],
    ["brand", "Brand"],
    ["partNumber", "Model / reference"],
    ["unitCostCents", "Unit allocation cost · USD", "money"],
    ["purchaseDate", "Purchase date", "date"],
    ["vendor", "Vendor"],
  ],
  jobs: [
    ["status", "Status", "select", ["Planned", "In Progress", "Cancelled"]],
    ["priority", "Priority", "select", ["Low", "Normal", "High"]],
    ["plannedDate", "Planned date", "date"],
    ["plannedMileage", "Planned mileage · mi", "number"],
    ["startDate", "Started", "date"],
    ["completionDate", "Completed", "date"],
    ["completionMileage", "Completion mileage · mi", "number"],
    ["actualCostCents", "Actual allocation · USD", "money"],
    ["shopQuoteCents", "Shop price · USD", "money"],
    ["minutes", "Time spent · minutes (optional)", "number"],
  ],
  transactions: [
    ["date", "Date", "date"],
    ["amountCents", "Amount · USD", "money"],
    ["direction", "Type", "select", ["Expense", "Income", "Refund"]],
    ["vendor", "Vendor / source"],
    ["quantity", "Add / return / sell stock quantity", "number"],
  ],
  plans: [
    ["budgetCents", "Budget · USD", "money"],
    ["make", "Future car make"],
    ["model", "Future car model"],
    ["year", "Future car year", "number"],
  ],
  components: [
    [
      "partOrigin",
      "Part setup",
      "select",
      ["Unknown", "Factory stock (default)", "Replacement"],
    ],
    [
      "status",
      "Condition",
      "select",
      ["Unknown", "Good", "Inspect", "Replace"],
    ],
    ["brand", "Current brand"],
    ["partNumber", "Current part number"],
    ["purchaseDate", "Purchase date", "date"],
    ["installationDate", "Installed on", "date"],
    ["installationMileage", "Installed at · mi", "number"],
    ["costCents", "Allocation cost · USD", "money"],
  ],
  maintenance: [
    ["dueDate", "Next due date", "date"],
    ["dueMileage", "Next due mileage · mi", "number"],
    ["intervalMonths", "Repeat every · months", "number"],
    ["intervalMiles", "Repeat every · miles", "number"],
  ],
};
// Suggested job categories; any other category can still be typed.
export const jobCategories = [
  "Oil & fluids",
  "Brakes",
  "Tires & wheels",
  "Filters",
  "Battery & electrical",
  "Engine & ignition",
  "Cooling",
  "Suspension & steering",
  "Hybrid system",
  "Body & interior",
  "Inspection & diagnosis",
];
// Plans hold future cars and ideas rather than repair work.
export const planCategories = [
  "Next car",
  "Upgrades & mods",
  "Big repairs to save for",
  "Selling & trade-in",
  "Road trips & seasons",
  "Garage & tools",
  "Learning & research",
  "Wish list",
];
const builtInCategories: Record<string, string[]> = {
  jobs: jobCategories,
  plans: planCategories,
};
const carPartFields: Field[] = [
  ["brand", "Manufacturer / brand"],
  ["partNumber", "Part number"],
  ["location", "Shelf / bin"],
  ["condition", "Condition"],
  ["quantity", "Opening quantity", "number"],
  ["unit", "Unit"],
  ["unitCostCents", "Unit allocation cost · USD", "money"],
  ["purchaseDate", "Purchase date", "date"],
  ["vendor", "Vendor"],
];
const defaults: Record<string, object> = {
  vehicles: { status: "Owned" },
  jobs: {
    status: "Planned",
    priority: "Normal",
    steps: [],
    usage: [],
    componentIds: [],
  },
  inventory: { type: "Tool", quantity: 0, unit: "each" },
  transactions: { date: date(), direction: "Expense" },
  components: { status: "Unknown", partOrigin: "Unknown" },
  plans: {},
  maintenance: {},
};
export function Editor({
  kind,
  record,
  state,
  vehicleId,
  initialValues,
  onClose,
  onSaved,
}: {
  kind: string;
  record?: RecordData;
  state: GarageState;
  vehicleId?: string;
  initialValues?: Record<string, unknown>;
  onClose: () => void;
  onSaved: (r: RecordData) => void | Promise<void>;
}) {
  const dialogRef = useDialog(onClose);
  const linkedReminder = state.maintenance.find(
    (reminder) =>
      reminder.id === (record?.maintenanceId || initialValues?.maintenanceId),
  );
  const [data, setData] = useState<any>({
    ...defaults[kind],
    vehicleId:
      kind === "inventory" && initialValues?.type !== "Part"
        ? ""
        : vehicleId || "",
    links: [],
    notes: "",
    ...initialValues,
    ...record,
    ...(kind === "jobs"
      ? {
          recurrence: {
            intervalMonths: linkedReminder?.intervalMonths ?? null,
            intervalMiles: linkedReminder?.intervalMiles ?? null,
          },
        }
      : {}),
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key] = useState(crypto.randomUUID());
  const [costInput, setCostInput] = useState<Record<string, string>>({});
  const [inventoryEntry, setInventoryEntry] = useState("purchase");
  const [purchaseQuantity, setPurchaseQuantity] = useState("1");
  const [purchaseDate, setPurchaseDate] = useState(date);
  const [purchaseTotal, setPurchaseTotal] = useState("");
  const [newItem, setNewItem] = useState<{
    type: string;
    title: string;
  } | null>(null);
  const [createdItems, setCreatedItems] = useState<RecordData[]>([]);
  const inventory = [
    ...(state.inventory || []),
    ...createdItems.filter((c) => !state.inventory?.some((i) => i.id === c.id)),
  ];
  const newInventory = kind === "inventory" && !record;
  const isCarPart = kind === "inventory" && data.type === "Part";
  const correctingCount = kind === "inventory" && !!record;
  const countChanged =
    correctingCount && (data.quantity ?? 0) !== record.quantity;
  const recordPurchase = newInventory && inventoryEntry === "purchase";
  const set = (k: string, v: any) => setData((d: any) => ({ ...d, [k]: v }));
  const relation = (
    name: string,
    label: string,
    type: string,
    filter?: (r: RecordData) => boolean,
  ) => (
    <label
      key={name}
      className={recordPurchase && name === "vehicleId" ? "wide" : undefined}
    >
      {label}
      <Select
        value={data[name] || ""}
        onChange={(e) => {
          set(name, e.target.value);
          if (name === "vehicleId") {
            if (kind === "jobs") set("maintenanceId", "");
            set("componentIds", []);
            set(
              "usage",
              (data.usage || []).map((u: any) => ({ ...u, componentId: "" })),
            );
            set("componentId", "");
          }
        }}
      >
        <option value="">
          {type === "vehicles" ? "No vehicle" : "Not linked"}
        </option>
        {(state[type] || []).filter(filter || (() => true)).map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
          </option>
        ))}
      </Select>
    </label>
  );
  // A planned job only needs its description and steps; the after-the-work
  // boxes appear once it starts, or sooner if they already hold text.
  const planning = kind === "jobs" && data.status === "Planned";
  const notesField = (
    <label>
      {kind === "jobs" ? "Notes & findings" : "Notes"}
      <textarea
        rows={4}
        value={data.notes || ""}
        onChange={(e) => set("notes", e.target.value)}
      />
    </label>
  );
  const linksField = (
    <label>
      Reference links · one per line
      <textarea
        rows={2}
        value={(data.links || []).join("\n")}
        onChange={(e) => set("links", e.target.value.split("\n"))}
        onBlur={() =>
          set(
            "links",
            (data.links || []).map((s: string) => s.trim()).filter(Boolean),
          )
        }
      />
    </label>
  );
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = { ...data };
      for (const [key, value] of Object.entries(costInput))
        if (!(recordPurchase && key === "unitCostCents"))
          payload[key] = parseMoney(value);
      if (recordPurchase) {
        const amountCents = parseMoney(purchaseTotal);
        const quantity = Number(purchaseQuantity);
        if (!Number.isFinite(quantity) || quantity <= 0)
          throw Error("Enter a purchased quantity greater than zero");
        if (amountCents == null || amountCents <= 0)
          throw Error("Enter the total paid for this purchase");
        if (!purchaseDate) throw Error("Enter a purchase date");
        payload.quantity = quantity;
        payload.purchaseDate = purchaseDate;
        payload.purchase = { amountCents };
        delete payload.unitCostCents;
      }
      if (kind === "jobs")
        payload.usage = (payload.usage || []).map(
          ({ group, costText, ...u }: any) => {
            const quantity = Number(u.quantity);
            if (!(quantity > 0))
              throw Error("Enter an amount used greater than zero");
            return {
              ...u,
              quantity,
              costCents:
                costText === undefined ? u.costCents : parseMoney(costText),
            };
          },
        );
      // Typing an actual allocation keeps it; clearing it goes back to the
      // amount calculated from the parts and supplies used.
      if (kind === "jobs" && "actualCostCents" in costInput)
        payload.actualCostManual = payload.actualCostCents != null;
      if (kind === "jobs" && !payload.vehicleId)
        throw Error("Choose a vehicle for this job");
      const r = await api(
        "/records/" + (record?.id || kind),
        payload,
        record ? "PUT" : "POST",
        key,
      );
      await onSaved(r);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label={record ? "Edit record" : "New record"}
      >
        <header>
          <div>
            <span className="eyebrow">
              {isCarPart
                ? "CAR PARTS"
                : kind === "inventory"
                  ? "TOOLS & SUPPLIES"
                  : kind.toUpperCase()}
            </span>
            <h2>
              {record
                ? "Edit " + record.title
                : "New " +
                  ({
                    vehicles: "vehicle",
                    jobs: "job",
                    inventory: isCarPart ? "car part" : "tool or supply",
                    transactions: "transaction",
                    plans: "plan",
                    maintenance: "maintenance reminder",
                  }[kind] || "record")}
            </h2>
          </div>
          <button
            className="icon-button"
            aria-label="Close editor"
            onClick={onClose}
          >
            <X />
          </button>
        </header>
        <form onSubmit={save}>
          <div className="form-grid">
            {newInventory && (
              <label className="wide">
                Adding inventory
                <Select
                  value={inventoryEntry}
                  onChange={(e) => setInventoryEntry(e.target.value)}
                >
                  <option value="purchase">New purchase</option>
                  <option value="owned">Already owned</option>
                </Select>
              </label>
            )}
            <label className="wide">
              {kind === "transactions"
                ? "Description"
                : kind === "inventory"
                  ? isCarPart
                    ? "Part name"
                    : "Item name"
                  : "Title"}
              <input
                required
                autoFocus
                value={data.title || ""}
                onChange={(e) => set("title", e.target.value)}
              />
            </label>
            {kind !== "vehicles" &&
              kind !== "components" &&
              (kind !== "inventory" || isCarPart || !!record?.vehicleId) &&
              relation(
                "vehicleId",
                isCarPart ? "For vehicle" : "Vehicle",
                "vehicles",
              )}
            {kind !== "components" && kind !== "inventory" && (
              <label>
                Category
                <SuggestInput
                  value={data.category || ""}
                  onChange={(v) => set("category", v)}
                  suggestions={[
                    ...new Set<string>([
                      ...(builtInCategories[kind] || []),
                      ...(state[kind] || [])
                        .map((r) => r.category)
                        .filter(Boolean),
                    ]),
                  ]}
                />
              </label>
            )}
            {recordPurchase && (
              <>
                <label>
                  Quantity purchased
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={purchaseQuantity}
                    onChange={(e) => setPurchaseQuantity(e.target.value)}
                  />
                </label>
                <label>
                  Total paid · USD
                  <input
                    inputMode="decimal"
                    placeholder="0.00"
                    required
                    value={purchaseTotal}
                    onChange={(e) => setPurchaseTotal(e.target.value)}
                  />
                </label>
                <label>
                  Purchase date
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                  />
                </label>
                <label>
                  Vendor
                  <input
                    value={data.vendor || ""}
                    onChange={(e) => set("vendor", e.target.value)}
                    placeholder="Where you bought it"
                  />
                </label>
                <p className="form-help wide">
                  Saving adds this quantity to{" "}
                  {isCarPart ? "Car Parts" : "Tools & Supplies"} and records one
                  expense in Transactions. Include tax and shipping in the total
                  paid. Unit allocation cost is calculated from the total and
                  quantity.
                </p>
              </>
            )}
            {(isCarPart ? carPartFields : fields[kind] || [])
              .filter(
                (f) =>
                  !(
                    recordPurchase &&
                    [
                      "quantity",
                      "unitCostCents",
                      "purchaseDate",
                      "vendor",
                    ].includes(f[0])
                  ),
              )
              .map(([name, label, type = "text", options]) => (
                <label key={name}>
                  {correctingCount && name === "quantity"
                    ? "Quantity on hand"
                    : label}
                  {type === "select" ? (
                    <Select
                      value={data[name] || options![0]}
                      onChange={(e) => set(name, e.target.value)}
                    >
                      {(record?.status === "Completed" && name === "status"
                        ? ["Completed", ...options!]
                        : options!
                      ).map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </Select>
                  ) : type === "money" ? (
                    <input
                      inputMode="decimal"
                      placeholder={
                        name === "actualCostCents"
                          ? "Calculated from parts used"
                          : "Unknown"
                      }
                      value={
                        costInput[name] ??
                        (data[name] != null
                          ? (data[name] / 100).toFixed(2)
                          : "")
                      }
                      onChange={(e) =>
                        setCostInput({ ...costInput, [name]: e.target.value })
                      }
                    />
                  ) : (
                    <input
                      type={type === "number" ? "number" : type}
                      step={type === "number" ? "any" : undefined}
                      min={type === "number" ? 0 : undefined}
                      placeholder={type === "text" ? "Not recorded" : undefined}
                      value={data[name] ?? ""}
                      onChange={(e) => {
                        const next =
                          type === "number"
                            ? e.target.value === ""
                              ? null
                              : Number(e.target.value)
                            : e.target.value;
                        set(name, next);
                        // Correcting a count keeps the item's total value and
                        // spreads it across the new count, unless the unit
                        // cost was changed by hand.
                        if (
                          correctingCount &&
                          name === "quantity" &&
                          !("unitCostCents" in costInput) &&
                          record.unitCostCents != null &&
                          record.quantity > 0 &&
                          (next as number) > 0
                        )
                          set(
                            "unitCostCents",
                            Math.round(
                              (record.unitCostCents * record.quantity) /
                                (next as number),
                            ),
                          );
                      }}
                    />
                  )}
                </label>
              ))}
            {kind === "transactions" && (
              <>
                {relation(
                  "jobId",
                  "Related job",
                  "jobs",
                  (r) => !data.vehicleId || r.vehicleId === data.vehicleId,
                )}
                {relation("itemId", "Inventory item", "inventory")}
                <label>
                  Spending type
                  <Select
                    value={data.spendKind || ""}
                    onChange={(e) => set("spendKind", e.target.value)}
                  >
                    <option value="">
                      Automatic · {spendKind({ ...data, spendKind: "" }, state)}
                    </option>
                    {spendKinds.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </Select>
                </label>
                <p className="form-help wide">
                  An expense with an item and quantity adds stock. Refunds and
                  income remove the entered quantity. Leave quantity blank for
                  cash-only entries. Allocation costs on jobs do not create
                  spending. A job fee, such as disposal or a tool rental, is an
                  entry with a related job and no inventory item; it counts
                  toward that job's cost.
                </p>
              </>
            )}
            {kind === "jobs" &&
              record?.status !== "Completed" &&
              ["Planned", "In Progress"].includes(data.status) && (
                <>
                  <label className="wide">
                    Linked maintenance reminder
                    <Select
                      value={data.maintenanceId || ""}
                      onChange={(event) => {
                        const reminder = state.maintenance.find(
                          (entry) => entry.id === event.target.value,
                        );
                        setData((previous: any) => ({
                          ...previous,
                          maintenanceId: event.target.value,
                          ...(reminder
                            ? {
                                plannedDate: reminder.dueDate,
                                plannedMileage: reminder.dueMileage,
                                recurrence: {
                                  intervalMonths: reminder.intervalMonths,
                                  intervalMiles: reminder.intervalMiles,
                                },
                              }
                            : {}),
                        }));
                      }}
                    >
                      <option value="">No linked reminder</option>
                      {state.maintenance
                        .filter(
                          (reminder) =>
                            reminder.vehicleId === data.vehicleId &&
                            !state.jobs.some(
                              (job) =>
                                job.id !== record?.id &&
                                ["Planned", "In Progress"].includes(
                                  job.status,
                                ) &&
                                job.maintenanceId === reminder.id,
                            ),
                        )
                        .map((reminder) => (
                          <option key={reminder.id} value={reminder.id}>
                            {reminder.title}
                          </option>
                        ))}
                    </Select>
                  </label>
                  {(
                    [
                      ["intervalMonths", "Repeat every · months"],
                      ["intervalMiles", "Repeat every · miles"],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field}>
                      {label}
                      <input
                        type="number"
                        min={field === "intervalMonths" ? 1 : 0.0001}
                        max={field === "intervalMonths" ? 1200 : 1e9}
                        step={field === "intervalMonths" ? 1 : "any"}
                        value={data.recurrence[field] ?? ""}
                        onChange={(event) =>
                          set("recurrence", {
                            ...data.recurrence,
                            [field]:
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  ))}
                  <p className="form-help wide">
                    Either threshold can make this job due. Repeats are measured
                    from actual completion. A repeating job shares one reminder;
                    completion offers to create its next planned job. Leave both
                    repeat fields blank for one-time work.
                  </p>
                </>
              )}
            {kind === "vehicles" && (
              <p className="form-help wide">
                Ownership prices are reference fields. Record the purchase or
                sale in Transactions to include it in investment and profit
                totals.
              </p>
            )}
            {kind === "inventory" && !recordPurchase && (
              <p className="form-help wide">
                {newInventory
                  ? "Adds existing stock without creating an expense. Use New purchase to record spending."
                  : "Editing item details does not create another transaction. Use Record purchase on this item to log its expense."}{" "}
                {data.type === "Tool" && "Tools remain reusable."}
                {countChanged && (
                  <>
                    {" "}
                    <strong>
                      Saving corrects the count from {record.quantity} to{" "}
                      {data.quantity ?? 0} and logs it in the item's history.
                    </strong>
                    {data.unitCostCents != null &&
                      ` Unit allocation is ${money(data.unitCostCents)} each, spreading the same total value across the new count; change it if that's wrong.`}
                  </>
                )}
              </p>
            )}
            {kind === "maintenance" && (
              <>
                {relation(
                  "componentId",
                  "Component location",
                  "components",
                  (r) => r.vehicleId === data.vehicleId,
                )}
                <p className="form-help wide">
                  Due when either threshold is reached. A completed job can
                  advance this reminder using its completion date and mileage.
                </p>
              </>
            )}
          </div>
          {kind === "jobs" && (
            <>
              {record?.status === "Completed" && (
                <p className="form-help">
                  {data.status === "Completed"
                    ? "This job is completed. Changes to parts, supplies, amounts, or completion details update stock, installed parts, and reminders automatically when you save."
                    : `Saving moves this job to ${data.status} and undoes its completion: used stock goes back on the shelf, and installed parts and advanced reminders are restored.`}
                </p>
              )}
              <label>
                Description
                <textarea
                  value={data.description || ""}
                  onChange={(e) => set("description", e.target.value)}
                />
              </label>
              <fieldset>
                <legend>Affected component locations</legend>
                <div className="checks">
                  {(state.components || [])
                    .filter((c) => c.vehicleId === data.vehicleId)
                    .map((c) => (
                      <label key={c.id}>
                        <input
                          type="checkbox"
                          checked={(data.componentIds || []).includes(c.id)}
                          onChange={(e) =>
                            set(
                              "componentIds",
                              e.target.checked
                                ? [...(data.componentIds || []), c.id]
                                : data.componentIds.filter(
                                    (id: string) => id !== c.id,
                                  ),
                            )
                          }
                        />
                        {c.title}
                      </label>
                    ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>Steps & checklist</legend>
                {(data.steps || []).map((s: any, i: number) => (
                  <div className="step-row" key={i}>
                    <input
                      type="checkbox"
                      aria-label={`Step ${i + 1} done`}
                      checked={s.done}
                      onChange={(e) =>
                        set(
                          "steps",
                          data.steps.map((v: any, n: number) =>
                            n === i ? { ...v, done: e.target.checked } : v,
                          ),
                        )
                      }
                    />
                    <input
                      aria-label={`Step ${i + 1}`}
                      value={s.text}
                      onChange={(e) =>
                        set(
                          "steps",
                          data.steps.map((v: any, n: number) =>
                            n === i ? { ...v, text: e.target.value } : v,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Remove step"
                      onClick={() =>
                        set(
                          "steps",
                          data.steps.filter((_: any, n: number) => n !== i),
                        )
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="subtle"
                  onClick={() =>
                    set("steps", [
                      ...(data.steps || []),
                      { text: "", done: false },
                    ])
                  }
                >
                  <Plus size={15} />
                  Add step
                </button>
              </fieldset>
              <JobUsage
                usage={data.usage || []}
                setUsage={(change) =>
                  setData((d: any) => ({ ...d, usage: change(d.usage || []) }))
                }
                inventory={inventory}
                state={state}
                vehicleId={data.vehicleId}
                onNewItem={(type, title) => setNewItem({ type, title })}
              />
              {(!planning || data.notes) && notesField}
              {(!planning || data.lessons) && (
                <label>
                  Lessons for next time
                  <textarea
                    value={data.lessons || ""}
                    onChange={(e) => set("lessons", e.target.value)}
                  />
                </label>
              )}
              {planning && !data.notes && !data.lessons && (
                <p className="form-help">
                  Notes & findings and Lessons for next time appear once the job
                  is In Progress.
                </p>
              )}
              <details className="more-details" open={!!record?.links?.length}>
                <summary>More details</summary>
                {linksField}
              </details>
            </>
          )}
          {kind !== "jobs" && (
            <>
              {notesField}
              {linksField}
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <footer>
            <span className="muted">
              {recordPurchase
                ? "Title, quantity, total paid, and purchase date are required."
                : "All details except title are optional unless needed for a linked action."}
            </span>
            <button className="primary" disabled={busy}>
              <Save size={16} />
              {busy
                ? "Saving…"
                : recordPurchase
                  ? isCarPart
                    ? "Add part & record purchase"
                    : "Add item & record purchase"
                  : "Save record"}
            </button>
          </footer>
        </form>
      </section>
      {newItem && (
        <Editor
          kind="inventory"
          state={state}
          vehicleId={data.vehicleId}
          initialValues={newItem}
          onClose={() => setNewItem(null)}
          onSaved={(item) => {
            setCreatedItems((items) => [...items, item]);
            setData((d: any) => ({
              ...d,
              usage: [...(d.usage || []), usageFor(item)],
            }));
            setNewItem(null);
          }}
        />
      )}
    </div>
  );
}
export function ActionDialog({
  title,
  description,
  children,
  onClose,
  onSubmit,
  destructive = false,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  destructive?: boolean;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialog(() => {
    if (!busy) onClose();
  });
  return (
    <div className="modal-backdrop">
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="action-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <h2>{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
            disabled={busy}
          >
            <X />
          </button>
        </header>
        {description && <p className="muted">{description}</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setError("");
            setBusy(true);
            try {
              await onSubmit();
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {children}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <footer>
            <button type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              className={destructive ? "danger" : "primary"}
              disabled={busy}
            >
              {busy ? (destructive ? "Deleting…" : "Saving…") : title}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
