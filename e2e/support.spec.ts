import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const donationAddress = "C1WWM8yvppK1Uxeqc5ybo6VPUeKiBLxHwtUgxgeVajFP";

test("support page shows the donation address and wallet actions without a QR code", async ({ page }) => {
  await page.goto("/support", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("heading", { name: "Help keep the journal running" })).toBeVisible();
  await expect(page.getByText(donationAddress, { exact: true })).toBeVisible();

  await expect(page.locator(".support-card img, .support-card canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy address" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in wallet" })).toHaveAttribute(
    "href", `solana:${donationAddress}?label=Memecoin%20Journal`
  );
});

test("support page has no serious accessibility violations", async ({ page }) => {
  await page.goto("/support", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(donationAddress, { exact: true })).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter((violation) =>
    violation.impact === "critical" || violation.impact === "serious"
  );
  expect(blocking, blocking.map((violation) => `${violation.id}: ${violation.help}`).join("\n")).toEqual([]);
});
