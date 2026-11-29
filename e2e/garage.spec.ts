import { test, expect, type Page } from "@playwright/test";
import { choose } from "./choose";
import { catalog } from "../shared/catalog.mjs";

async function login(page: Page, hash = "") {
  await page.goto("./" + hash);
  await page
    .getByLabel("Password", { exact: true })
    .fill("isolated-browser-test");
  await page.getByRole("button", { name: "Open garage" }).click();
  await expect(page.locator(".garage-app")).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(0);
}

test("expanded component directory opens the right map page and labels stay readable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, "#car");
  await expect(page.locator(".component-row")).toHaveCount(189);
  await page.getByRole("button", { name: "Next map page" }).click();
  await expect(
    page.getByRole("navigation", { name: "Component map pages" }),
  ).toContainText("Map page 2");
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(
    page.getByRole("navigation", { name: "Component map pages" }),
  ).toContainText("Map page 1");
  for (const [title, key, view] of [
    ["Front left seat", "seat-fl", "interior"],
    ["Rear bench seat cushion", "seat-rear-cushion", "interior"],
    ["Windshield", "windshield", "top"],
    ["Left outside mirror", "mirror-left", "top"],
    ["Electric engine water pump", "engine-water-pump", "engine"],
    ["Rear right wheel hub / bearing", "wheel-bearing-rr", "underbody"],
    ["Cargo floor / storage tray", "cargo-floor", "interior"],
  ]) {
    await page.getByLabel("Search components").fill(title);
    await page.getByRole("button", { name: title, exact: true }).click();
    await expect(page.getByRole("dialog", { name: title })).toContainText(
      "Factory stock (default)",
    );
    await page.keyboard.press("Escape");
    await expect(page.locator(".diagram-stage")).toHaveAttribute(
      "data-view",
      view,
    );
    await expect(page.locator(`[data-component-key="${key}"]`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await page.getByLabel("Search components").fill("Front left seat");
  await page
    .getByRole("button", { name: "Front left seat", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit details", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit record" });
  await editor
    .getByLabel("Notes", { exact: true })
    .fill("Test seat condition note");
  await editor.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close record" }).click();
  await page.reload();
  await page.getByLabel("Search components").fill("Front left seat");
  await page
    .getByRole("button", { name: "Front left seat", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Front left seat" }),
  ).toContainText("Test seat condition note");
  await page.keyboard.press("Escape");
  await page.getByLabel("Search components").fill("");
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const view of ["Top", "Interior", "Engine Bay", "Underbody"]) {
      await page.getByRole("button", { name: "Reset view" }).click();
      await page.getByRole("button", { name: view, exact: true }).click();
      while (true) {
        const boxes = await page.locator(".map-callout").evaluateAll((nodes) =>
          nodes.map((n) => {
            const r = n.getBoundingClientRect();
            return {
              x: r.x,
              y: r.y,
              right: r.right,
              bottom: r.bottom,
              title: n.textContent,
            };
          }),
        );
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i],
              b = boxes[j];
            expect(
              a.right <= b.x + 1 ||
                b.right <= a.x + 1 ||
                a.bottom <= b.y + 1 ||
                b.bottom <= a.y + 1,
              `${width}: ${a.title} overlaps ${b.title}`,
            ).toBeTruthy();
          }
        expect(
          await page
            .locator(".station-content")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBeTruthy();
        const next = page.getByRole("button", { name: "Next map page" });
        if (!(await next.count()) || (await next.isDisabled())) break;
        await next.click();
      }
    }
    await page.getByRole("button", { name: "Reset view" }).click();
    await choose(page.getByLabel("Isolate system"), "Interior");
    await page.locator(".workbench").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `test-results/expanded-interior-${width}.png`,
    });
  }
});

