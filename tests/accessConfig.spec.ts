import { test, expect, type Page } from "@playwright/test";

async function configure(page: Page, settings: unknown) {
  let requests = 0;
  await page.route("**/api/fhir/**", (route) => {
    requests++;
    return route.fulfill({
      json: { resourceType: "Bundle", type: "searchset", entry: [] },
    });
  });
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const original = await response.text();
    const body = original.replace(
      /(<script id="openhealth-auth" type="application\/json">)\{\}/,
      "$1" + JSON.stringify(settings),
    );
    expect(body).not.toEqual(original);
    await route.fulfill({ response, body });
  });
  await page.goto("/#emr");
  return () => requests;
}
test("runtime provider configuration gates the chart before any request", async ({
  page,
}) => {
  const requests = await configure(page, {
    mode: "oidc",
    clientId: "public-web",
    issuer: "https://identity.test",
  });
  await expect(page.locator(".oh-access button")).toBeEnabled();
  await expect(page.locator(".emr")).toHaveCount(0);
  expect(requests()).toBe(0);
});
test("partial configuration never falls back to cookie mode", async ({
  page,
}) => {
  const requests = await configure(page, {
    mode: "oidc",
    clientId: "public-web",
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".oh-access button")).toBeDisabled();
  expect(requests()).toBe(0);
});
test("explicit gateway mode uses the existing same-origin route", async ({
  page,
}) => {
  const requests = await configure(page, { mode: "gateway" });
  await expect(page.locator(".emr")).toBeVisible();
  await expect.poll(requests).toBe(1);
});
