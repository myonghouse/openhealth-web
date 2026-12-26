import { expect, test, type Page } from "@playwright/test";

const patient = (id: string) => ({
  resourceType: "Patient",
  id,
  name: [{ text: "Demo " + id }],
});
const bundle = (list: object[]) => ({
  resourceType: "Bundle",
  type: "searchset",
  entry: list.map((resource) => ({ resource })),
});
async function fakeServer(page: Page, wrong = false) {
  const calls: string[] = [];
  await page.route("**/api/fhir/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    expect(request.method()).toBe("GET");
    expect(request.headers().accept).toBe("application/fhir+json");
    const resource = url.pathname.split("/").pop()!;
    const id = url.searchParams.get("patient");
    const reply = (json: object) =>
      route.fulfill({ contentType: "application/fhir+json", json });
    if (resource === "Patient")
      return reply(bundle([patient("a"), patient("b")]));
    if (resource === "a" || resource === "b") return reply(patient(resource));
    expect(["a", "b"]).toContain(id);
    calls.push(resource + "-" + id);
    if (resource === "Observation") {
      if (!wrong && id === "a")
        await new Promise((resolve) => setTimeout(resolve, 400));
      return reply({
        ...bundle([
          {
            resourceType: resource,
            id: "obs",
            subject: { reference: "Patient/" + (wrong ? "unrelated" : id) },
            code: { text: "Reading " + id },
            valueQuantity: { value: 75, unit: "bpm" },
            status: "final",
            effectiveDateTime: "2026-09-01",
          },
        ]),
        total: 2,
      });
    }
    return reply(bundle([]));
  });
  return calls;
}
test("EMR queries use the selected patient and ignore late responses", async ({
  page,
}) => {
  const calls = await fakeServer(page);
  await page.goto("/#emr");
  await expect.poll(() => calls.length).toBe(8);
  await page.locator(".patient").filter({ hasText: "Demo b" }).click();
  await expect(page.locator(".emr-banner")).toContainText("Demo b");
  await expect(page.locator(".emr-metrics")).toContainText("Reading b");
  await expect(page.locator(".emr-alert")).toContainText("일부 결과");
  await page.waitForTimeout(500);
  await expect(page.locator(".emr-record")).not.toContainText("Reading a");
  await page.locator(".emr-metrics button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Patient/b");
  await page.keyboard.press("Escape");
  await page.getByLabel("차트 새로고침").click();
  await expect
    .poll(() => calls.filter((x) => x === "Observation-b").length)
    .toBe(2);
  expect(new URL(page.url()).hash).toBe("#emr");
});
test("a mismatched FHIR subject fails closed and does not enter the timeline", async ({
  page,
}) => {
  await fakeServer(page, true);
  await page.goto("/#emr");
  await expect(page.locator(".emr-alert")).toContainText("조회 실패");
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "진료 이력" })
    .click();
  await expect(page.locator(".emr-record")).not.toContainText("Reading a");
  await page.getByLabel("차트 항목").selectOption("Observation");
  await expect(page.getByRole("alert")).toContainText("확인할 수 없습니다");
});
test("synthetic EMR works on desktop and mobile without FHIR requests", async ({
  page,
}) => {
  let count = 0;
  await page.route("**/api/fhir/**", (route) => {
    count++;
    return route.fulfill({ status: 503 });
  });
  await page.goto("/#emr");
  await page.getByLabel("데이터 출처").selectOption("sample");
  await expect(page.locator(".emr-metrics")).toBeVisible();
  const base = count;
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.evaluate(() => document.fonts.ready);
  if (process.env.OH_CAPTURE_EMR)
    await page.screenshot({ path: "docs/emr.png" });
  await page.getByLabel("언어").selectOption("en");
  await expect(page.getByRole("heading", { name: "강서윤" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".patient").first().click();
  await expect(page.locator(".emr-banner")).toBeVisible();
  await expect(page.locator(".emr-metrics")).toContainText("Pulse");
  if (process.env.OH_CAPTURE_EMR)
    await page.screenshot({ path: "docs/emr-mobile.png" });
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "Timeline" })
    .click();
  await page.getByLabel("Search records").fill("Chest CT");
  await expect(page.locator(".emr-event")).toHaveCount(1);
  await page.locator(".emr-back").click();
  await expect(page.locator(".directory")).toBeVisible();
  expect(count).toBe(base);
});

test("a warning keeps matched observations, component labels and zero values", async ({
  page,
}) => {
  await fakeServer(page);
  await page.route("**/api/fhir/Observation?*", (route) => {
    const entry = (id: string, extra: object) => ({
      resource: {
        resourceType: "Observation",
        status: "final",
        subject: { reference: "Patient/a" },
        id,
        code: { text: id },
        ...extra,
      },
    });
    return route.fulfill({
      json: {
        resourceType: "Bundle",
        type: "searchset",
        entry: [
          entry("panel", {
            component: [
              {
                code: { text: "Upper" },
                valueQuantity: { value: 118, unit: "mmHg" },
              },
              {
                code: { text: "Lower" },
                valueQuantity: { value: 74, unit: "mmHg" },
              },
            ],
          }),
          entry("flag", { valueBoolean: false }),
          entry("count", { valueInteger: 0 }),
          {
            search: { mode: "outcome" },
            resource: {
              resourceType: "OperationOutcome",
              issue: [{ severity: "warning", code: "incomplete" }],
            },
          },
        ],
      },
    });
  });
  await page.goto("/#emr");
  await expect(page.locator(".emr-alert")).toContainText("일부 결과");
  const metrics = page.locator(".emr-metrics");
  await expect(metrics).toContainText("Upper 118 mmHg · Lower 74 mmHg");
  await expect(metrics.locator("strong")).toHaveText([
    "Upper 118 mmHg · Lower 74 mmHg",
    "false",
    "0",
  ]);
});

test("failed refresh removes the old values but preserves unrelated categories", async ({
  page,
}) => {
  await fakeServer(page);
  await page.goto("/#emr");
  await expect(page.locator(".emr-metrics")).toContainText("Reading a");
  await page.route("**/api/fhir/Observation?*", (route) =>
    route.fulfill({ status: 403 }),
  );
  await page.getByLabel("차트 새로고침").click();
  await expect(page.locator(".emr-alert")).toContainText("조회 실패");
  await expect(page.locator(".emr-record")).not.toContainText("Reading a");
  await page.getByLabel("차트 항목").selectOption("Condition");
  await expect(page.locator(".emr-card")).toContainText("표시할 기록 없음");
});
