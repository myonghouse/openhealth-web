import { expect, test, type Page } from "@playwright/test";

type Continuation = "large" | "page" | "duplicate" | "denied";
const bundle = (resources: object[], total?: number, next?: string) => ({
  resourceType: "Bundle",
  type: "searchset",
  ...(total === undefined ? {} : { total }),
  ...(next ? { link: [{ relation: "next", url: next }] } : {}),
  entry: resources.map((resource) => ({ resource })),
});
const patient = (id: string) => ({
  resourceType: "Patient",
  id,
  name: [{ text: "Demo " + id }],
});
const observation = (id: string, title = "Pulse", value = 70) => ({
  resourceType: "Observation",
  id,
  subject: { reference: "Patient/a" },
  code: { text: title },
  valueQuantity: { value, unit: "/min" },
  status: "final",
  effectiveDateTime: "2026-09-01",
});
async function setup(page: Page, continuation: Continuation = "page") {
  const requests: string[] = [];
  await page.route("**/api/fhir/**", async (route) => {
    const url = new URL(route.request().url());
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().accept).toBe("application/fhir+json");
    const path = url.pathname.slice("/api/fhir/".length);
    requests.push(path + url.search);
    if (path === "Patient")
      return route.fulfill({
        contentType: "application/fhir+json",
        json: bundle([patient("a")], 1),
      });
    if (path.startsWith("Patient/"))
      return route.fulfill({
        contentType: "application/fhir+json",
        json: patient("a"),
      });
    if (path === "Observation") {
      if (continuation === "large")
        return route.fulfill({
          contentType: "application/fhir+json",
          json: bundle(
            Array.from({ length: 1000 }, (_, i) =>
              observation("obs-" + i, "Reading-" + i),
            ),
            1000,
          ),
        });
      if (url.searchParams.has("_getpages")) {
        if (continuation === "denied") return route.fulfill({ status: 403 });
        if (continuation === "duplicate")
          return route.fulfill({
            contentType: "application/fhir+json",
            json: bundle([observation("obs-1")], 2),
          });
        return route.fulfill({
          contentType: "application/fhir+json",
          json: bundle([observation("obs-2", "Weight", 72)], 2),
        });
      }
      return route.fulfill({
        contentType: "application/fhir+json",
        json: bundle(
          [observation("obs-1")],
          2,
          "/api/fhir/Observation?patient=a&_count=100&_getpages=opaque-p2",
        ),
      });
    }
    return route.fulfill({
      contentType: "application/fhir+json",
      json: bundle([]),
    });
  });
  await page.goto("/#emr");
  await expect(page.locator(".emr-banner")).toContainText("Demo a");
  await expect
    .poll(
      () => requests.filter((path) => path.startsWith("Observation?")).length,
    )
    .toBe(1);
  return requests;
}

test("FHIR continuation retains page order and loads only after an explicit request", async ({
  page,
}) => {
  const requests = await setup(page);
  await page.waitForTimeout(300);
  expect(
    requests.filter((path) => path.startsWith("Observation?")),
  ).toHaveLength(1);
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "진료 이력" })
    .click();
  await expect(page.locator(".emr-event")).toHaveCount(1);
  await page.getByRole("button", { name: "더 불러오기" }).click();
  await expect
    .poll(
      () => requests.filter((path) => path.startsWith("Observation?")).length,
    )
    .toBe(2);
  await expect(page.locator(".emr-event")).toHaveCount(2);
  await expect(page.locator(".emr-event").nth(0)).toContainText("Pulse");
  await expect(page.locator(".emr-event").nth(1)).toContainText("Weight");
  expect(requests.at(-1)).toContain("_getpages=opaque-p2");
});

test("duplicate IDs across pages fail closed while preserving the first valid page", async ({
  page,
}) => {
  await setup(page, "duplicate");
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "진료 이력" })
    .click();
  await expect(page.locator(".emr-event")).toHaveCount(1);
  await page.getByRole("button", { name: "더 불러오기" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "다음 페이지를 불러오지 못했습니다",
  );
  await expect(page.locator(".emr-event")).toHaveCount(1);
});

test("forbidden continuation clears that category but keeps independent resources", async ({
  page,
}) => {
  await setup(page, "denied");
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "진료 이력" })
    .click();
  await expect(page.locator(".emr-event")).toHaveCount(1);
  await page.getByRole("button", { name: "더 불러오기" }).click();
  await expect(page.locator(".emr-alert")).toContainText(
    "조회 실패 · 권한 없음",
  );
  await expect(page.locator(".emr-event")).toHaveCount(0);
  await page.getByLabel("차트 항목").selectOption("AllergyIntolerance");
  await expect(page.locator(".emr-card")).toBeVisible();
});

test("scrolling a long resource list loads exactly one continuation", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/fhir/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/Patient"))
      return route.fulfill({ json: bundle([patient("a")]) });
    if (!url.pathname.endsWith("/Observation"))
      return route.fulfill({ json: bundle([]) });
    calls++;
    return route.fulfill({
      json: url.searchParams.has("cursor")
        ? bundle([observation("last", "Last result")], 26)
        : bundle(
            Array.from({ length: 25 }, (_, i) =>
              observation("obs" + i, "Reading " + i),
            ),
            26,
            "?cursor=next",
          ),
    });
  });
  await page.goto("/#emr");
  await expect(page.locator(".emr-metrics")).toBeVisible();
  await page.getByLabel("차트 항목").selectOption("Observation");
  const events = page.locator(".emr-event");
  await expect(events).toHaveCount(25);
  expect(calls).toBe(1);
  await page.locator(".emr-body").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(events).toHaveCount(26);
  expect(calls).toBe(2);
  await expect(page.locator(".emr-alert")).toHaveCount(0);
});

test("large chart keeps only one window mounted but searches the entire loaded history", async ({
  page,
}) => {
  const requests = await setup(page, "large");
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "진료 이력" })
    .click();
  const rows = page.locator(".emr-event");
  await expect(rows).toHaveCount(100);
  await page.getByRole("button", { name: "다음 기록" }).click();
  await expect(rows.first()).toContainText("Reading-100");
  await page.getByRole("searchbox", { name: "기록 검색" }).fill("Reading-999");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Reading-999");
  expect(
    requests.filter((path) => path.startsWith("Observation?")),
  ).toHaveLength(1);
});
