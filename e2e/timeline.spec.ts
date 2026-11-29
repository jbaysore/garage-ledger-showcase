import { test, expect } from "@playwright/test";
import { choose } from "./choose";

test("the timeline places jobs and readings by date, mileage or both", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./#car");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();

  // A car of its own keeps this test independent of the others.
  await page.getByRole("button", { name: "Add vehicle" }).first().click();
  let editor = page.getByRole("dialog", { name: "New record" });
  await editor.getByLabel("Title", { exact: true }).fill("Timeline test car");
  await editor.getByLabel("Odometer · miles").fill("100000");
  await editor.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close record" }).click();
  for (const [title, plannedMileage] of [
    ["Timeline planned job", "105000"],
    ["Timeline undated job", ""],
  ]) {
    await choose(page.getByLabel("Go to station"), "jobs");
    await page.getByRole("button", { name: "New job" }).first().click();
    editor = page.getByRole("dialog", { name: "New record" });
    await editor.getByLabel("Title", { exact: true }).fill(title);
    if (plannedMileage)
      await editor.getByLabel("Planned mileage").fill(plannedMileage);
    await editor.getByRole("button", { name: "Save record" }).click();
    await page.getByRole("button", { name: "Close record" }).click();
  }

  await choose(page.getByLabel("Go to station"), "car");
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect(page).toHaveURL(/#timeline$/);
  await page.getByRole("button", { name: "All history", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Timeline", exact: true }),
  ).toBeVisible();
  const track = page.getByRole("region", { name: /Timeline of/ });
  const readings = track.locator(".timeline-card.source-reading");
  // Saving the profile odometer recorded today's reading.
  await expect(readings).toHaveCount(1);
  const planned = track
    .locator(".timeline-card")
    .filter({ hasText: "Timeline planned job" });
  // One reading cannot estimate anything yet, so the planned job waits below.
  const unplaced = page.getByRole("region", { name: "Not on the timeline" });
  await expect(planned).toHaveCount(0);
  await expect(unplaced).toContainText("Timeline planned job");
  await expect(unplaced).toContainText("Timeline undated job");

  await page.getByRole("button", { name: "Log reading" }).click();
  let dialog = page.getByRole("dialog", { name: "Log reading" });
  await dialog.getByLabel("Reading date").fill("2026-01-01");
  await dialog.getByLabel("Odometer · miles").fill("90000");
  await dialog.getByRole("button", { name: "Log reading" }).click();
  await expect(readings).toHaveCount(2);
  // Two readings give an estimate, placing the planned job by its mileage.
  await expect(planned).toHaveClass(/estimated/);
  await expect(planned).toContainText("≈");
  await expect(planned).toContainText("105,000 mi");
  await expect(unplaced).not.toContainText("Timeline planned job");
  await expect(unplaced).toContainText("No date or mileage");
  await expect(unplaced).toContainText("Timeline undated job");

  await page.getByRole("button", { name: "Mileage", exact: true }).click();
  await expect(planned).not.toHaveClass(/estimated/);
  await expect(track.locator(".tick.top").first()).toContainText("mi");
  await page.getByRole("button", { name: "Both", exact: true }).click();
  await expect(track.locator(".tick.bottom").first()).toContainText("mi");
  await expect(track.locator(".tick.top").first()).not.toContainText("mi");

  // The legend toggles a source off and on.
  await page.locator(".legend-chip.source-reading").click();
  await expect(readings).toHaveCount(0);
  await page.locator(".legend-chip.source-reading").click();
  await expect(readings).toHaveCount(2);

  await planned.locator(".timeline-card-main").click();
  await expect(page.locator(".detail-drawer")).toContainText(
    "Timeline planned job",
  );
  await page.getByRole("button", { name: "Close record" }).click();

  await readings.filter({ hasText: "90,000 mi" }).click();
  dialog = page.getByRole("dialog", { name: "Save reading" });
  await dialog.getByRole("button", { name: "Delete reading" }).click();
  await expect(readings).toHaveCount(1);

  // A newer, higher reading also updates the car's odometer.
  await page.getByRole("button", { name: "Log reading" }).click();
  dialog = page.getByRole("dialog", { name: "Log reading" });
  await dialog.getByLabel("Odometer · miles").fill("101000");
  await dialog.getByRole("button", { name: "Log reading" }).click();
  await expect(readings).toHaveCount(2);
  await page.getByRole("button", { name: "Back to My Car" }).click();
  await expect(page).toHaveURL(/#car$/);
  await expect(
    page.locator(".stat").filter({ hasText: "ODOMETER" }),
  ).toContainText("101,000");

  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Timeline", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Select vehicle")).toContainText(
    "Timeline test car",
  );

  // Archive the test car so later tests start on the Prius again.
  await page.getByRole("button", { name: "Back to My Car" }).click();
  await page.getByRole("button", { name: "Edit profile" }).click();
  editor = page.getByRole("dialog", { name: "Edit record" });
  await choose(editor.getByLabel("Ownership"), "Archived");
  await editor.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close record" }).click();
  expect(errors).toEqual([]);
});
