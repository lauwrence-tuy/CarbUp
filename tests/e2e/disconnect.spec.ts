import { expect, test } from "@playwright/test";
import { prisma, signInFreshUser } from "./session";

test.beforeEach(async ({ context }) => {
  await signInFreshUser(context);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

test("disconnecting Strava explains what is deleted before doing it", async ({ page }) => {
  // Answered here, not by the server: the real route calls Strava.
  let requests = 0;
  await page.route("**/api/strava/disconnect", (route) => {
    requests += 1;
    return route.fulfill({ contentType: "text/html", body: "<p>Disconnected</p>" });
  });

  await page.goto("/settings");
  await page.getByRole("button", { name: "Disconnect Strava" }).click();
  await expect(page.getByText("permanently deletes your food diary")).toBeVisible();

  await page.getByRole("button", { name: "Keep my account" }).click();
  await expect(page.getByText("permanently deletes your food diary")).toBeHidden();
  expect(requests).toBe(0);

  await page.getByRole("button", { name: "Disconnect Strava" }).click();
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Disconnect and delete" }).click();
  await expect(page.getByText("Disconnected", { exact: true })).toBeVisible();
  expect(requests).toBe(1);
});
