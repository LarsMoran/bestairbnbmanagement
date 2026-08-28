import { expect, test } from "@playwright/test";
import { getEnv } from "../src/lib/env";

const env = getEnv();

async function login(page: import("@playwright/test").Page, role: "ops" | "monitor") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(role === "ops" ? env.AUTH_OPS_EMAIL : env.AUTH_MONITOR_EMAIL);
  await page.getByLabel("Password").fill(role === "ops" ? env.AUTH_OPS_PASSWORD : env.AUTH_MONITOR_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("unauthenticated users are redirected and operators can access both views", async ({ page }) => {
  await page.goto("/ops");
  await expect(page).toHaveURL(/\/login\?next=%2Fops$/);

  await login(page, "ops");
  await expect(page.getByRole("heading", { name: "Lead pipeline" })).toBeVisible();

  await page.getByRole("link", { name: "Monitoring" }).click();
  await expect(page.getByRole("heading", { name: "System oversight" })).toBeVisible();
});

test("monitoring users cannot access operations", async ({ page }) => {
  await login(page, "monitor");
  await expect(page).toHaveURL(/\/monitor$/);
  await expect(page.getByRole("heading", { name: "System oversight" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Operations" })).toHaveCount(0);

  await page.goto("/ops");
  await expect(page).toHaveURL(/\/monitor$/);
});

test("operator can run and replay a demo fixture", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/demo/inject", async (route) => {
    calls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: calls === 1 ? "injected" : "duplicate",
        lead: { status: "incoming", processingStatus: "drafted", proposalStatus: "generated" },
        proposal: calls === 1 ? { status: "generated" } : null,
      }),
    });
  });

  await login(page, "ops");
  await page.getByRole("button", { name: "Inject lead" }).click();
  await expect(page.getByRole("status")).toContainText("Lead injected: incoming; proposal generated.");

  await page.getByRole("button", { name: "Replay last" }).click();
  await expect(page.getByRole("status")).toContainText("Duplicate ignored");
  expect(calls).toBe(2);
});
