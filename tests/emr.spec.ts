import { expect, test, type Page } from "@playwright/test";
import {
  transitions,
  customFields,
  validFields,
  type EmrEvent,
  type EmrKind,
} from "../src/emr/integratedModel";

test("integrated record transitions preserve workflow order", () => {
  const history = (kind: EmrKind, actions: string[]) =>
    actions.map(
      (action, index) =>
        ({
          kind,
          action,
          version: index + 1,
          recordId: "record",
          requestId: "request",
          fields: {},
          actor: "actor",
          recordedAt: "2026-12-28T00:00:00Z",
        }) satisfies EmrEvent,
    );
  expect(transitions(history("CONSENT", ["CREATE"]))).toEqual(["REVOKE"]);
  expect(transitions(history("APPOINTMENT", ["CREATE"]))).toEqual([
    "CHECK_IN",
    "RESCHEDULE",
    "CANCEL",
    "NO_SHOW",
  ]);
  expect(transitions(history("APPOINTMENT", ["CREATE", "CHECK_IN"]))).toEqual([
    "START",
    "CANCEL",
  ]);
  expect(
    transitions(history("APPOINTMENT", ["CREATE", "CHECK_IN", "START"])),
  ).toEqual(["COMPLETE"]);
  expect(
    transitions(
      history("APPOINTMENT", ["CREATE", "CHECK_IN", "START", "COMPLETE"]),
    ),
  ).toEqual([]);
  expect(transitions(history("SOAP", ["CREATE"]))).toEqual(["FINALIZE"]);
  expect(
    transitions(history("SOAP", ["CREATE", "FINALIZE", "ADDENDUM"])),
  ).toEqual(["ADDENDUM"]);
  for (const kind of ["LAB", "IMAGING"] as const) {
    expect(transitions(history(kind, ["CREATE"]))).toEqual([
      "REPORT",
      "CANCEL",
    ]);
    expect(transitions(history(kind, ["CREATE", "REPORT"]))).toEqual([
      "ACKNOWLEDGE",
    ]);
    expect(
      transitions(history(kind, ["CREATE", "REPORT", "ACKNOWLEDGE"])),
    ).toEqual(["AMEND"]);
    expect(
      transitions(history(kind, ["CREATE", "REPORT", "ACKNOWLEDGE", "AMEND"])),
    ).toEqual(["ACKNOWLEDGE"]);
    expect(transitions(history(kind, ["CREATE", "CANCEL"]))).toEqual([]);
  }
  for (const kind of ["REFERRAL", "FOLLOW_UP", "GOAL"] as const)
    expect(transitions(history(kind, ["CREATE"]))).toContain("COMPLETE");
  expect(transitions(history("ADMISSION", ["CREATE"]))).toContain("DISCHARGE");
  expect(transitions(history("ADMISSION", ["CREATE", "DISCHARGE"]))).toEqual(
    [],
  );
});

test("integrated forms enforce required fields and UTC appointments", () => {
  expect(validFields("PATIENT", "CREATE", { title: " " })).toBe(false);
  expect(validFields("PATIENT", "CREATE", { title: "Chart" })).toBe(true);
  expect(
    validFields("SOAP", "CREATE", {
      title: "Visit",
      subjective: "s",
      objective: "o",
      assessment: "a",
    }),
  ).toBe(false);
  expect(
    validFields("SOAP", "CREATE", {
      title: "Visit",
      subjective: "s",
      objective: "o",
      assessment: "a",
      plan: "p",
    }),
  ).toBe(true);
  expect(
    validFields("VITAL", "CREATE", { title: "Pulse", value: "0", unit: "bpm" }),
  ).toBe(true);
  expect(validFields("VITAL", "CREATE", { title: "Pulse", value: "0" })).toBe(
    false,
  );
  expect(
    validFields("APPOINTMENT", "CREATE", {
      title: "Visit",
      start: "2026-12-28T10:00:00+09:00",
      clinician: "Clinician",
    }),
  ).toBe(false);
  expect(
    validFields("APPOINTMENT", "CREATE", {
      title: "Visit",
      start: "2026-12-28T01:00:00Z",
      clinician: "Clinician",
    }),
  ).toBe(true);
  expect(
    validFields("PRESCRIPTION", "CREATE", {
      title: "Rx",
      reviewed: "false",
      dose: "1",
      route: "oral",
    }),
  ).toBe(false);
  expect(
    validFields("PRESCRIPTION", "CREATE", {
      title: "Rx",
      reviewed: "true",
      dose: "1",
      route: "oral",
    }),
  ).toBe(true);
  expect(validFields("CUSTOM", "CREATE", { title: "Record" })).toBe(false);
  expect(
    validFields("CUSTOM", "CREATE", { title: "Record", type: "local" }),
  ).toBe(true);
  for (const action of ["ADDENDUM", "AMEND", "REPORT", "CANCEL"]) {
    expect(validFields("SOAP", action, {})).toBe(false);
    expect(validFields("SOAP", action, { note: "Reason" })).toBe(true);
  }
});

