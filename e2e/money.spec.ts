import { test, expect } from "@playwright/test";
import { choose } from "./choose";
test("a job's shop price shows its savings and feeds the money overview", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./#jobs");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await page.getByRole("button", { name: "New job" }).first().click();
  const job = page.getByRole("dialog", { name: "New record" });
  await job.getByLabel("Title", { exact: true }).fill("Shop comparison test");
  // Category suggests built-in maintenance areas as you type.
  await job.getByLabel("Category").fill("bra");
  await page.getByRole("option", { name: "Brakes", exact: true }).click();
  await expect(job.getByLabel("Category")).toHaveValue("Brakes");
  await job.getByLabel("Shop price").fill("150.00");
  await expect(job.getByLabel("Shop quote from")).toHaveCount(0);
  await expect(job.getByLabel("Estimated allocation")).toHaveCount(0);
  await job.getByRole("button", { name: "Save record" }).click();
  const cost = page.locator(".job-cost");
  await expect(cost).toContainText("$150.00");
  await expect(cost).toContainText("Your cost becomes final");
  await page.getByRole("button", { name: "Complete job", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Complete job" })
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await expect(page.locator(".detail-meta")).toContainText("Completed");
  await expect(cost).toContainText("Saved$150.00");
  // Completed jobs save edits directly, with no correction reason.
  await page.getByRole("button", { name: "Edit details" }).click();
  const edit = page.getByRole("dialog", { name: "Edit record" });
  await expect(edit).toContainText("This job is completed");
  await edit.getByLabel("Completed", { exact: true }).fill("2026-09-30");
  await edit.getByLabel("Actual allocation").fill("20.00");
  await edit.getByRole("button", { name: "Save record" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.locator(".detail-meta")).toContainText("Completed");
  await expect(page.locator(".detail-scroll")).toContainText("2026-09-30");
  await expect(cost).toContainText("$20.00 · entered by hand");
  await expect(cost).toContainText("Saved$130.00");
  await page.getByRole("button", { name: "Close record" }).click();

  await choose(page.getByLabel("Go to station"), "transactions");
  const overview = page.getByRole("region", { name: "Maintenance money" });
  await expect(
    overview.locator(".stat").filter({ hasText: "SAVED VS. A SHOP" }),
  ).toContainText("$130.00");
  await expect(overview).toContainText("TOOLS BOUGHT");
  await expect(overview).toContainText("TOOL PAYBACK");

  // The edit form can move a completed job to another status.
  await choose(page.getByLabel("Go to station"), "jobs");
  await page
    .getByRole("button", { name: /Shop comparison test/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Edit details" }).click();
  await choose(edit.getByLabel("Status"), "In Progress");
  await expect(edit).toContainText("undoes its completion");
  await edit.getByRole("button", { name: "Save record" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.locator(".detail-meta")).toContainText("In Progress");
  await expect(
    page.getByRole("button", { name: "Complete job", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
