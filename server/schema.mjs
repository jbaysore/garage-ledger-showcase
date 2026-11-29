import { z } from "zod";
import { garageDate } from "../shared/time.mjs";
import { spendKinds } from "../shared/money.mjs";
const text = z.string().max(30000).default("");
const title = z.string().trim().min(1).max(300);
const ref = z.string().max(200).default("");
const number = z.number().finite().min(0).max(1e9).nullable().default(null);
const cents = z.number().int().min(0).max(1e12).nullable().default(null);
// Stock can be used in partial units, such as a quarter of a can. Four decimal
// places keep repeated fractional use from drifting (0.1 + 0.2 stays 0.3).
export const amount = (n) => Math.round(n * 1e4) / 1e4;
const date = z
  .string()
  .refine(
    (s) =>
      s === "" ||
      (/^\d{4}-\d{2}-\d{2}$/.test(s) &&
        !Number.isNaN(Date.parse(s)) &&
        new Date(s).toISOString().slice(0, 10) === s),
    "Use a valid date",
  )
  .default("");
const link = z
  .string()
  .max(2000)
  .refine((s) => {
    try {
      return ["https:", "http:"].includes(new URL(s).protocol);
    } catch {
      return false;
    }
  }, "Use an http or https link");
const common = {
  title,
  notes: text,
  links: z.array(link).max(100).default([]),
  category: z.string().max(100).default(""),
  vehicleId: ref,
};
export const schemas = {
  vehicles: z.object({
    ...common,
    make: text,
    model: text,
    year: z.number().int().min(1886).max(2200).nullable().default(null),
    trim: text,
    color: text,
    vin: text,
    plate: text,
    mileage: number,
    // Dated odometer history; the timeline uses it to place records in time
    // and distance. Changing the odometer in the profile adds one for today.
    odometerReadings: z
      .array(
        z.object({
          date: date.refine((s) => s !== "", "Enter the reading date"),
          mileage: z.number().finite().min(0).max(1e9),
        }),
      )
      .max(5000)
      .default([]),
    status: z.enum(["Owned", "Sold", "Archived"]).default("Owned"),
    purchaseDate: date,
    purchasePriceCents: cents,
    seller: text,
    condition: text,
    engine: text,
    transmission: text,
    fuel: text,
    registrationDate: date,
    insurance: text,
    saleDate: date,
    salePriceCents: cents,
    buyer: text,
  }),
  inventory: z.object({
    ...common,
    type: z.enum(["Part", "Tool", "Supply", "Miscellaneous"]).default("Part"),
    quantity: number.transform((n) => amount(n ?? 0)),
    unit: z.string().max(80).default("each"),
    location: text,
    condition: text,
    brand: text,
    partNumber: text,
    unitCostCents: cents,
    purchaseDate: date,
    vendor: text,
  }),
  transactions: z.object({
    ...common,
    date,
    amountCents: z.number().int().min(1).max(1e12),
    direction: z.enum(["Expense", "Income", "Refund"]).default("Expense"),
    vendor: text,
    jobId: ref,
    itemId: ref,
    quantity: number,
    stockAlreadyRecorded: z.boolean().default(false),
    // Empty means automatic: worked out from the linked item or job.
    spendKind: z.enum(["", ...spendKinds]).default(""),
  }),
  jobs: z.object({
    ...common,
    status: z
      .enum(["Planned", "In Progress", "Completed", "Cancelled"])
      .default("Planned"),
    description: text,
    priority: z.enum(["Low", "Normal", "High"]).default("Normal"),
    plannedDate: date,
    plannedMileage: number,
    maintenanceId: ref,
    startDate: date,
    completionDate: date,
    completionMileage: number,
    estimatedCostCents: cents,
    actualCostCents: cents,
    // True when the actual allocation was typed in rather than calculated
    // from the parts and supplies used; a typed value is never overwritten.
    actualCostManual: z.boolean().default(false),
    shopQuoteCents: cents,
    shopQuoteSource: text,
    minutes: number,
    lessons: text,
    steps: z
      .array(z.object({ text: title, done: z.boolean().default(false) }))
      .max(300)
      .default([]),
    componentIds: z.array(ref).max(200).default([]),
    usage: z
      .array(
        z.object({
          itemId: title,
          quantity: z
            .number()
            .positive()
            .max(1e6)
            .transform(amount)
            .refine((n) => n > 0, "Use at least 0.0001 of an item"),
          componentId: ref,
          costCents: cents,
        }),
      )
      .max(200)
      .default([]),
    repeatOf: ref,
  }),
  plans: z.object({
    ...common,
    budgetCents: cents,
    make: text,
    model: text,
    year: z.number().int().min(1886).max(2200).nullable().default(null),
    convertedVehicleId: ref,
  }),
  components: z.object({
    ...common,
    key: title,
    system: title,
    partOrigin: z
      .enum(["Unknown", "Factory stock (default)", "Replacement"])
      .default("Unknown"),
    status: z
      .enum(["Unknown", "Good", "Inspect", "Replace"])
      .default("Unknown"),
    brand: text,
    partNumber: text,
    purchaseDate: date,
    installationDate: date,
    installationMileage: number,
    costCents: cents,
    currentItemId: ref,
    currentJobId: ref,
  }),
  maintenance: z.object({
    ...common,
    componentId: ref,
    dueDate: date,
    dueMileage: number,
    intervalMonths: z.number().int().min(1).max(1200).nullable().default(null),
    intervalMiles: number,
    lastJobId: ref,
  }),
};
export const inventoryPurchaseSchema = schemas.inventory.extend({
  quantity: z.number().finite().positive().max(1e9),
  purchaseDate: date.refine((value) => value !== "", "Enter a purchase date"),
  purchase: z
    .object({ amountCents: schemas.transactions.shape.amountCents })
    .strict(),
});
export const recurrenceSchema = z.object({
  intervalMonths: schemas.maintenance.shape.intervalMonths,
  intervalMiles: number.refine(
    (value) => value == null || value > 0,
    "Repeat miles must be greater than zero",
  ),
});
export function parse(kind, data) {
  if (!schemas[kind]) throw Error("Unknown record type");
  return schemas[kind].parse(data);
}
export function dueStatus(m, vehicle, today = garageDate()) {
  const dateDue = m.dueDate && m.dueDate <= today;
  const milesDue =
    m.dueMileage !== null &&
    vehicle?.mileage != null &&
    vehicle.mileage >= m.dueMileage;
  if (dateDue || milesDue)
    return (m.dueDate && m.dueDate < today) ||
      (milesDue && vehicle.mileage > m.dueMileage)
      ? "Overdue"
      : "Due";
  return !m.dueDate && m.dueMileage === null
    ? "Not scheduled"
    : m.dueMileage !== null && vehicle?.mileage == null
      ? "Mileage unknown"
      : "Upcoming";
}