test("car parts and workshop inventory stay separate across forms, filters, and search", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, "#tools");
  for (const [type, name, quantity] of [
    ["Part", "Scope brake pads", "2"],
    ["Part", "Scope oil filter", "0"],
    ["Tool", "Scope socket set", "1"],
    ["Supply", "Scope shop towels", "3"],
    ["Miscellaneous", "Scope storage tote", "1"],
  ]) {
    const isPart = type === "Part";
    await choose(page.getByLabel("Go to station"), isPart ? "parts" : "tools");
    await page
      .getByRole("button", {
        name: isPart ? "Add part" : "Add item",
        exact: true,
      })
      .first()
      .click();
    const editor = page.getByRole("dialog", { name: "New record" });
    await expect(editor.getByRole("heading")).toHaveText(
      isPart ? "New car part" : "New tool or supply",
    );
    await expect(editor.getByLabel("Adding inventory")).toHaveAttribute(
      "data-value",
      "purchase",
    );
    await choose(editor.getByLabel("Adding inventory"), "owned");
    await editor
      .getByLabel(isPart ? "Part name" : "Item name", { exact: true })
      .fill(name);
    if (isPart) {
      await expect(editor.getByLabel("Item type")).toHaveCount(0);
      await editor.getByLabel("Part number").fill("PAD-123");
      await editor.getByLabel("Shelf / bin").fill("Parts shelf");
      if (quantity === "0") await choose(editor.getByLabel("For vehicle"), "");
    } else {
      await choose(editor.getByLabel("Item type"), type);
      await expect(editor.getByLabel("Vehicle", { exact: true })).toHaveCount(
        0,
      );
      await expect(editor.getByLabel("Part number")).toHaveCount(0);
      await editor.getByLabel("Model / reference").fill("WORKSHOP-123");
      await editor
        .getByLabel("Storage location")
        .fill(type === "Tool" ? "Tool chest" : "Utility cabinet");
    }
    await expect(editor.getByLabel("Category", { exact: true })).toHaveCount(0);
    await editor.getByLabel("Opening quantity").fill(quantity);
    if (name === "Scope brake pads") {
      await page.screenshot({ path: "test-results/car-part-form-desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await editor.evaluate((el) => el.scrollTo(0, 0));
      await page.screenshot({ path: "test-results/car-part-form-mobile.png" });
      expect(
        await editor.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      await page.setViewportSize({ width: 1440, height: 1050 });
    }
    await editor.getByRole("button", { name: "Save record" }).click();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.getByRole("button", { name: "Close record" }).click();
  }
  await page.reload();
  await page.getByLabel("Search Tools & Supplies").fill("Scope");
  await expect(page.locator(".table-row")).toHaveCount(3);
  await expect(
    page
      .locator(".table-row")
      .filter({ hasText: /Scope (brake pads|oil filter)/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Parts", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Supplies", exact: true }).click();
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("Scope shop towels");
  await page
    .getByRole("button", { name: "All Tools & Supplies", exact: true })
    .click();
  await choose(page.getByLabel("Filter by storage location"), "Tool chest");
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("Scope socket set");
  await choose(page.getByLabel("Filter by storage location"), "");
  await page.screenshot({
    path: "test-results/workshop-inventory-desktop.png",
  });
  await choose(page.getByLabel("Go to station"), "parts");
  await page.getByLabel("Search Car Parts").fill("Scope");
  await expect(page.locator(".table-row")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Supplies", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "In Stock", exact: true }).click();
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("Scope brake pads");
  await page.getByRole("button", { name: "Out of Stock", exact: true }).click();
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("Scope oil filter");
  await page.getByRole("button", { name: "All Parts", exact: true }).click();
  await choose(page.getByLabel("Filter by vehicle"), "sample-prius");
  await expect(page.locator(".table-row")).toHaveCount(1);
  await expect(page.locator(".table-row")).toContainText("Scope brake pads");
  await choose(page.getByLabel("Filter by vehicle"), "");
  await page.screenshot({ path: "test-results/car-parts-desktop.png" });
  for (const station of ["parts", "tools"]) {
    await choose(page.getByLabel("Go to station"), station);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `test-results/${station}-inventory-mobile.png`,
    });
    expect(
      await page
        .locator(".station-content")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
  }
  await page.setViewportSize({ width: 1440, height: 1050 });
  await choose(page.getByLabel("Go to station"), "search");
  await page.getByLabel("Search the garage").fill("Scope brake pads");
  await expect(page.locator(".search-result .tag")).toHaveText("Car Parts");
  await page.locator(".search-result").click();
  await page.getByRole("button", { name: "Edit details", exact: true }).click();
  const editPart = page.getByRole("dialog", { name: "Edit record" });
  await expect(editPart.getByLabel("Part name")).toHaveValue(
    "Scope brake pads",
  );
  await expect(editPart.getByLabel("Item type")).toHaveCount(0);
  await expect(editPart.getByLabel("For vehicle")).toHaveAttribute(
    "data-value",
    "sample-prius",
  );
  await editPart.getByLabel("Shelf / bin").fill("Brake shelf");
  await editPart.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator(".detail-drawer")).toContainText("Brake shelf");
  await page.getByRole("button", { name: "Close record" }).click();
  await page
    .getByRole("button", { name: "Back to Garage", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Car Parts", exact: true }),
  ).toContainText("2 parts recorded");
  await expect(
    page.getByRole("button", { name: "Tools & Supplies", exact: true }),
  ).toContainText("3 tools & supplies");
  await page.getByRole("button", { name: "Transactions", exact: true }).click();
  await page.getByLabel("Search Transactions").fill("Scope");
  await expect(page.locator(".table-row")).toHaveCount(0);
});

test("all stations, history, search, inventory defaults, and dialog focus", async ({
  page,
}) => {
  await login(page);
  for (const [label, hash, heading] of [
    ["My Car", "car", "My Cars"],
    ["Tools & Supplies", "tools", "Tools & Supplies"],
    ["Car Parts", "parts", "Car Parts"],
    ["Jobs", "jobs", "Jobs"],
    ["Transactions", "transactions", "Transactions"],
    ["Plans", "plans", "Plans"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp("#" + hash + "$"));
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    if (hash === "tools" || hash === "parts") {
      const addLabel = hash === "parts" ? "Add part" : "Add item";
      const allLabel =
        hash === "parts" ? "On the Shelf" : "All Tools & Supplies";
      await page
        .getByRole("button", { name: addLabel, exact: true })
        .first()
        .click();
      if (hash === "tools") {
        await expect(page.getByLabel("Item type")).toHaveAttribute(
          "data-value",
          "Tool",
        );
        await page.getByLabel("Item type").click();
        await expect(page.getByRole("option")).toHaveText([
          "Tool",
          "Supply",
          "Miscellaneous",
        ]);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await expect(page.getByLabel("Vehicle", { exact: true })).toHaveCount(
          0,
        );
      } else {
        await expect(page.getByLabel("Item type")).toHaveCount(0);
        await expect(page.getByLabel("For vehicle")).toHaveAttribute(
          "data-value",
          "sample-prius",
        );
        await expect(page.getByLabel("Part number")).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: addLabel, exact: true }).first(),
      ).toBeFocused();
      await page.getByRole("button", { name: allLabel, exact: true }).click();
      await expect(
        page.getByRole("button", { name: allLabel, exact: true }),
      ).toHaveClass("active");
    }
    await page
      .getByRole("button", { name: "Back to Garage", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toBeFocused();
  }
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Jobs", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Welcome to the garage." }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Jobs", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to Garage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Search the garage", exact: true })
    .click();
  const search = page.getByLabel("Search the garage");
  await search.pressSequentially("gasoline");
  await expect(search).toBeFocused();
  await expect(page.locator(".search-result")).toHaveCount(1);
  await page.locator(".search-result").click();
  await expect(
    page.getByRole("dialog", { name: "Gasoline engine" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit details", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await expect(page.getByLabel("Part setup")).toHaveAttribute(
    "data-value",
    "Factory stock (default)",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Edit details", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".search-result")).toBeFocused();
  await expect(search).toHaveValue("gasoline");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
  await page
    .getByRole("button", { name: "Back to Garage", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Search the garage", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Settings and backups" }).click();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest('[aria-modal="true"]'),
    ),
  ).toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Settings and backups" }),
  ).toBeFocused();
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await page.getByRole("button", { name: "Toggle fullscreen" }).click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(true);
    await page.getByRole("button", { name: "Toggle fullscreen" }).click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(false);
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
});

