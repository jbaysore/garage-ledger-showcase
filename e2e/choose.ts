import { expect, type Locator } from "@playwright/test";

// Picks an option in the app's styled dropdown, by value or visible label,
// the way selectOption does for a native <select>.
export async function choose(
  dropdown: Locator,
  option: string | { label: string },
) {
  await dropdown.click();
  const menu = dropdown.page().getByRole("listbox");
  const match =
    typeof option === "string"
      ? menu
          .locator(`[role=option][data-value="${option}"]`)
          .or(menu.getByRole("option", { name: option, exact: true }))
      : menu.getByRole("option", { name: option.label, exact: true });
  await match.first().click();
  await expect(menu).toHaveCount(0);
}
