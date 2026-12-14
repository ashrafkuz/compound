import { expect, test } from "@playwright/test";
import { lastLink, requestLink, uniqueEmail } from "./helpers";

test("non-.edu email is rejected and no link is created", async ({ page }) => {
  const email = `e2e.${Date.now()}@gmail.com`;
  await requestLink(page, email);
  await expect(page.locator("#signup-error")).toContainText("school email");
  const res = await page.request.get(`/api/dev/last-link?email=${encodeURIComponent(email)}`);
  expect(res.status()).toBe(404);
});

test("a .edu outside the allowlist is rejected", async ({ page }) => {
  await requestLink(page, `e2e.${Date.now()}@stanford.edu`);
  await expect(page.locator("#signup-error")).toBeVisible();
});

test("new users must confirm they are 18 or older", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("School email").fill(uniqueEmail());
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.locator("#signup-error")).toContainText("18");
});

test("signup via magic link lands in onboarding, and the link works once", async ({ page, browser }) => {
  const email = uniqueEmail("signup");
  await requestLink(page, email);
  await expect(page.getByText("Check your email.")).toBeVisible();
  const link = new URL(await lastLink(page.request, email));
  await page.goto(`${link.pathname}${link.search}`);
  await expect(page).toHaveURL(/\/onboarding\/1/);
  await expect(page.getByRole("heading", { name: "Start with your resume" })).toBeVisible();

  // Same link again, in a fresh browser: single use.
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto(`${link.pathname}${link.search}`);
  await expect(p2).toHaveURL(/\/login\?error=/);
  await other.close();
});

test("app pages require a session", async ({ page }) => {
  await page.goto("/queue");
  await expect(page).toHaveURL(/\/login/);
});
