import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { choose } from "./choose";
import { garageDate } from "../shared/time.mjs";

async function session(page: Page) {
  await page.goto("./#garage");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome to the garage.", exact: true }),
  ).toBeVisible();
  const response = await page.request.get("api/session");
  const { csrf } = await response.json();
  return async (kind: string, data: object) => {
    const result = await page.request.post("api/records/" + kind, {
      data,
      headers: {
        origin: "http://127.0.0.1:3881",
        "x-csrf-token": csrf,
        "idempotency-key": randomUUID(),
      },
    });
    expect(result.ok(), await result.text()).toBeTruthy();
    return result.json();
  };
}

test("planned jobs show and sort their scheduled mileage", async ({ page }) => {
  const create = await session(page);
  const vehicleId = await page
    .getByLabel("Select garage vehicle")
    .getAttribute("data-value");
  for (const data of [
    { title: "Mileage table later", plannedMileage: 100000 },
    { title: "Mileage table first", plannedMileage: 0 },
    { title: "Mileage table unset" },
  ])
    await create("jobs", { vehicleId, ...data });
  await page.reload();
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  await page.getByRole("button", { name: /^Planned\s*\d+$/ }).click();
  await page.getByLabel("Search Jobs").fill("Mileage table");

  const sortMileage = page.getByRole("button", {
    name: /^Sort by planned mileage/,
  });
  await sortMileage.click();
  const mileage = page.locator(".planned-mileage");
  await expect(mileage).toHaveText(["0 mi", "100,000 mi", "—"]);
  await sortMileage.click();
  await expect(mileage).toHaveText(["100,000 mi", "0 mi", "—"]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(mileage.first()).toBeVisible();
});

test("planning alerts, urgency groups, ranges, saved filters and quick actions use scheduled jobs", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const create = await session(page);
  const car = await create("vehicles", {
    title: "Maintenance planning car",
    mileage: 100000,
  });
  for (const data of [
    { title: "Service due today", plannedDate: garageDate() },
    { title: "Overdue inspection", plannedMileage: 99999 },
    { title: "Soon tire rotation", plannedMileage: 101000 },
    { title: "Later fluid service", plannedMileage: 110000 },
    { title: "Unscheduled maintenance" },
    { title: "Cancelled work", status: "Cancelled", plannedMileage: 99000 },
  ])
    await create("jobs", { vehicleId: car.id, ...data });
  await page.reload();
  await choose(page.getByLabel("Select garage vehicle"), car.id);
  const alerts = page.locator(".garage-maintenance-alerts");
  await expect(
    alerts.getByRole("button", { name: "2 due", exact: true }),
  ).toBeVisible();
  await expect(
    alerts.getByRole("button", { name: "1 due soon", exact: true }),
  ).toBeVisible();
  await alerts.getByRole("button", { name: "2 due", exact: true }).click();
  await expect(page).toHaveURL(/#timeline\?view=due&range=all$/);
  const list = page.getByRole("region", {
    name: "Upcoming maintenance",
    exact: true,
  });
  await expect(list).toContainText("Service due today");
  await expect(list).toContainText("Overdue inspection");
  await expect(list).not.toContainText("Soon tire rotation");
  await page
    .getByRole("button", { name: "Upcoming work", exact: true })
    .click();
  await expect(list).toContainText("Soon tire rotation");
  await expect(list).not.toContainText("Cancelled work");
  await choose(page.getByLabel("Planning range", { exact: true }), "1000miles");
  await expect(list).not.toContainText("Later fluid service");
  await expect(
    list.getByRole("region", { name: "Cannot assess this range" }),
  ).toContainText("Unscheduled maintenance");
  await page.getByRole("button", { name: "Mileage", exact: true }).click();
  await page.locator(".legend-chip.source-maintenance").click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Mileage", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".legend-chip.source-maintenance")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(
    page.getByLabel("Planning range", { exact: true }),
  ).toContainText("Next 1,000 miles");
  const dueRow = list
    .locator("article")
    .filter({ hasText: "Service due today" });
  await dueRow.getByRole("button", { name: "Start", exact: true }).click();
  await expect(dueRow).toContainText("In Progress");
  await dueRow
    .getByRole("button", { name: "Edit schedule", exact: true })
    .click();
  let editor = page.getByRole("dialog", { name: "Edit record", exact: true });
  await editor.getByLabel("Planned mileage").fill("100300");
  await editor
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  await expect(dueRow).toContainText("100,300 mi");
  await dueRow.getByRole("button", { name: "Complete", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Complete job", exact: true });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  await expect(
    dueRow.getByRole("button", { name: "Complete", exact: true }),
  ).toBeFocused();
  await page.screenshot({ path: "runtime/verification/planning-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".planning-list")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({ path: "runtime/verification/planning-phone.png" });
  await page.getByRole("button", { name: "Log reading", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Log reading", exact: true });
  await dialog.getByLabel("Odometer · miles").fill("100100");
  await dialog
    .getByRole("button", { name: "Log reading", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Mileage context" }),
  ).toContainText("100,100 mi recorded");
  await page
    .getByRole("button", { name: "Back to My Car", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  editor = page.getByRole("dialog", { name: "Edit record", exact: true });
  await choose(editor.getByLabel("Ownership"), "Archived");
  await editor
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  expect(errors).toEqual([]);
});

test("a recurring job previews its next schedule, creates one successor, and can leave only a reminder", async ({
  page,
}) => {
  const create = await session(page);
  const car = await create("vehicles", {
    title: "Recurring service car",
    mileage: 100000,
  });
  await page.goto("./#timeline");
  await page.reload();
  await choose(page.getByLabel("Select vehicle", { exact: true }), car.id);
  await page
    .getByRole("button", { name: "New scheduled job", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "New record", exact: true });
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Recurring oil service");
  await editor.getByLabel("Planned date", { exact: true }).fill(garageDate());
  await editor.getByLabel("Planned mileage").fill("100000");
  await editor.getByLabel("Repeat every · months", { exact: true }).fill("1");
  await editor.getByLabel("Repeat every · miles", { exact: true }).fill("5000");
  await editor
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  const list = page.getByRole("region", {
    name: "Upcoming maintenance",
    exact: true,
  });
  await expect(list.locator("article")).toHaveCount(1);
  await list.getByRole("button", { name: "Complete", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Complete job", exact: true });
  await dialog
    .getByLabel("Completion date", { exact: true })
    .fill("2027-01-31");
  await dialog.getByLabel("Completion mileage").fill("100200");
  await expect(
    dialog.getByLabel("Create next planned job", { exact: true }),
  ).toBeChecked();
  await expect(dialog.locator(".recurrence-preview")).toContainText(
    "2027-02-28 or 105,200 mi",
  );
  const completion = page.waitForResponse(
    (response) =>
      response.url().endsWith("/complete") &&
      response.request().method() === "POST",
  );
  await dialog
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  expect((await completion).ok()).toBeTruthy();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  await expect(list.locator("article")).toHaveCount(1);
  await expect(list).toContainText("2027-02-28 or 105,200 mi");
  await list.getByRole("button", { name: "Complete", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Complete job", exact: true });
  await dialog
    .getByLabel("Completion date", { exact: true })
    .fill("2027-02-28");
  await dialog.getByLabel("Completion mileage").fill("105200");
  await dialog.getByLabel("Create next planned job", { exact: true }).uncheck();
  await dialog
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  await expect(list.locator("article")).toHaveCount(1);
  await expect(list).toContainText("2027-03-28 or 110,200 mi");
  await list
    .getByRole("button", { name: "Create planned job", exact: true })
    .click();
  const nextEditor = page.getByRole("dialog", {
    name: "New record",
    exact: true,
  });
  await expect(
    nextEditor.getByLabel("Planned date", { exact: true }),
  ).toHaveValue("2027-03-28");
  await nextEditor
    .getByRole("button", { name: "Save record", exact: true })
    .click();
  await page.getByRole("button", { name: "Close record", exact: true }).click();
  await expect(list.locator("article")).toHaveCount(1);
  await expect(
    list.getByRole("button", { name: "Complete", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to My Car", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  const carEditor = page.getByRole("dialog", {
    name: "Edit record",
    exact: true,
  });
  await choose(carEditor.getByLabel("Ownership"), "Archived");
  await carEditor
    .getByRole("button", { name: "Save record", exact: true })
    .click();
});
