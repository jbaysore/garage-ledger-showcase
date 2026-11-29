import { test, expect } from "@playwright/test";
import { choose } from "./choose";

test("delete confirmation cancels safely and retries a committed deletion", async ({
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
  const editor = page.getByRole("dialog", { name: "New record" });
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Delete browser fixture job");
  await editor.getByRole("button", { name: "Save record" }).click();
  const drawer = page.locator(".detail-drawer");
  await drawer.getByRole("button", { name: "Delete job", exact: true }).click();
  let confirmation = page.getByRole("dialog", {
    name: "Delete job",
    exact: true,
  });
  await expect(confirmation).toContainText("Delete browser fixture job");
  await expect(confirmation).toContainText("Existing transactions");
  await page.screenshot({ path: "test-results/delete-job-desktop.png" });
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(
    drawer.getByRole("button", { name: "Delete job", exact: true }),
  ).toBeFocused();
  await expect(drawer).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await drawer.getByRole("button", { name: "Delete job", exact: true }).click();
  confirmation = page.getByRole("dialog", { name: "Delete job", exact: true });
  await page.screenshot({ path: "test-results/delete-job-mobile.png" });
  expect(
    await confirmation.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await confirmation
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await drawer.getByRole("button", { name: "Close record" }).click();
  const row = page
    .locator(".table-row")
    .filter({ hasText: "Delete browser fixture job" });
  await expect(row).toHaveCount(1);
  await row.click();
  await drawer.getByRole("button", { name: "Delete job", exact: true }).click();
  let dropped = false;
  await page.route("**/api/jobs/*", async (route) => {
    if (route.request().method() === "DELETE" && !dropped) {
      dropped = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await confirmation
    .getByRole("button", { name: "Delete job", exact: true })
    .click();
  await expect(confirmation.getByRole("alert")).toContainText(
    "Failed to fetch",
  );
  await confirmation
    .getByRole("button", { name: "Delete job", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Job deleted");
  await expect(page.locator("main")).toBeFocused();
  await expect(row).toHaveCount(0);
  await page.unroute("**/api/jobs/*");
  await page.reload();
  await expect(row).toHaveCount(0);
  await choose(page.getByLabel("Go to station"), "search");
  await page.getByLabel("Search the garage").fill("Delete browser fixture job");
  await expect(page.locator(".search-result")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("completed jobs can be deleted with an explanation of retained completion effects", async ({
  page,
}) => {
  await page.goto("./#jobs");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await page.getByRole("button", { name: "New job" }).first().click();
  const editor = page.getByRole("dialog", { name: "New record" });
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Delete completed browser job");
  await editor.getByRole("button", { name: "Save record" }).click();
  await page
    .locator(".detail-drawer")
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Complete job", exact: true })
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await expect(page.locator(".detail-meta")).toContainText("Completed");
  await page.getByRole("button", { name: "Delete job", exact: true }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Delete job",
    exact: true,
  });
  await expect(confirmation).toContainText(
    "Reopen for correction before deleting",
  );
  await confirmation
    .getByRole("button", { name: "Delete job", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page
      .locator(".table-row")
      .filter({ hasText: "Delete completed browser job" }),
  ).toHaveCount(0);
});