test("integrated EMR is explicit and fails closed without an EMR JWT", async ({
  page,
}) => {
  await fakeServer(page);
  let requests = 0;
  await page.route("**/api/emr/v1/**", (route) => {
    requests++;
    return route.fulfill({ status: 500 });
  });
  await page.goto("/#emr");
  await page
    .getByRole("button", { name: "통합 EMR 서버", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("선택한 환자 ID: a");
  await expect(dialog).toContainText("emr.read");
  expect(requests).toBe(0);
  await dialog
    .getByRole("button", { name: "서버 차트 조회 / 새로고침" })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "요청을 완료할 수 없습니다",
  );
  await expect(dialog.getByRole("button", { name: "서버에 저장" })).toHaveCount(
    0,
  );
  expect(requests).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator(".patient").filter({ hasText: "Demo b" }).click();
  await page
    .getByRole("button", { name: "통합 EMR 서버", exact: true })
    .click();
  await expect(dialog).toContainText("선택한 환자 ID: b");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(requests).toBe(0);
});

test("sample charts never offer the integrated server workflow", async ({
  page,
}) => {
  await fakeServer(page);
  let requests = 0;
  await page.route("**/api/emr/v1/**", (route) => {
    requests++;
    return route.fulfill({ status: 500 });
  });
  await page.goto("/#emr");
  await page.getByLabel("데이터 출처").selectOption("sample");
  await expect(page.locator(".emr-banner")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "통합 EMR 서버", exact: true }),
  ).toHaveCount(0);
  expect(requests).toBe(0);
});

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
  await expect(page.locator(".emr-trend")).toHaveCount(0);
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

test("EMR layout adapts to compact and dark windows without losing navigation", async ({
  page,
}) => {
  await fakeServer(page);
  await page.goto("/#emr");
  await page.getByLabel("데이터 출처").selectOption("sample");
  await expect(page.locator(".emr-trend")).toHaveCount(3);
  await page.getByLabel("언어").selectOption("en");
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".emr-metrics")).toContainText("10 readings");
  await page.evaluate(() => document.fonts.ready);
  if (process.env.OH_CAPTURE_EMR)
    await page.screenshot({
      path: "docs/emr-dark.png",
      animations: "disabled",
    });
  await page.locator(".emr-metrics button").first().click();
  await page.locator(".emr-history summary").click();
  await page.locator(".emr-history button").nth(1).click();
  await expect(page.locator(".emr-reading")).toContainText("2026-10-19");
  await expect(page.locator(".emr-json")).toContainText("2026-10-19");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Hide patients" }).click();
  await expect(page.locator(".directory")).toBeHidden();
  await page
    .locator(".emr-shortcuts")
    .getByRole("button", { name: "Medications" })
    .click();
  await expect(page.locator(".emr-filter")).toContainText("Medications");
  await page.getByRole("button", { name: "Show patients" }).click();
  await page.locator(".patient").nth(1).click();
  await expect(page.locator(".emr-trend")).toHaveCount(3);
  await page
    .locator(".emr-nav")
    .getByRole("button", { name: "Trends" })
    .click();
  await expect(page.locator(".emr-filter")).toContainText("Observations");
  await page.locator(".emr-nav button").first().click();
  for (const width of [1280, 1101, 1024, 811, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 768 && (await page.locator(".directory").isVisible()))
      await page.locator(".patient").first().click();
    await expect(page.locator(".emr-metrics")).toBeVisible();
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".emr-bar,.emr-nav,.emr-nav button,.emr-banner,.emr-body,.emr-event,.emr-metrics button,.list-head,.emr-layout,.emr-record",
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.textContent),
    );
    expect(overflow, String(width)).toEqual([]);
    if (width <= 390)
      await expect(page.locator(".emr-nav button:visible")).toHaveCount(2);
  }
});

