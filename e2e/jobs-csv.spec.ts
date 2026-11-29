import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { choose } from "./choose";

test("Jobs downloads the filtered and sorted CSV on desktop and phone", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./#jobs");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  for (const [title, status, category, plannedDate] of [
    ['CSV export B, "brakes" — café', "Planned", "Brakes", "2026-10-02"],
    ["CSV export A", "Planned", "Brakes", "2026-10-01"],
    ["CSV export cancelled", "Cancelled", "Brakes", "2026-10-01"],
    ["CSV export other category", "Planned", "Filters", "2026-10-01"],
  ]) {
    await page.getByRole("button", { name: "New job" }).first().click();
    const editor = page.getByRole("dialog", { name: "New record" });
    await editor.getByLabel("Title", { exact: true }).fill(title);
    await choose(editor.getByLabel("Status"), status);
    await editor.getByLabel("Category").fill(category);
    await editor.getByLabel("Planned date", { exact: true }).fill(plannedDate);
    await editor.getByRole("button", { name: "Save record" }).click();
    await page.getByRole("button", { name: "Close record" }).click();
  }

  const exportButton = page.getByRole("button", {
    name: "Export CSV",
    exact: true,
  });
  await page.getByLabel("Search Jobs").fill("CSV export");
  await page
    .locator(".status-tabs")
    .getByRole("button", { name: /^Planned/ })
    .click();
  await choose(page.getByLabel("Filter by category"), "Brakes");
  await choose(page.getByLabel("Filter by vehicle"), {
    label: "2013 Toyota Prius",
  });
  await page.getByRole("button", { name: /^Sort by job/ }).click();
  await expect(page.locator(".table-row strong")).toHaveText([
    "CSV export A",
    'CSV export B, "brakes" — café',
  ]);
  const downloadPromise = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^garage-ledger-jobs-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv.startsWith("\ufeff")).toBeTruthy();
  expect(csv).toContain('"CSV export B, ""brakes"" — café"');
  expect(csv.indexOf('"CSV export A"')).toBeLessThan(
    csv.indexOf('"CSV export B'),
  );
  expect(csv).not.toContain("CSV export cancelled");
  expect(csv).not.toContain("CSV export other category");
  expect(csv.split("\r\n")).toHaveLength(4);
  await page
    .getByText("From", { exact: true })
    .locator("input")
    .fill("2026-10-02");
  await page
    .getByText("To", { exact: true })
    .locator("input")
    .fill("2026-10-02");
  await expect(page.locator(".table-row")).toHaveCount(1);

  await page.setViewportSize({ width: 320, height: 740 });
  await expect(exportButton).toBeVisible();
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "test-results/jobs-csv-mobile.png" });
  const phoneDownloadPromise = page.waitForEvent("download");
  await exportButton.click();
  const phoneDownload = await phoneDownloadPromise;
  const phoneCsv = await readFile((await phoneDownload.path())!, "utf8");
  expect(phoneCsv).toContain('"CSV export B, ""brakes"" — café"');
  expect(phoneCsv).not.toContain('"CSV export A"');
  await page.getByLabel("Search Jobs").fill("CSV no matching jobs");
  await expect(exportButton).toBeDisabled();
  expect(errors).toEqual([]);
});
