import { test, expect } from "@playwright/test";
import { choose } from "./choose";
import sharp from "sharp";
import { catalog } from "../shared/catalog.mjs";
test("garage workbench and purchase → replacement → history → repeat workflow", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome to the garage." }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/garage-desktop.png" });
  await page.getByRole("button", { name: "My Car", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "My Cars", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "2013 Toyota Prius", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".stat").first()).toContainText("Not recorded");
  const reachable = new Set<string>();
  for (const view of ["Top", "Side", "Interior", "Engine Bay", "Underbody"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    while (true) {
      for (const key of await page
        .locator("[data-component-key]")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getAttribute("data-component-key")!),
        ))
        reachable.add(key);
      const next = page.getByRole("button", { name: "Next map page" });
      if (!(await next.count()) || (await next.isDisabled())) break;
      await next.click();
    }
  }
  expect([...reachable].sort()).toEqual(catalog.map((c) => c.key).sort());
  await choose(page.getByLabel("Isolate system"), "Engine");
  await page.getByRole("button", { name: "Engine Bay", exact: true }).click();
  const engine = page.getByRole("button", {
    name: "Select Gasoline engine",
    exact: true,
  });
  await engine.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".component-preview h3")).toHaveText(
    "Gasoline engine",
  );
  await expect(engine).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".component-preview")).toContainText(
    "Factory stock (default)",
  );
  await expect(page.locator(".component-preview")).toContainText(
    "Toyota OEM (default)",
  );
  await page.getByRole("button", { name: "Component record" }).click();
  await expect(
    page.getByRole("dialog", { name: "Gasoline engine" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(
    "Factory stock (default)",
  );
  await expect(page.getByRole("dialog")).toContainText("Toyota OEM (default)");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Component record" }),
  ).toBeFocused();
  await page.screenshot({ path: "test-results/garage-engine-map.png" });
  await choose(page.getByLabel("Isolate system"), "Brakes");
  await expect(page.locator(".component-row")).toHaveCount(23);
  await page
    .getByRole("button", { name: "Front left brake rotor", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Front left brake rotor" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("dialog")
      .getByText("History is unknown until you record it."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close record" }).click();
  await expect(page.locator(".diagram-stage")).toHaveAttribute(
    "data-view",
    "underbody",
  );
  await choose(page.getByLabel("Isolate system"), "All systems");
  await choose(page.getByLabel("Go to station"), "parts");

  await page
    .getByRole("button", { name: "Add part", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New record" });
  await editor
    .getByLabel("Part name", { exact: true })
    .fill("Browser test rotor");
  await editor.getByLabel("Manufacturer / brand").fill("Fixture brand");
  await editor.getByLabel("Part number").fill("TEST-ROTOR");
  await expect(editor.getByLabel("Adding inventory")).toHaveAttribute(
    "data-value",
    "purchase",
  );
  await editor.getByLabel("Quantity purchased").fill("2");
  await editor.getByLabel("Total paid").fill("80.50");
  await editor.getByLabel("Vendor", { exact: true }).fill("Fixture vendor");
  await editor
    .getByRole("button", { name: "Add part & record purchase" })
    .click();
  await expect(page.locator(".quantity-display")).toContainText("2");
  await expect(page.locator(".detail-drawer")).toContainText("$40.25");
  await expect(
    page.locator(".related-link").filter({ hasText: "transactions" }).first(),
  ).toContainText("Browser test rotor");
  await page.getByRole("button", { name: "Close record" }).click();
  await choose(page.getByLabel("Go to station"), "transactions");
  await expect(
    page.locator(".table-row").filter({ hasText: "Browser test rotor" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".table-row").filter({ hasText: "Browser test rotor" }),
  ).toContainText("Fixture vendor");
  await expect(
    page.locator(".stat").filter({ hasText: /^EXPENSES/ }),
  ).toContainText("$80.50");
  await choose(page.getByLabel("Go to station"), "jobs");
  await page.getByRole("button", { name: "New job" }).first().click();
  editor = page.getByRole("dialog", { name: "New record" });
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Browser test rotor replacement");
  // The after-the-work boxes stay hidden while a job is only planned.
  await expect(editor.getByLabel("Lessons for next time")).toHaveCount(0);
  await expect(editor.getByLabel("Notes & findings")).toHaveCount(0);
  await choose(editor.getByLabel("Status"), "In Progress");
  await editor
    .getByLabel("Notes & findings")
    .fill("Inner pads were worn more than the outer pads.");
  await editor
    .getByLabel("Lessons for next time")
    .fill("Document orientation before removing the part.");
  await editor.getByRole("button", { name: "Add step" }).click();
  await editor
    .getByRole("textbox", { name: "Step 1", exact: true })
    .fill("Record the original setup");
  await editor.getByText("More details", { exact: true }).click();
  await editor.getByLabel("Reference links").fill("https://example.org/test");
  for (const location of [
    "Front left brake rotor",
    "Front right brake rotor",
  ]) {
    await editor
      .getByRole("button", { name: "Add part or supply", exact: true })
      .click();
    const usage = editor.locator(".usage-row").last();
    await choose(
      usage.getByRole("combobox", { name: "Part or supply", exact: true }),
      { label: "Browser test rotor · 2 each" },
    );
    await choose(
      usage.getByRole("combobox", { name: "Install at", exact: true }),
      { label: location },
    );
  }
  await editor.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator(".detail-drawer")).toContainText(
    "Inner pads were worn more than the outer pads.",
  );
  const png = await sharp({
    create: { width: 80, height: 60, channels: 3, background: "#4288aa" },
  })
    .png()
    .toBuffer();
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".photo-grid img")).toHaveCount(1);
  await page.getByRole("button", { name: "Complete job", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Complete job", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Complete job", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Complete job", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Complete job" })
    .getByLabel("Completion mileage")
    .fill("100000");
  await page
    .getByRole("dialog", { name: "Complete job" })
    .getByRole("button", { name: "Complete job", exact: true })
    .click();
  await expect(page.locator(".detail-meta")).toContainText("Completed");
  await page.reload();
  await choose(page.getByLabel("Go to station"), "car");
  await expect(
    page.getByRole("heading", { name: "My Cars", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search components").fill("front left brake rotor");
  await page.getByRole("button", { name: "Front left brake rotor" }).click();
  await expect(page.locator(".detail-drawer")).toContainText("TEST-ROTOR");
  await expect(
    page.locator(".detail-drawer").getByText("Replacement", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".detail-drawer")).toContainText(
    "Previous: Factory stock (default)",
  );
  await expect(page.locator(".detail-drawer")).toContainText(
    "Browser test rotor replacement",
  );
  await page.getByRole("button", { name: "Close record" }).click();
  // Both rotors were used up by the completed job, so the part leaves the
  // shelf and shows as installed.
  await choose(page.getByLabel("Go to station"), "parts");
  const rotorRow = page
    .locator(".table-row")
    .filter({ hasText: "Browser test rotor" });
  await expect(rotorRow).toHaveCount(0);
  await page.getByRole("button", { name: "Installed", exact: true }).click();
  await expect(rotorRow).toHaveCount(1);
  await expect(rotorRow).toContainText("Installed");
  await rotorRow.click();
  await expect(page.locator(".install-tip")).toContainText(
    "installed at Front",
  );
  await expect(page.locator(".install-tip")).toContainText(
    "Browser test rotor replacement",
  );
  await page.getByRole("button", { name: "Close record" }).click();
  await choose(page.getByLabel("Go to station"), "jobs");
  await page
    .getByRole("button", { name: /Browser test rotor replacement/ })
    .first()
    .click();
  await expect(page.locator(".detail-scroll")).toContainText(
    "Document orientation",
  );
  await expect(page.locator(".photo-grid img")).toHaveCount(1);
  await page.getByRole("button", { name: "Repeat job" }).click();
  await expect(page.locator(".detail-meta")).toContainText("Planned");
  await expect(page.locator(".detail-scroll")).toContainText(
    "No parts or supplies assigned",
  );
  await expect(page.locator(".detail-step input")).not.toBeChecked();
  await expect(page.locator(".photo-grid img")).toHaveCount(0);
  await page.getByRole("button", { name: "Close record" }).click();
  await choose(page.getByLabel("Go to station"), "transactions");
  await expect(
    page.locator(".stat").filter({ hasText: /^EXPENSES/ }),
  ).toContainText("$80.50");
  await choose(page.getByLabel("Go to station"), "plans");
  await expect(page.getByText("Your plans start here")).toBeVisible();
  // Plan categories suggest future-car and idea groupings as you type.
  await page.getByRole("button", { name: "New plan" }).first().click();
  editor = page.getByRole("dialog", { name: "New record" });
  await editor.getByLabel("Category").fill("save");
  await page
    .getByRole("option", { name: "Big repairs to save for", exact: true })
    .click();
  await expect(editor.getByLabel("Category")).toHaveValue(
    "Big repairs to save for",
  );
  await editor.getByRole("button", { name: "Close editor" }).click();
  await choose(page.getByLabel("Go to station"), "car");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({
    path: "test-results/garage-laptop.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  expect(errors).toEqual([]);
});

test("inventory purchase retries, existing stock, and edits keep expenses accurate", async ({
  page,
}) => {
  await page.goto("./#tools");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await page
    .getByRole("button", { name: "Add item", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New record" });
  await expect(editor.getByLabel("Adding inventory")).toHaveAttribute(
    "data-value",
    "purchase",
  );
  await editor
    .getByLabel("Item name", { exact: true })
    .fill("Retry-safe inventory purchase");
  await editor.getByLabel("Quantity purchased").fill("3");
  await editor.getByLabel("Purchase date").fill("2026-10-07");
  await editor.getByLabel("Total paid").fill("10.001");
  await editor
    .getByRole("button", { name: "Add item & record purchase" })
    .click();
  await expect(editor.getByRole("alert")).toContainText(
    "at most two decimal places",
  );
  await editor.getByLabel("Total paid").fill("10.01");
  await editor.getByLabel("Vendor", { exact: true }).fill("Retry vendor");
  await editor.getByLabel("Item name", { exact: true }).focus();
  await editor.evaluate((el) => el.scrollTo(0, 0));
  await page.screenshot({
    path: "test-results/inventory-purchase-desktop.png",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await editor.evaluate((el) => el.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/inventory-purchase-mobile.png" });
  expect(
    await editor.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  let dropped = false;
  await page.route("**/api/records/inventory", async (route) => {
    if (!dropped) {
      dropped = true;
      await route.fetch(); // The server commits, but the browser never receives the response.
      await route.abort("failed");
    } else await route.continue();
  });
  await editor
    .getByRole("button", { name: "Add item & record purchase" })
    .click();
  await expect(editor.getByRole("alert")).toContainText("Failed to fetch");
  await editor
    .getByRole("button", { name: "Add item & record purchase" })
    .click();
  await expect(page.locator(".quantity-display")).toContainText("3");
  await expect(page.locator(".detail-drawer")).toContainText("$3.34");
  await page.unroute("**/api/records/inventory");
  await page.getByRole("button", { name: "Edit details", exact: true }).click();
  editor = page.getByRole("dialog", { name: "Edit record" });
  await expect(editor.getByLabel("Adding inventory")).toHaveCount(0);
  await editor.getByLabel("Storage location").fill("Test shelf");
  await editor.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close record" }).click();
  await page
    .getByRole("button", { name: "Add item", exact: true })
    .first()
    .click();
  editor = page.getByRole("dialog", { name: "New record" });
  await choose(editor.getByLabel("Adding inventory"), "owned");
  await expect(editor.getByLabel("Total paid")).toHaveCount(0);
  await expect(editor.getByLabel("Purchase date")).toHaveValue("");
  await editor
    .getByLabel("Item name", { exact: true })
    .fill("Already owned browser tool");
  await editor.getByLabel("Opening quantity").fill("4");
  await editor.getByLabel("Unit allocation cost").fill("20.00");
  await editor.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator(".quantity-display")).toContainText("4");
  await expect(
    page.locator(".related-link").filter({ hasText: "transactions" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Close record" }).click();
  await choose(page.getByLabel("Go to station"), "transactions");
  await page
    .getByLabel("Search Transactions")
    .fill("Retry-safe inventory purchase");
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("$10.01");
  await expect(
    page.locator(".stat").filter({ hasText: /^EXPENSES/ }),
  ).toContainText("$10.01");
  await page
    .getByLabel("Search Transactions")
    .fill("Already owned browser tool");
  await expect(page.locator(".table-row")).toHaveCount(0);
});

test("saved inventory becomes a prefilled expense without adding its stock twice", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./#tools");
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await page
    .getByRole("button", { name: "Add item", exact: true })
    .first()
    .click();
  const editor = page.getByRole("dialog", { name: "New record" });
  await choose(editor.getByLabel("Adding inventory"), "owned");
  await choose(editor.getByLabel("Item type"), "Supply");
  await editor
    .getByLabel("Item name", { exact: true })
    .fill("Existing purchase browser supplies");
  await editor.getByLabel("Opening quantity").fill("4");
  await editor.getByLabel("Unit allocation cost").fill("7.25");
  await editor.getByLabel("Purchase date").fill("2026-09-15");
  await editor
    .getByLabel("Vendor", { exact: true })
    .fill("Stored purchase vendor");
  await editor
    .getByLabel("Notes", { exact: true })
    .fill("Keep the stored item notes");
  await editor.getByRole("button", { name: "Save record" }).click();
  // Stock has since been used; the original purchase was still for four units.
  await page.getByRole("button", { name: "Adjust stock", exact: true }).click();
  const adjustment = page.getByRole("dialog", { name: "Adjust stock" });
  await adjustment.getByLabel("Quantity change").fill("-3");
  await adjustment.getByLabel("Reason").fill("Already used supplies");
  await adjustment
    .getByRole("button", { name: "Adjust stock", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Record purchase", exact: true })
    .click();
  let purchase = page.getByRole("dialog", {
    name: "Record inventory purchase",
  });
  await expect(purchase.getByLabel("Description", { exact: true })).toHaveValue(
    "Existing purchase browser supplies",
  );
  await expect(purchase.getByLabel("Quantity purchased")).toHaveValue("4");
  await expect(purchase.getByLabel("Total paid")).toHaveValue("29.00");
  await expect(purchase.getByLabel("Purchase date")).toHaveValue("2026-09-15");
  await expect(purchase.getByLabel("Vendor", { exact: true })).toHaveValue(
    "Stored purchase vendor",
  );
  await expect(
    purchase.getByRole("textbox", { name: "Notes", exact: true }),
  ).toHaveValue("Keep the stored item notes");
  await expect(
    purchase.getByLabel("Add this quantity to stock"),
  ).not.toBeChecked();
  await purchase.getByLabel("Quantity purchased").fill("2");
  await expect(purchase.getByLabel("Total paid")).toHaveValue("14.50");
  await purchase.getByLabel("Quantity purchased").fill("4");
  await purchase.getByLabel("Total paid").fill("31.17");
  await page.screenshot({ path: "test-results/existing-purchase-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/existing-purchase-mobile.png" });
  expect(
    await purchase.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await purchase.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Record purchase", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".quantity-display")).toContainText("1");
  await page
    .getByRole("button", { name: "Record purchase", exact: true })
    .click();
  purchase = page.getByRole("dialog", { name: "Record inventory purchase" });
  await purchase.getByLabel("Total paid").fill("31.17");
  let dropped = false;
  await page.route("**/api/records/transactions", async (route) => {
    if (!dropped) {
      dropped = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await purchase
    .getByRole("button", { name: "Record transaction", exact: true })
    .click();
  await expect(purchase.getByRole("alert")).toContainText("Failed to fetch");
  await purchase
    .getByRole("button", { name: "Record transaction", exact: true })
    .click();
  await page.unroute("**/api/records/transactions");
  await expect(page.locator(".detail-drawer")).toContainText("$31.17");
  await expect(page.locator(".detail-drawer")).toContainText(
    "Purchased quantity",
  );
  await expect(page.locator(".detail-drawer")).toContainText(
    "without changing quantity",
  );
  await page
    .locator(".related-link")
    .filter({ hasText: "Existing purchase browser supplies" })
    .first()
    .click();
  await expect(page.locator(".quantity-display")).toContainText("1");
  await page
    .getByRole("button", { name: "Record another purchase", exact: true })
    .click();
  purchase = page.getByRole("dialog", { name: "Record inventory purchase" });
  await expect(purchase).toContainText("already has a recorded purchase");
  await expect(purchase.locator(".purchase-existing")).toContainText(
    "2026-09-15 · $31.17 · Stored purchase vendor",
  );
  await purchase.getByLabel("Quantity purchased").fill("2");
  await expect(purchase.getByLabel("Total paid")).toHaveValue("14.50");
  await purchase.getByLabel("Add this quantity to stock").check();
  await purchase
    .getByRole("button", { name: "Record transaction", exact: true })
    .click();
  await page
    .locator(".related-link")
    .filter({ hasText: "Existing purchase browser supplies" })
    .first()
    .click();
  await expect(page.locator(".quantity-display")).toContainText("3");
  await page.getByRole("button", { name: "Close record" }).click();
  await choose(page.getByLabel("Go to station"), "transactions");
  await page
    .getByLabel("Search Transactions")
    .fill("Existing purchase browser supplies");
  await expect(page.locator(".table-row")).toHaveCount(2);
  await expect(
    page.locator(".stat").filter({ hasText: /^EXPENSES/ }),
  ).toContainText("$45.67");
  // The same action works for parts, and no saved price leaves the total empty.
  await choose(page.getByLabel("Go to station"), "parts");
  await page
    .getByRole("button", { name: "Add part", exact: true })
    .first()
    .click();
  const partEditor = page.getByRole("dialog", { name: "New record" });
  await choose(partEditor.getByLabel("Adding inventory"), "owned");
  await partEditor
    .getByLabel("Part name")
    .fill("Existing purchase browser part");
  await partEditor.getByLabel("Opening quantity").fill("2");
  await partEditor.getByRole("button", { name: "Save record" }).click();
  await page
    .getByRole("button", { name: "Record purchase", exact: true })
    .click();
  purchase = page.getByRole("dialog", { name: "Record inventory purchase" });
  await expect(purchase.getByLabel("Total paid")).toHaveValue("");
  await expect(purchase).toContainText("CAR PARTS");
  await purchase.getByLabel("Total paid").fill("12.00");
  await purchase
    .getByRole("button", { name: "Record transaction", exact: true })
    .click();
  await expect(page.locator(".detail-drawer")).toContainText(
    "2013 Toyota Prius",
  );
  await page
    .locator(".related-link")
    .filter({ hasText: "Existing purchase browser part" })
    .first()
    .click();
  await expect(page.locator(".quantity-display")).toContainText("2");
  expect(errors).toEqual([]);
});
