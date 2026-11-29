import { garageDate } from "../shared/time.mjs";
export type RecordData = {
  id: string;
  kind: string;
  version: number;
  title: string;
  [key: string]: any;
};
export type GarageState = Record<string, RecordData[]>;
export const base = import.meta.env.BASE_URL.replace(/\/$/, "");
let csrf = "";
export async function api(
  url: string,
  body?: unknown,
  method?: string,
  key?: string,
): Promise<any> {
  const form = body instanceof FormData;
  const response = await fetch(base + "/api" + url, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body !== undefined && !form
        ? { "Content-Type": "application/json" }
        : {}),
      "X-CSRF-Token": csrf,
      ...(body !== undefined
        ? { "Idempotency-Key": key || crypto.randomUUID() }
        : {}),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(data.error || "Request failed"), {
      status: response.status,
    });
  if (data.csrf) csrf = data.csrf;
  return data;
}
export const money = (c: number | null | undefined) =>
  c == null
    ? "Not recorded"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(c / 100);
export function parseMoney(s: string) {
  if (s === "") return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s))
    throw Error("Use dollars with at most two decimal places");
  const [d, f = ""] = s.split(".");
  return Number(d) * 100 + Number(f.padEnd(2, "0"));
}
export const date = () => garageDate();
