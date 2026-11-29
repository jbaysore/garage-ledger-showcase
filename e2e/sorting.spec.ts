import { test, expect } from "@playwright/test";
import { choose } from "./choose";
test("table headers sort jobs ascending, descending, then back", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./#jobs");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  for (const [title, status] of [
    ["Sorting job C", "Planned"],
    ["Sorting job A", "Cancelled"],
    ["Sorting job B", "In Progress"],
  ]) {
    await page.getByRole("button", { name: "New job" }).first().click();
    const editor = page.getByRole("dialog", { name: "New record" });
    await editor.getByLabel("Title", { exact: true }).fill(title);
    await choose(editor.getByLabel("Status"), status);
    await editor.getByRole("button", { name: "Save record" }).click();
    await page.getByRole("button", { name: "Close record" }).click();
  }
  await page.getByLabel("Search Jobs").fill("Sorting job");
  const titles = page.locator(".table-row strong");
  const original = await titles.allTextContents();
  expect(original).toHaveLength(3);

  const byJob = page.getByRole("button", { name: /^Sort by job/ });
  await byJob.click();
  await expect(titles).toHaveText([
    "Sorting job A",
    "Sorting job B",
    "Sorting job C",
  ]);
  await expect(byJob).toHaveAccessibleName("Sort by job, sorted ascending");
  await byJob.click();
  await expect(titles).toHaveText([
    "Sorting job C",
    "Sorting job B",
    "Sorting job A",
  ]);
  await byJob.click();
  await expect(titles).toHaveText(original);

  // Status sorts in workflow order rather than alphabetically.
  await page.getByRole("button", { name: /^Sort by status/ }).click();
  await expect(titles).toHaveText([
    "Sorting job C",
    "Sorting job B",
    "Sorting job A",
  ]);
  expect(errors).toEqual([]);
});

test("long dropdowns list A to Z and can be searched", async ({ page }) => {
  await page.goto("./#car");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  const systems = page.getByLabel("Isolate system");
  await systems.click();
  const options = page.getByRole("option");
  const labels = await options.allTextContents();
  // "All systems" stays pinned first; the rest are alphabetical.
  expect(labels[0]).toBe("All systems");
  expect(labels.slice(1)).toEqual(
    [...labels.slice(1)].sort((a, b) => a.localeCompare(b)),
  );
  const search = page.getByRole("searchbox", { name: "Search Isolate system" });
  await expect(search).toBeFocused();
  await search.fill("bra");
  await expect(options).toHaveText(["Brakes"]);
  await search.fill("zzz");
  await expect(options).toHaveCount(0);
  await expect(page.getByRole("listbox")).toContainText("No matches");
  await search.fill("steer");
  await expect(options).toHaveText(["Steering"]);
  await search.press("Enter");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(systems).toHaveAttribute("data-value", "Steering");
  await expect(systems).toBeFocused();
  // Typing on a closed long list starts a search with that letter.
  await systems.press("w");
  await expect(search).toHaveValue("w");
  await search.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  // Short lists stay in their own order with no search box.
  await choose(page.getByLabel("Go to station"), "jobs");
  await page.getByRole("button", { name: "New job" }).first().click();
  await page.getByRole("dialog").getByLabel("Status").click();
  await expect(page.locator(".select-search")).toHaveCount(0);
  await expect(options).toHaveText(["Planned", "In Progress", "Cancelled"]);
  await page.keyboard.press("Escape");

  // Searching a long list inside a dialog keeps the dialog open.
  const editor = page.getByRole("dialog", { name: "New record" });
  await editor.getByRole("button", { name: "Add part or supply" }).click();
  const installAt = editor.getByLabel("Install at");
  await installAt.click();
  const spots = page.getByRole("searchbox", { name: "Search Install at" });
  await expect(spots).toBeFocused();
  await spots.fill("front left brake r");
  await expect(options).toHaveText(["Front left brake rotor"]);
  await spots.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(editor).toBeVisible();
  await installAt.click();
  await spots.fill("front left brake r");
  await spots.press("Enter");
  await expect(installAt).toContainText("Front left brake rotor");
  await expect(installAt).toBeFocused();
  await expect(editor).toBeVisible();
});
