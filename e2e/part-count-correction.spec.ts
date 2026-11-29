import { test, expect } from "@playwright/test";
import { choose } from "./choose";
test("a part recorded as one can be corrected to two and installed on both sides", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./#parts");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await page
    .getByRole("button", { name: "Add part", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New record" });
  await editor.getByLabel("Part name", { exact: true }).fill("Pad pair test");
  await editor.getByLabel("Part number").fill("PADS-2");
  await choose(editor.getByLabel("Adding inventory"), "owned");
  await editor.getByLabel("Opening quantity").fill("1");
  await editor.getByLabel("Unit allocation cost").fill("60.00");
  await editor.getByRole("button", { name: "Save record" }).click();

  // Correct the count from 1 to 2 in the part's own edit form.
  await page.getByRole("button", { name: "Edit details" }).click();
  editor = page.getByRole("dialog", { name: "Edit record" });
  await editor.getByLabel("Quantity on hand").fill("2");
  await expect(editor.getByLabel("Unit allocation cost")).toHaveValue("30.00");
  await expect(editor).toContainText("corrects the count from 1 to 2");
  await editor.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator(".quantity-display")).toContainText("2");
  await page.getByRole("button", { name: "Close record" }).click();

  // One job installs one pad on each side.
  await choose(page.getByLabel("Go to station"), "jobs");
  await page.getByRole("button", { name: "New job" }).first().click();
  const job = page.getByRole("dialog", { name: "New record" });
  await job.getByLabel("Title", { exact: true }).fill("Front pads both sides");
  const search = job.getByLabel("Search parts & supplies", { exact: true });
  const rows = job.locator(".usage-row");
  for (const side of ["Front left brake pads", "Front right brake pads"]) {
    await search.fill("pad pair");
    await search.press("Enter");
    await choose(rows.last().getByLabel("Install at"), { label: side });
  }
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByLabel("Total allocation")).toHaveValue("30.00");
  await job.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Complete job", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Complete job" })
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await expect(page.locator(".detail-meta")).toContainText("Completed");
  await expect(page.locator(".job-cost")).toContainText("$60.00");
  await page.getByRole("button", { name: "Close record" }).click();

  // Both sides of the car now show the new pads.
  await choose(page.getByLabel("Go to station"), "car");
  for (const side of ["Front left brake pads", "Front right brake pads"]) {
    await page.getByLabel("Search components").fill(side);
    await page.getByRole("button", { name: side, exact: true }).click();
    await expect(page.locator(".detail-drawer")).toContainText("PADS-2");
    await page.getByRole("button", { name: "Close record" }).click();
  }
  expect(errors).toEqual([]);
});