test("responsive artwork, hotspot alignment, and readable station layouts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [900, 600],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    if (
      await page
        .getByRole("button", { name: "Back to Garage", exact: true })
        .count()
    )
      await page
        .getByRole("button", { name: "Back to Garage", exact: true })
        .click();
    const room = await page
      .getByRole("main", { name: "Interactive garage" })
      .boundingBox();
    expect(room?.y).toBe(0);
    expect(room?.height).toBe(height);
    await expect(page.locator(".parked-car img")).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".parked-car img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    const boxes = await page
      .locator(
        ".station-hotspot:not(.hotspot-car), .garage-car-station, .garage-console, .garage-welcome, .garage-caption > span",
      )
      .evaluateAll((nodes) =>
        nodes.map((n) => {
          const r = n.getBoundingClientRect();
          return {
            name: n.className || n.textContent,
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
          };
        }),
      );
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w).toBeLessThanOrEqual(width);
      if (width >= 900) expect(a.y + a.h).toBeLessThanOrEqual(height);
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        expect(
          a.x + a.w <= b.x ||
            b.x + b.w <= a.x ||
            a.y + a.h <= b.y ||
            b.y + b.h <= a.y,
          `${width}px: ${a.name} overlaps ${b.name}`,
        ).toBeTruthy();
      }
    }
    await page.screenshot({ path: "test-results/garage-" + width + ".png" });
    await page.getByRole("button", { name: "My Car", exact: true }).click();
    await page.screenshot({
      path: "test-results/car-overview-" + width + ".png",
    });
    await page.getByRole("button", { name: "Underbody", exact: true }).click();
    await page.locator(".workbench").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "test-results/car-" + width + ".png" });
    await page
      .getByRole("button", {
        name: "Select Front right brake rotor",
        exact: true,
      })
      .click();
    await expect(page.locator(".component-preview h3")).toHaveText(
      "Front right brake rotor",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    expect(
      await page
        .locator(".station-content")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
  }
  expect(errors).toEqual([]);
});

