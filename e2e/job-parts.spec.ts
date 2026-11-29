import { test, expect } from "@playwright/test";
import { choose } from "./choose";
test("jobs add new car parts in place and find shelf items by search", async ({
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
  const job = page.getByRole("dialog", { name: "New record" }).first();
  await job.getByLabel("Title", { exact: true }).fill("Job parts search test");
  await job.getByRole("button", { name: "New car part" }).click();
  const part = page.getByRole("dialog", { name: "New record" }).last();
  await expect(part.getByRole("heading")).toHaveText("New car part");
  await expect(part.getByLabel("For vehicle")).not.toHaveAttribute(
    "data-value",
    "",
  );
  await part.getByLabel("Part name", { exact: true }).fill("Job search pads");
  await part.getByLabel("Manufacturer / brand").fill("Searchbrand");
  await part.getByLabel("Part number").fill("JSP-42");
  // Already owned keeps this test's stock out of the shared spending totals.
  await choose(part.getByLabel("Adding inventory"), "owned");
  await part.getByLabel("Opening quantity").fill("3");
  await part.getByLabel("Unit allocation cost").fill("30.00");
  await part.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const rows = job.locator(".usage-row");
  await expect(rows).toHaveCount(1);
  await expect(
    rows.first().getByRole("combobox", { name: "Part or supply", exact: true }),
  ).toHaveAttribute("data-value", /.+/);
  await expect(rows.first().getByLabel("Total allocation")).toHaveValue(
    "30.00",
  );

  const search = job.getByLabel("Search parts & supplies", { exact: true });
  await search.fill("searchbrand jsp");
  const result = job.locator(".usage-result");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("Job search pads");
  await expect(result).toContainText("Car part");
  await result.click();
  await expect(rows).toHaveCount(2);
  await expect(search).toHaveValue("");

  await search.fill("job search pads");
  await search.press("Enter");
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("dialog")).toHaveCount(1);

  await search.fill("no such widget");
  await expect(job.locator(".usage-result")).toHaveCount(0);
  await job
    .getByRole("button", { name: "Add “no such widget” as a new car part" })
    .click();
  await expect(
    page
      .getByRole("dialog", { name: "New record" })
      .last()
      .getByLabel("Part name", { exact: true }),
  ).toHaveValue("no such widget");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);

  await rows.nth(2).getByRole("button", { name: "Remove usage" }).click();
  // Partial use scales the allocation from the unit cost.
  await rows.nth(1).getByLabel("Amount used").fill("0.25");
  await expect(rows.nth(1).getByLabel("Total allocation")).toHaveValue("7.50");

  // Tools live in their own reusable section with no amount or cost.
  await job.getByRole("button", { name: "New tool" }).click();
  const tool = page.getByRole("dialog", { name: "New record" }).last();
  await expect(tool.getByLabel("Item type")).toHaveAttribute(
    "data-value",
    "Tool",
  );
  await tool
    .getByLabel("Item name", { exact: true })
    .fill("Job test torque wrench");
  await choose(tool.getByLabel("Adding inventory"), "owned");
  await tool.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const toolRows = job.locator(".tool-row");
  await expect(toolRows).toHaveCount(1);
  await expect(toolRows.getByLabel("Amount used")).toHaveCount(0);
  await expect(rows).toHaveCount(3);

  await job.getByRole("button", { name: "Save record" }).click();
  const detail = page.locator(".detail-scroll");
  await expect(detail).toContainText("Job search pads");
  await expect(detail).toContainText("0.25 each used");
  await expect(
    detail.locator(".detail-section").filter({ hasText: "Tools used" }),
  ).toContainText("Job test torque wrench");
  expect(errors).toEqual([]);
});
