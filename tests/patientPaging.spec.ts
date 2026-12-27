import { expect, test, type Page, type Route } from "@playwright/test";

const makePatients = (start: number, end: number) =>
  Array.from({ length: end - start + 1 }, (_, index) => {
    const n = start + index;
    return {
      resourceType: "Patient",
      id: `p-${String(n).padStart(2, "0")}`,
      name: [{ text: `Patient ${String(n).padStart(2, "0")}` }],
    };
  });

const fulfill = (route: Route, body: object, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/fhir+json",
    json: body,
  });

async function pagedServer(page: Page, nextStatus = 200) {
  const calls: string[] = [];
  await page.route("**/api/fhir/Patient**", (route) => {
    const url = new URL(route.request().url());
    calls.push(url.pathname + url.search);
    if (/\/p-\d+$/.test(url.pathname)) {
      const id = url.pathname.split("/").at(-1)!;
      return fulfill(route, {
        resourceType: "Patient",
        id,
        name: [{ text: `Patient ${id.slice(2)}` }],
      });
    }
    if (url.searchParams.get("_getpages") === "second") {
      if (nextStatus !== 200)
        return fulfill(route, { resourceType: "OperationOutcome" }, nextStatus);
      return fulfill(route, {
        resourceType: "Bundle",
        type: "searchset",
        total: 14,
        entry: makePatients(8, 14).map((resource) => ({ resource })),
      });
    }
    return fulfill(route, {
      resourceType: "Bundle",
      type: "searchset",
      total: 14,
      entry: makePatients(1, 7).map((resource) => ({ resource })),
      link: [
        {
          relation: "next",
          url: new URL("/api/fhir/Patient?_getpages=second", url.origin).href,
        },
      ],
    });
  });
  return calls;
}

test("manual paging appends a same-origin FHIR page and keeps selected chart", async ({
  page,
}) => {
  const calls = await pagedServer(page);
  await page.goto("/");
  await expect(page.locator(".patient")).toHaveCount(7);
  await page.getByRole("button", { name: "Patient 03" }).click();
  await expect(page.locator(".hero")).toContainText("Patient 03");

  await page.getByLabel("다음 FHIR 페이지").click();
  await expect(page.locator(".patient")).toHaveCount(7);
  await expect(page.locator(".hero")).toContainText("Patient 03");
  await expect
    .poll(() => calls.some((path) => path.includes("_getpages=second")))
    .toBe(true);

  await page.locator(".pagination > div button").last().click();
  await expect(page.locator(".patient").first()).toContainText("Patient 08");
  await expect(page.locator(".patient")).toHaveCount(7);
});

test("infinite scroll pages through local WASM rows and persists only the display mode", async ({
  page,
}) => {
  await page.route("**/api/fhir/**", (route) =>
    fulfill(route, { resourceType: "OperationOutcome" }, 503),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "FHIR API" }).click();
  await page.getByRole("menuitem", { name: "샘플 데이터" }).click();
  await expect(page.locator(".patient")).toHaveCount(7);
  await page.locator(".patient-scroll-toggle").click();
  await expect(page.locator(".patient-scroll-toggle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => page.locator(".patient").count()).toBeGreaterThan(7);
  await expect(page.locator(".hero")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "FHIR API" }).click();
  await page.getByRole("menuitem", { name: "샘플 데이터" }).click();
  await expect(page.locator(".patient-scroll-toggle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => page.locator(".patient").count()).toBeGreaterThan(7);

  await page.locator(".patient-scroll-toggle").click();
  await page.locator(".pagination > div button").last().click();
  await expect(page.locator(".pagination")).toContainText("8–14");
});

test("authorization failure on a continuation clears loaded patients", async ({
  page,
}) => {
  await pagedServer(page, 403);
  await page.goto("/");
  await expect(page.locator(".patient")).toHaveCount(7);
  await page.getByLabel("다음 FHIR 페이지").click();
  await expect(page.getByRole("alert")).toContainText("권한이 없습니다");
  await expect(page.locator(".patient")).toHaveCount(0);
});

test("a cross-origin next link is never requested", async ({ page }) => {
  const external: string[] = [];
  await page.route("**/api/fhir/Patient**", (route) =>
    fulfill(route, {
      resourceType: "Bundle",
      type: "searchset",
      total: 1,
      entry: makePatients(1, 1).map((resource) => ({ resource })),
      link: [
        {
          relation: "next",
          url: "https://identity.test/api/fhir/Patient?page=2",
        },
      ],
    }),
  );
  await page.route("https://identity.test/**", (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  await expect(page.locator(".patient")).toHaveCount(1);
  await expect(page.locator(".pagination button").last()).toBeDisabled();
  expect(external).toEqual([]);
});

test("scrolling a large directory bounds the DOM and allows returning to the first patient", async ({
  page,
}) => {
  const list = Array.from({ length: 126 }, (_, i) => ({
    resource: {
      resourceType: "Patient",
      id: "pt-" + i,
      name: [{ text: "Person " + String(i).padStart(3, "0") }],
    },
  }));
  let requests = 0;
  await page.route("**/api/fhir/Patient**", (r) => {
    requests++;
    return fulfill(r, {
      resourceType: "Bundle",
      type: "searchset",
      entry: list,
    });
  });
  await page.goto("/");
  await expect(page.locator(".patient")).toHaveCount(7);
  await page.locator(".patient-scroll-toggle").click();
  const root = page.locator(".rows.scrolling");
  await expect
    .poll(
      async () => {
        await root.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        return page.locator(".patient").last().textContent();
      },
      { intervals: [100, 150, 200], timeout: 20000 },
    )
    .toContain("Person 125");
  expect(await page.locator(".patient").count()).toBeLessThanOrEqual(98);
  await root.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(page.locator(".patient").first()).toContainText("Person 000");
  await expect(page.locator(".hero")).toContainText("Person 000");
  expect(requests).toBe(1);
});
