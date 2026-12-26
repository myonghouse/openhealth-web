import { test, expect } from "@playwright/test";
import { renderCommand } from "@openhealth/imaging/dicom";
import type { Options, Plane } from "../src/imaging/engine";

test("pixel dependencies match slice, slab, MIP, volume and mesh controls", () => {
  const base: Options = {
    series: 1,
    width: 1100,
    center: 240,
    invert: false,
    mask: false,
    threshold: 200,
    upper: 2000,
    start: 0,
    end: 50,
    opacity: 0.5,
    wire: false,
    light: 1,
    stride: 1,
    smooth: 0,
  };
  const key = (p: Plane, change: Partial<Options> = {}) =>
    renderCommand(p, { ...base, ...change }, 0, 256, [0, 5]);
  for (const plane of ["axial", "sagittal", "coronal"] as const) {
    expect(
      key(plane, { threshold: 500, start: 10, light: 2, wire: true }),
    ).toBe(key(plane));
    expect(key(plane, { mask: true, threshold: 500 })).not.toBe(
      key(plane, { mask: true }),
    );
    expect(key(plane, { segmented: true, revision: 2 })).not.toBe(
      key(plane, { segmented: true, revision: 1 }),
    );
    expect(key(plane, { projection: "max", radius: 2 })).not.toBe(key(plane));
    expect(key(plane, { peer: 2 })).not.toBe(key(plane));
  }
  expect(key("mip", { width: 500 })).not.toBe(key("mip"));
  expect(key("mip", { start: 10 })).not.toBe(key("mip"));
  expect(key("volume", { width: 500, light: 2 })).toBe(key("volume"));
  expect(key("mesh", { width: 500 })).toBe(key("mesh"));
  expect(key("mesh", { light: 2 })).not.toBe(key("mesh"));
  for (const plane of ["volume", "mesh"] as const)
    expect(key(plane, { threshold: 300 })).not.toBe(key(plane));
});

test("slice highlighting uses the latest threshold and reuses its canvas", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const ax = page.getByLabel("AX 영상");
  await expect(ax).toHaveAttribute("data-rendered", /"mask":false/);
  const initial = await ax.getAttribute("data-rendered");
  const observer = await ax.evaluateHandle((element) => {
    const changes: string[] = [];
    const monitor = new MutationObserver((records) => {
      for (const entry of records) changes.push(entry.attributeName!);
    });
    monitor.observe(element, {
      attributes: true,
      attributeFilter: ["width", "height", "data-rendered"],
    });
    return { changes, monitor };
  });
  const threshold = page.getByLabel("최솟값", { exact: true });
  await threshold.fill("350");
  await expect(threshold).toHaveValue("350");
  await expect(ax).toHaveAttribute("data-rendered", initial!);
  await page.getByLabel("단면 강조").check();
  await expect(ax).toHaveAttribute("data-rendered", /"threshold":350/);
  await page.getByTitle("다음 프레임").click();
  await expect(ax).toHaveAttribute("data-rendered", /"index":81,/);
  const changes = await observer.evaluate(({ monitor, changes }) => {
    monitor.disconnect();
    return changes;
  });
  expect(changes.filter((x) => x === "width" || x === "height")).toEqual([]);
  // Each of the two new images clears the old readiness flag, then sets it.
  expect(changes.filter((x) => x === "data-rendered")).toHaveLength(4);
  await observer.dispose();
});

test("a draft search preserves the open JSON tab and external reset clears the draft", async ({
  page,
}) => {
  const paths: string[] = [];
  await page.route("**/api/fhir/Patient**", (route) => {
    const path = new URL(route.request().url()).search;
    paths.push(path);
    const entry = path
      ? []
      : [
          {
            resource: {
              resourceType: "Patient",
              id: "synthetic",
              name: [{ text: "Example" }],
            },
          },
        ];
    return route.fulfill({
      json: {
        resourceType: "Bundle",
        type: "searchset",
        total: entry.length,
        entry,
      },
    });
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "FHIR JSON" }).click();
  const json = page.locator(".json code");
  await expect(json).toContainText("synthetic");
  const field = page.getByLabel("검색어");
  await field.pressSequentially("unlisted");
  await expect(json).toContainText("synthetic");
  expect(paths).toEqual([""]);
  await field.press("Enter");
  await page.getByRole("button", { name: "전체 목록 보기" }).click();
  await expect(field).toHaveValue("");
  await expect(page.locator(".patient")).toContainText("Example");
  expect(paths).toEqual(["", "?name=unlisted", ""]);
});
