import { test, expect } from "@playwright/test";
test("changes language without clearing patient data, repeating a request or translating names", async ({
  page,
}) => {
  let requests = 0;
  await page.setViewportSize({ width: 390, height: 830 });
  await page.route("**/api/fhir/Patient**", (route) => {
    requests++;
    return route.fulfill({
      json: {
        resourceType: "Bundle",
        type: "searchset",
        total: 1,
        entry: [
          {
            resource: {
              resourceType: "Patient",
              id: "p-1",
              name: [{ text: "근육" }],
            },
          },
        ],
      },
    });
  });
  await page.goto("/");
  await expect(page.locator(".patient")).toContainText("근육");
  await page.getByLabel("검색어").fill("김");
  await page.getByLabel("언어").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Patient search" }),
  ).toBeVisible();
  await expect(page.locator(".patient")).toContainText("근육");
  await expect(page.getByLabel("Search term")).toHaveValue("김");
  expect(requests).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Language")).toHaveValue("en");
  await expect(page.locator(".patient")).toContainText("근육");
});
test("switches languages without resetting a study or its current slice", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page.getByLabel("원본 단면 위치").press("Home");
  await page.getByLabel("언어").selectOption("en");
  await expect(page.getByLabel("Source slice position")).toHaveValue("1");
  await expect(
    page.getByRole("button", { name: "Split", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Lesion review" }).click();
  await expect(page.getByRole("heading", { name: /Heatmap/ })).toBeVisible();
  await page.getByLabel("Language").selectOption("ko");
  await expect(page.getByRole("heading", { name: /히트맵/ })).toBeVisible();
  await page.getByRole("button", { name: "뷰어", exact: true }).click();
  await expect(page.getByLabel("원본 단면 위치")).toHaveValue("1");
});
test.describe("English browser", () => {
  test.use({ locale: "en-US" });
  test("atlas controls follow browser preference and retain opacity", async ({
    page,
  }) => {
    await page.goto("/#anatomy");
    const opacity = page.getByLabel("Muscles opacity");
    await opacity.fill("45");
    await page.getByLabel("Language").selectOption("ko");
    await expect(page.getByLabel("근육 불투명도")).toHaveValue("45");
    await expect(page.getByLabel("구조 검색")).toBeVisible();
  });
});
