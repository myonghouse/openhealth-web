import { expect, test } from "@playwright/test";

const resource = (n: number) => ({
  resourceType: "Patient",
  id: "private-test-" + n,
  name: [{ text: "Synthetic " + String(n).padStart(2, "0") }],
});

test("paging and sorting use the active WASM index and a repeated search is fresh", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/fhir/Patient**", (route) => {
    requests++;
    return route.fulfill({
      json: {
        resourceType: "Bundle",
        type: "searchset",
        total: 56,
        entry: Array.from({ length: 15 }, (_, i) => ({
          resource: resource(i),
        })),
      },
    });
  });
  await page.goto("/");
  const first = page.locator(".patient").first();
  await expect(first).toContainText("Synthetic 00");
  await page.getByLabel("다음 페이지").click();
  await expect(first).toContainText("Synthetic 07");
  await page.getByLabel("다음 페이지").click();
  await expect(first).toContainText("Synthetic 14");
  await expect(page.getByLabel("다음 페이지")).toBeDisabled();
  await page.getByRole("button", { name: "이름순" }).click();
  await expect(page.getByLabel("이전 페이지")).toBeDisabled();
  await expect(page.locator(".patient")).toHaveCount(7);
  await expect(first).toContainText("Synthetic 14");
  expect(requests).toBe(1);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByLabel("검색어").fill("unlisted-term");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await expect(first).toContainText("Synthetic 00");
    await expect.poll(() => requests).toBe(2 + attempt);
  }
  expect(
    await page.evaluate(() =>
      JSON.stringify([
        location.href,
        history.state,
        localStorage,
        sessionStorage,
      ]),
    ),
  ).not.toMatch(/private-test-|unlisted-term|Synthetic 00/);
});

test("legacy hash links, history traversal and returning to a fresh patient session", async ({
  page,
}) => {
  let visits = 0;
  await page.route("**/api/fhir/Patient**", (route) =>
    route.fulfill({
      json: {
        resourceType: "Bundle",
        type: "searchset",
        total: 1,
        entry: [{ resource: resource(++visits) }],
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".patient")).toContainText("Synthetic 01");
  await page.getByRole("link", { name: "의료 영상" }).click();
  await expect(page).toHaveURL(/\/#imaging$/);
  await expect(page.locator(".iv")).toBeVisible();
  await page.getByRole("link", { name: "3D 해부학" }).click();
  await expect(page).toHaveURL(/\/#anatomy$/);
  await expect(page.locator(".atlas")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("link", { name: "환자 목록" })).toBeVisible();
  await page.goForward();
  await expect(page.locator(".atlas")).toBeVisible();
  await page.getByRole("link", { name: "OpenHealth" }).click();
  await expect(page).toHaveURL(/\/#imaging$/);
  expect(visits).toBe(1);
  await page.getByRole("link", { name: "환자 목록" }).click();
  await expect(page.locator(".patient")).toContainText("Synthetic 02");
  expect(new URL(page.url()).hash).toBe("");
  expect(visits).toBe(2);
});