test("trends use compatible quantities and actual dates from the selected chart", async ({
  page,
}) => {
  await fakeServer(page);
  await page.route("**/api/fhir/Observation?*", (route) => {
    const reading = (
      id: string,
      day: string,
      unit = "kg",
      code = "mass",
      status = "final",
      comparator?: string,
    ) => ({
      resourceType: "Observation",
      id,
      status,
      subject: { reference: "Patient/a" },
      code: { text: "Weight", coding: [{ system: "urn:example", code }] },
      effectiveDateTime: day,
      valueQuantity: { value: 55, unit, comparator },
    });
    return route.fulfill({
      json: bundle([
        reading("a", "2026-09-20"),
        reading("b", "2026-09-19", "lb"),
        reading("c", "2026-09-18", "kg", "different"),
        reading("d", "2026-09-17", "kg", "mass", "preliminary"),
        reading("e", "2026-09-16", "kg", "mass", "final", "<"),
        reading("f", "2026-09-12"),
        reading("g", "2026-09-10"),
        reading("h", ""),
      ]),
    });
  });
  await page.goto("/#emr");
  await expect(page.locator(".emr-metrics")).toContainText("3회");
  await expect(page.locator(".emr-trend path[stroke]")).toHaveAttribute(
    "d",
    "M12,60L103.2,60L468,60",
  );
});

test("visit drafts stay with the selected patient and expire on reload", async ({
  page,
}) => {
  await fakeServer(page);
  await page.goto("/#emr");
  const drafts = page.getByRole("button", { name: "진료 초안" });
  await drafts.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("일시").fill("2026-12-15T12:30");
  await dialog.getByLabel("내용").fill("Synthetic visit");
  await dialog.getByText("초안 추가").click();
  await dialog.getByRole("button", { name: "접수", exact: true }).click();
  await expect(dialog.getByText("진료 시작")).toBeVisible();
  await page.keyboard.press("Escape");
  for (const id of ["b", "a"]) {
    await page
      .locator(".patient")
      .filter({ hasText: "Demo " + id })
      .click();
    await expect(page.locator(".emr-banner")).toContainText("Demo " + id);
    await drafts.click();
    await expect(dialog.getByText(/Synthetic visit/)).toHaveCount(
      id === "a" ? 1 : 0,
    );
    await page.keyboard.press("Escape");
  }
  await page.reload();
  await drafts.click();
  await expect(dialog.getByText(/Synthetic visit/)).toHaveCount(0);
});

test("draft lab results require text before acknowledgment and orders stay local", async ({
  page,
}) => {
  const calls = await fakeServer(page);
  await page.goto("/#emr");
  await expect.poll(() => calls.length).toBe(8);
  await page.getByRole("button", { name: "진료 초안" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption("lab");
  await dialog.getByLabel("일시").fill("2026-12-15T12:30");
  await dialog.getByLabel("내용").fill("Synthetic lab");
  await dialog.getByText("초안 추가").click();
  const field = dialog.getByRole("textbox", { name: "결과 기록" });
  await field.fill("   ");
  await dialog.getByRole("button", { name: "결과 기록" }).click();
  await expect(field).toBeVisible();
  await field.fill("Synthetic result");
  await dialog.getByRole("button", { name: "결과 기록" }).click();
  await dialog.getByRole("button", { name: "결과 확인" }).click();
  await expect(dialog.getByText(/Synthetic result/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "결과 확인" })).toHaveCount(
    0,
  );
  expect(calls).toHaveLength(8);
});

test("standalone chart never opens the FHIR directory", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/fhir/**", (route) => {
    calls++;
    return route.abort();
  });
  await page.goto("/#clinical");
  await page.getByLabel("서버 환자 ID").fill("custom-123");
  await page.getByRole("button", { name: "통합 EMR 서버" }).click();
  await expect(page.getByRole("dialog")).toContainText("custom-123");
  expect(page.url()).not.toContain("custom-123");
  expect(calls).toBe(0);
});

test("custom records preserve local fields without overriding reserved properties", () => {
  expect(customFields('{"room":"203","score":"0"}')).toEqual({
    room: "203",
    score: "0",
  });
  for (const json of [
    '{"title":"other"}',
    '{"nested":{}}',
    '{"x":1}',
    "[]",
    "null",
    "invalid",
  ])
    expect(customFields(json)).toBeNull();
});
