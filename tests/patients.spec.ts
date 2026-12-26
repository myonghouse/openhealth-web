import { test, expect, type Route, type Page } from "@playwright/test";

const patient = {
  resourceType: "Patient",
  id: "p-7",
  name: [{ text: "테스트 환자" }],
  identifier: [{ system: "urn:test", value: "A+B" }],
};
const empty = { resourceType: "Bundle", type: "searchset", total: 0 };
const bundle = { ...empty, total: 1, entry: [{ resource: patient }] };
const path = "**/api/fhir/Patient**";
const reply = (route: Route, data: object, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/fhir+json;charset=UTF-8",
    body: JSON.stringify(data),
  });
async function search(page: Page, query: string) {
  await page.getByLabel("검색어").fill(query);
  await page.getByLabel("검색어").press("Enter");
}

test("search and read use the backend's exact FHIR GET contract", async ({
  page,
}) => {
  const urls: URL[] = [];
  await page.route(path, async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    expect(req.method()).toBe("GET");
    expect(req.headers().accept).toBe("application/fhir+json");
    urls.push(url);
    if (url.pathname.endsWith("/p-7"))
      return reply(route, {
        ...patient,
        gender: "female",
        birthDate: "1994-02-10",
      });
    return reply(route, url.search ? bundle : empty);
  });
  await page.goto("/");
  await expect(page.getByText("조회된 환자가 없습니다")).toBeVisible();
  await search(page, "서울 & 예시");
  await expect(page.locator(".patient")).toHaveCount(1);
  expect(urls.at(-1)?.searchParams.get("name")).toBe("서울 & 예시");
  await page.getByLabel("검색 기준").selectOption("identifier");
  await search(page, "urn:test|A+B");
  await expect(page.locator(".patient")).toHaveCount(1);
  expect(urls.at(-1)?.searchParams.get("identifier")).toBe("urn:test|A+B");
  await page.locator(".patient").click();
  await expect(page.getByText("1994. 02. 10")).toBeVisible();
  expect(urls.at(-1)?.pathname).toBe("/api/fhir/Patient/p-7");
  await page.getByRole("tab", { name: "FHIR JSON" }).click();
  await expect(page.locator("pre")).toContainText('"birthDate": "1994-02-10"');
  await page.getByLabel("검색 기준").selectOption("id");
  await search(page, "p-7");
  await expect(page.getByText("1994. 02. 10")).toBeVisible();
  expect(urls.at(-1)?.pathname).toBe("/api/fhir/Patient/p-7");
});

test("404, invalid ID and malformed response never retain a previous patient", async ({
  page,
}) => {
  let n = 0;
  await page.route(path, (route) => {
    n++;
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/missing"))
      return reply(
        route,
        {
          resourceType: "OperationOutcome",
          issue: [{ code: "not-found", diagnostics: "private diagnostic" }],
        },
        404,
      );
    return reply(route, url.search ? { resourceType: "Patient" } : bundle);
  });
  await page.goto("/");
  await expect(page.locator(".hero")).toBeVisible();
  await page.getByLabel("검색 기준").selectOption("id");
  await search(page, "missing");
  await expect(page.getByRole("alert")).toContainText("찾을 수 없습니다");
  await expect(page.locator("body")).not.toContainText("private diagnostic");
  await expect(page.locator(".hero")).toHaveCount(0);
  await search(page, "../bad");
  await expect(page.getByRole("alert")).toContainText("1~64");
  expect(n).toBe(2);
  await page.getByLabel("검색 기준").selectOption("name");
  await search(page, "x");
  await expect(page.getByRole("alert")).toContainText("FHIR 응답");
});

test("newer search wins even if the first response arrives late", async ({
  page,
}) => {
  let resume!: () => void;
  const wait = new Promise<void>((r) => {
    resume = r;
  });
  await page.route(path, async (route) => {
    const name = new URL(route.request().url()).searchParams.get("name");
    if (name === "old") await wait;
    await reply(route, name === "new" ? bundle : empty);
  });
  await page.goto("/");
  await expect(page.getByText("조회된 환자가 없습니다")).toBeVisible();
  const requested = page.waitForRequest((req) =>
    req.url().includes("name=old"),
  );
  await search(page, "old");
  await requested;
  await search(page, "new");
  await expect(page.locator(".hero")).toContainText("테스트 환자");
  resume();
  await expect(page.locator(".patient")).toHaveCount(1);
});

test("mobile sample paging, sorting, filtering and source isolation", async ({
  page,
}) => {
  let n = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(path, (route) => {
    n++;
    return reply(route, empty);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "샘플 데이터 보기" }).click();
  await expect(page.locator(".patient")).toHaveCount(7);
  await page.getByLabel("다음 페이지").click();
  await expect(page.locator(".pagination")).toContainText("8–14");
  await page.getByRole("button", { name: "이름순" }).click();
  await expect(page.locator(".patient").first()).toContainText("황윤서");
  await search(page, "강서");
  await page.locator(".patient").first().click();
  await expect(page.locator(".hero")).toContainText("강서윤");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "환자 목록" }).click();
  await page.getByLabel("검색 초기화").click();
  await expect(page.locator(".patient")).toHaveCount(7);
  expect(n).toBe(1);
  await page.getByRole("button", { name: "샘플 데이터" }).click();
  await page.getByRole("menuitem", { name: "FHIR API" }).click();
  await expect(page.getByText("조회된 환자가 없습니다")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("강서윤");
  expect(n).toBe(2);
});

test("authorization failure clears the list and retries the search", async ({
  page,
}) => {
  await page.route(path, (route) => {
    return new URL(route.request().url()).pathname.endsWith("/p-7")
      ? reply(route, { resourceType: "OperationOutcome" }, 403)
      : reply(route, bundle);
  });
  await page.goto("/");
  await page.locator(".patient").click();
  await expect(page.getByRole("alert")).toContainText("권한");
  await expect(page.locator("body")).not.toContainText("테스트 환자");
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator(".hero")).toContainText("테스트 환자");
});
