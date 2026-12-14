import { expect, test } from "@playwright/test";
import { signIn, uniqueEmail } from "./helpers";

test("students can't open the admin console", async ({ page }) => {
  await signIn(page, uniqueEmail("notadmin"));
  await page.goto("/admin/switches");
  await expect(page).not.toHaveURL(/\/admin/);
});

test("admin flips a kill switch and restores it", async ({ page }) => {
  await signIn(page, "admin.synthetic@berkeley.edu");
  await page.goto("/admin/switches");
  const state = page.getByTestId("switch-state-ats-other");
  const before = (await state.textContent())?.trim();
  await page.getByTestId("switch-ats-other").click();
  await expect(state).toHaveText(before === "on" ? "KILLED" : "on");
  await page.getByTestId("switch-ats-other").click();
  await expect(state).toHaveText(before ?? "on");
});