test("image failures and reduced motion preserve records and navigation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/*.webp", (route) => route.abort());
  await login(page);
  await expect(page.getByText("Generic vehicle illustration")).toBeVisible();
  await page.getByRole("button", { name: "My Car", exact: true }).click();
  expect(
    await page
      .locator(".station-workspace")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.getByLabel("Search components").fill("battery");
  await expect(page.locator(".component-row")).toHaveCount(3);
  await page
    .getByRole("button", { name: "12 V auxiliary battery", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "12 V auxiliary battery" }),
  ).toBeVisible();
  const scrollBeforeClose = await page
    .locator(".station-content")
    .evaluate((el) => el.scrollTop);
  await page.keyboard.press("Escape");
  expect(
    await page.locator(".station-content").evaluate((el) => el.scrollTop),
  ).toBe(scrollBeforeClose);
  await expect(page.getByLabel("Search components")).toHaveValue("battery");
  await page
    .getByRole("button", { name: "Back to Garage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Tools & Supplies", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Tools & Supplies", exact: true }),
  ).toBeVisible();
});

test("empty garage and generic vehicle switching clear stale component selections", async ({
  page,
}) => {
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    for (const key of Object.keys(data)) data[key] = [];
    await route.fulfill({ response, json: data });
  });
  await login(page, "#car");
  await expect(
    page.getByRole("heading", { name: "Your garage starts here" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add vehicle", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/state");
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const car = {
      ...data.vehicles[0],
      id: "generic-test",
      title: "Generic test vehicle",
      make: "Generic",
      model: "Touring",
      year: 2020,
    };
    data.vehicles.push(car);
    data.components.push(
      ...data.components
        .filter(
          (c: any) =>
            catalog.some(
              (entry) => entry.key === c.key && !("priusOnly" in entry),
            ) && ["Body", "Brakes", "Wheels", "Suspension"].includes(c.system),
        )
        .map((c: any) => ({ ...c, id: "generic-" + c.id, vehicleId: car.id })),
    );
    await route.fulfill({ response, json: data });
  });
  await page.reload();
  await choose(page.getByLabel("Isolate system"), "Engine");
  await page.getByRole("button", { name: "Engine Bay", exact: true }).click();
  await page
    .getByRole("button", { name: "Select Gasoline engine", exact: true })
    .click();
  await choose(
    page.getByLabel("Select vehicle", { exact: true }),
    "generic-test",
  );
  await expect(page.locator(".component-preview h3")).toHaveText(
    "Every part has a story.",
  );
  await expect(page.locator(".component-row")).toHaveCount(23);
  await expect(
    page.getByText("GENERIC COMPONENT MAP", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Engine Bay", exact: true }).click();
  await expect(page.locator(".map-empty")).toBeVisible();
  await choose(page.getByLabel("Select vehicle", { exact: true }), {
    label: "2013 Toyota Prius",
  });
  await expect(page.locator(".component-row")).toHaveCount(catalog.length);
  await expect(
    page.getByRole("button", { name: "Top", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Side", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select Front left door", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Right side", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select Front left door", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Select Front right door", exact: true })
    .click();
  await expect(page.locator(".component-preview h3")).toHaveText(
    "Front right door",
  );
  await page
    .getByRole("button", { name: "Back to Garage", exact: true })
    .click();
  await choose(page.getByLabel("Select garage vehicle"), "generic-test");
  await expect(page.locator(".hotspot-car")).toContainText(
    "Generic test vehicle",
  );
  await page.getByRole("button", { name: "My Car", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Generic test vehicle", exact: true }),
  ).toBeVisible();
});
