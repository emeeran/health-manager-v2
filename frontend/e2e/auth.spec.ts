import { expect, test } from "@playwright/test";
import {
  applySession,
  createSession,
  loginViaUi,
  newApiContext,
  registerViaApi,
  registerViaUi,
} from "./helpers";

test.describe("Authentication", () => {
  test("register signs the new account in and lands on home", async ({
    page,
  }) => {
    await registerViaUi(page, `e2e-auth-reg-${Date.now()}`);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  });

  test("wrong password is rejected with an inline error", async ({ page }) => {
    const username = `e2e-auth-bad-${Date.now()}`;
    const ctx = await newApiContext();
    await registerViaApi(ctx, username);

    await page.goto("/login");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password").fill("definitely-wrong-pass");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByRole("alert")).toContainText(/invalid/i);
    await expect(page).toHaveURL(/\/login/);
  });

  test("logout clears the session and protected pages bounce to login", async ({
    page,
  }) => {
    const session = await createSession(`e2e-auth-out-${Date.now()}`);
    await applySession(page, session);
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: session.username }),
    ).toBeVisible();

    // Account menu → Logout.
    await page.getByRole("button", { name: session.username }).click();
    await page.getByRole("menuitem", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login/);

    // The access cookie is gone; the auth guard sends us back to login.
    await page.goto("/members");
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
  });

  test("login works after signing out", async ({ page }) => {
    const session = await createSession(`e2e-auth-relog-${Date.now()}`);
    await applySession(page, session);
    await page.goto("/");
    await page.getByRole("button", { name: session.username }).click();
    await page.getByRole("menuitem", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login/);

    await loginViaUi(page, session.username);
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  });
});
