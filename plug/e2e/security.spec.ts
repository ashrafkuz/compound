import { expect, test } from "@playwright/test";
import { signIn, uniqueEmail } from "./helpers";

test("another student's screenshot URL is a 404", async ({ page, request }) => {
  // Synthetic seeded student owns the application; the dev route is local-only.
  const res = await request.post(`/api/dev/demo-application?email=${encodeURIComponent("maya.testwell@berkeley.edu")}`);
  expect(res.ok()).toBeTruthy();
  const { screenshotUrl } = (await res.json()) as { screenshotUrl: string };
  expect(screenshotUrl).toMatch(/^\/api\/screenshots\//);

  // Signed out: not found.
  expect((await request.get(screenshotUrl)).status()).toBe(404);

  // Signed in as someone else: still not found.
  await signIn(page, uniqueEmail("snoop"));
  const asOther = await page.request.get(screenshotUrl);
  expect(asOther.status()).toBe(404);
});

test("the owner can open their own screenshot", async ({ page, request }) => {
  const email = "maya.testwell@berkeley.edu";
  const res = await request.post(`/api/dev/demo-application?email=${encodeURIComponent(email)}`);
  const { screenshotUrl } = (await res.json()) as { screenshotUrl: string };
  await signIn(page, email);
  const own = await page.request.get(screenshotUrl);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toContain("image/png");
});
