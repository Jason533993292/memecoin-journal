import { test, expect } from "@playwright/test";

test("password recovery checks the email, handles expired links and completes a reset", async ({ page }) => {
  const email = "reset@example.com";
  const actions: string[] = [];
  // Exercise the real Firebase client without sending mail or touching a live account.
  await page.route("https://identitytoolkit.googleapis.com/**", async route => {
    const method = new URL(route.request().url()).pathname.split(":").at(-1);
    const input = route.request().postDataJSON();
    if (method === "sendOobCode" && input.requestType === "PASSWORD_RESET" && input.email === email) {
      actions.push("request");
      return route.fulfill({ json: { email } });
    }
    if (method === "resetPassword" && input.oobCode === "example-valid") {
      actions.push(input.newPassword ? "change" : "verify");
      return route.fulfill({ json: { email, requestType: "PASSWORD_RESET" } });
    }
    return route.fulfill({ status: 400, json: { error: { message: "EXPIRED_OOB_CODE" } } });
  });
  await page.goto("/");
  await page.locator('[data-access-choice-hydrated="true"]').waitFor();
  await page.locator('[data-access-choice-hydrated=true]').getByRole("button", { name: "Sign in", exact: true }).click();
  const forgot = page.getByRole("button", { name: "Forgot password?" });
  await forgot.click();
  await expect(page.getByText(/Enter your email address first/)).toBeVisible();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await forgot.click();
  await expect(page.getByText(/Password reset email sent/)).toBeVisible();
  await page.goto("/auth/action?mode=resetPassword&oobCode=example-expired");
  await expect(page.getByText(/invalid or has expired/)).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  await page.goto("/auth/action?mode=resetPassword&oobCode=example-valid");
  const password = page.getByLabel("New password", { exact: true });
  await password.fill("short");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText(/Use at least 8 characters/)).toBeVisible();
  await password.fill("example-only-123");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  expect(actions).toEqual(["request", "verify", "change"]);
  await page.getByRole("link", { name: "Return to sign in" }).click();
  await expect(page.locator('[data-access-choice-hydrated=true]').getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});
