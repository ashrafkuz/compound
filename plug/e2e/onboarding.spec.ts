import { expect, test } from "@playwright/test";
import { makeResumePdf, signIn, SYNTHETIC_RESUME, uniqueEmail } from "./helpers";

test("synthetic student finishes onboarding in under 10 minutes and sees matches", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const started = Date.now();
  await signIn(page, uniqueEmail("onboard"));
  await expect(page).toHaveURL(/\/onboarding\/1/);

  // 1. Resume
  await page.getByTestId("resume-input").setInputFiles({ name: "jordan-synthetic-resume.pdf", mimeType: "application/pdf", buffer: makeResumePdf(SYNTHETIC_RESUME) });
  await page.getByTestId("resume-upload").click();
  await expect(page.getByTestId("parsed-resume")).toBeVisible({ timeout: 90_000 });
  const name = page.getByTestId("parsed-name");
  if (!(await name.inputValue())) await name.fill("Jordan Synthetic");
  await page.getByRole("button", { name: "Looks right, continue" }).click();

  // 2. Basics
  await expect(page).toHaveURL(/\/onboarding\/2/);
  await page.getByLabel("First name").fill("Jordan");
  await page.getByLabel("Last name").fill("Synthetic");
  await page.getByLabel("Major(s)").fill("Economics");
  await page.getByTestId("basics-submit").click();

  // 3. Wants
  await expect(page).toHaveURL(/\/onboarding\/3/);
  await page.getByTestId("wants-submit").click();

  // 4. Eligibility (all optional)
  await expect(page).toHaveURL(/\/onboarding\/4/);
  await page.getByTestId("eligibility-submit").click();

  // 5. Work authorization
  await expect(page).toHaveURL(/\/onboarding\/5/);
  await page.getByLabel("US citizen").check();
  await page.locator('input[name="sponsorNow"][value="no"]').check();
  await page.locator('input[name="sponsorFuture"][value="no"]').check();
  await page.getByTestId("workauth-submit").click();

  // 6. Voice
  await expect(page).toHaveURL(/\/onboarding\/6/);
  await page.getByTestId("sample-0").fill(
    "I started tutoring because I remember how lost I felt in my first stats class. Every week I try to find the one example that makes it click. Last semester that was a pizza delivery problem, and it worked better than anything in the textbook.",
  );
  await page.getByTestId("interview-why").fill("I like figuring out why some businesses work and others don't.");
  await page.getByTestId("voice-submit").click();

  // 7. Autopilot level + consent
  await expect(page).toHaveURL(/\/onboarding\/7/);
  await page.getByTestId("autopilot-1").check();
  const consent = page.getByTestId("consent-text");
  await expect(consent).toBeVisible();
  await expect(consent).not.toBeEmpty();
  await page.getByTestId("autopilot-consent").check();
  await page.getByTestId("finish-submit").click();

  await expect(page.getByTestId("onboarding-done")).toBeVisible();
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(10 * 60_000);
  test.info().annotations.push({ type: "onboarding-ms", description: String(elapsed) });

  await page.goto("/feed");
  await expect(page.getByRole("heading", { name: "Your matches" })).toBeVisible();
  await expect(page.getByTestId("feed-card").first()).toBeVisible();
});
