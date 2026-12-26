import { expect, test, type Page } from "@playwright/test";

import { number, tag } from "./dicom";
function seq(g: number, e: number, ...items: Buffer[]) {
  return tag(
    g,
    e,
    "SQ",
    Buffer.concat(
      items.flatMap((item) => [
        number(0xfffe),
        number(0xe000),
        number(item.length, 4),
        item,
      ]),
    ),
  );
}
function fd(v: number) {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(v);
  return b;
}
function image(
  kind: "MR" | "US",
  year = 2026,
  patient = "TEST",
  repeat = false,
) {
  const us = kind === "US";
  const sop = "1.2.840.10008.5.1.4.1.1." + (us ? "3.1" : "4.1"),
    base = "1.2.3." + year;
  const meta = Buffer.concat([
    tag(2, 1, "OB", number(256)),
    tag(2, 2, "UI", sop),
    tag(2, 3, "UI", base + ".1.1"),
    tag(2, 16, "UI", "1.2.840.10008.1.2.1"),
    tag(2, 18, "UI", "1.2.3.4"),
  ]);
  const z = repeat ? [4, 0, 4] : [4, 0, 2];
  const pixels = Buffer.alloc(3 * 32 * 32 * 2);
  for (let i = 0; i < 3; i++) {
    if (us) {
      for (let k = i * 2048; k < (i + 1) * 2048; k += 4)
        pixels.set([10 + 80 * i, 10 + 80 * i, 128, 128], k);
    } else pixels.fill(number(100 + z[i] * 125), i * 2048, (i + 1) * 2048);
  }
  const buffer = Buffer.concat([
    Buffer.alloc(128),
    Buffer.from("DICM"),
    tag(2, 0, "UL", number(meta.length, 4)),
    meta,
    tag(8, 22, "UI", sop),
    tag(8, 24, "UI", base + ".1.1"),
    tag(8, 32, "DA", year + "0203"),
    tag(8, 96, "CS", kind),
    tag(16, 32, "LO", patient),
    ...(us
      ? [
          tag(24, 0x1063, "DS", "50"),
          seq(
            24,
            0x6011,
            Buffer.concat([
              tag(24, 0x6012, "US", number(1)),
              ...[0, 0, 31, 31].map((v, i) =>
                tag(24, 0x6018 + 2 * i, "UL", number(v, 4)),
              ),
              tag(24, 0x6024, "US", number(3)),
              tag(24, 0x6026, "US", number(3)),
              tag(24, 0x602c, "FD", fd(0.05)),
              tag(24, 0x602e, "FD", fd(-0.05)),
            ]),
          ),
        ]
      : [tag(24, 0x81, "DS", "85")]),
    tag(32, 13, "UI", base),
    tag(32, 14, "UI", base + ".1"),
    tag(40, 2, "US", number(us ? 3 : 1)),
    tag(40, 4, "CS", us ? "YBR_FULL_422" : "MONOCHROME2"),
    ...(us ? [tag(40, 6, "US", number(0))] : []),
    tag(40, 8, "IS", "3"),
    tag(40, 16, "US", number(32)),
    tag(40, 17, "US", number(32)),
    ...(us ? [8, 8, 7, 0] : [16, 16, 15, 0]).map((v, i) =>
      tag(40, 256 + i, "US", number(v)),
    ),
    tag(40, 4176, "DS", "400"),
    tag(40, 4177, "DS", "800"),
    ...(us
      ? []
      : [
          seq(
            0x5200,
            0x9229,
            Buffer.concat([
              seq(32, 0x9116, tag(32, 0x37, "DS", "1\\0\\0\\0\\1\\0")),
              seq(40, 0x9110, tag(40, 0x30, "DS", "1\\1")),
            ]),
          ),
          seq(
            0x5200,
            0x9230,
            ...z.map((v) => seq(32, 0x9113, tag(32, 0x32, "DS", "0\\0\\" + v))),
          ),
        ]),
    tag(0x7fe0, 16, us ? "OB" : "OW", pixels),
  ]);
  return { name: kind + year + ".dcm", mimeType: "application/dicom", buffer };
}
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function draw(page: Page, label: string) {
  const canvas = page.getByLabel(label + " 영역 편집");
  await canvas.locator("..").locator("canvas[data-rendered]").waitFor();
  await canvas.scrollIntoViewIfNeeded();
  const r = (await canvas.boundingBox())!;
  await page.mouse.move(r.x + 0.25 * r.width, r.y + 0.4 * r.height);
  await page.mouse.down();
  await page.mouse.move(r.x + 0.42 * r.width, r.y + 0.65 * r.height, {
    steps: 6,
  });
  await page.mouse.up();
}
async function red(page: Page) {
  return page
    .getByLabel("AX 영상")
    .evaluate(
      (el) =>
        (el as HTMLCanvasElement).getContext("2d")!.getImageData(10, 10, 1, 1)
          .data[0],
    );
}
test("enhanced MR sorts physical positions and excludes repeated phases from 3D", async ({
  page,
}) => {
  await page.goto("/#imaging");
  const files = page.getByLabel("DICOM 파일");
  await files.setInputFiles(image("MR"));
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  await expect(button(page, "3D")).toBeEnabled();
  await expect.poll(() => red(page)).toBe(112);
  await page.getByTitle("다음 프레임").click();
  await expect.poll(() => red(page)).toBe(191);
  await files.setInputFiles(image("MR", 2025, "TEST", true));
  await expect(button(page, "3D")).toBeDisabled();
  await expect.poll(() => red(page)).toBe(32);
});
test("ultrasound color cine preserves frame order, timing and full-region calibration", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page.getByLabel("DICOM 파일").setInputFiles(image("US"));
  await expect(page.getByLabel("재생 속도")).toHaveValue("20");
  await expect(button(page, "3D")).toBeDisabled();
  await expect(page.locator(".iv aside")).toContainText("0.5 × 0.5 mm");
  await expect.poll(() => red(page)).toBe(90);
  await page.getByTitle("다음 프레임").click();
  await expect.poll(() => red(page)).toBe(170);
  await button(page, "병변 검토").click();
  await expect(page.locator(".rv-strip button")).toHaveCount(3);
  await draw(page, "기준 검사");
  await expect(page.locator(".rv aside")).toContainText("mm²");
  await expect(page.locator(".rv aside")).toContainText("프레임 범위");
});
test("adding a comparison preserves findings and excludes a different subject", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page.getByLabel("DICOM 파일").setInputFiles(image("MR"));
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  await button(page, "병변 검토").click();
  await draw(page, "기준 검사");
  await page
    .getByLabel("비교 검사 파일")
    .setInputFiles(image("MR", 2024, "OTHER"));
  await expect(
    page.getByLabel("비교 검사", { exact: true }).locator("option"),
  ).toHaveCount(1);
  await expect(page.locator(".rv-message")).toContainText("환자 식별");
  await page.getByLabel("비교 검사 파일").setInputFiles(image("MR", 2025));
  await expect(page.locator(".rv-pane")).toHaveCount(2);
  await expect(page.locator(".rv-pane").nth(1)).toContainText("2025-02-03");
  await expect(page.locator(".rv-item").first()).toContainText("관심 영역 1");
  await expect(page.locator("body")).not.toContainText("OTHER");
});
test("paired ROI editing, heatmap, profile, mesh and exact-session restoration", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#imaging");
  await button(page, "병변 검토").click();
  await page.getByLabel("비교 검사", { exact: true }).selectOption("1");
  for (const label of ["기준 검사", "비교 검사"]) {
    await button(page, "타원").click();
    await draw(page, label);
    await page.getByLabel("표시 시작").press("ArrowLeft");
    await page.getByLabel("표시 끝").press("ArrowRight");
  }
  await button(page, "두 표시를 같은 부위로 연결").click();
  await expect(page.locator(".rv aside")).toContainText("추적 이력");
  await button(page, "현재 위치 연동").click();
  await page.getByTitle("기준 검사 다음").click();
  await expect(page.getByLabel("비교 검사 위치")).toHaveValue("82");
  await page.getByLabel("표시 이름").fill("추적 A");
  await page.getByLabel("표시 이름").press("Enter");
  await button(page, "평균 편차").click();
  await expect(page.locator(".rv-image canvas").nth(1)).toHaveAttribute(
    "data-rendered",
    /"mode":"deviation"/,
  );
  await expect(page.locator(".rv-strip button")).toHaveCount(14);
  await expect(page.locator(".rv-plot")).toHaveCount(2);
  await expect(page.locator(".rv-plot button")).toHaveCount(6);
  await page.locator(".rv-plot").last().locator("button").nth(1).click();
  await expect(page.getByLabel("기준 검사 위치")).toHaveValue("81");
  await button(page, "영역 3D 보기").click();
  await expect(page.getByLabel("관심 영역 3D")).toHaveAttribute("width", "256");
  const download = page.waitForEvent("download");
  await page.getByTitle("표시 JSON 저장").click();
  const path = await (await download).path();
  await page.getByTitle("표시 삭제").click();
  await page.getByTitle("편집 취소").click();
  await expect(page.locator(".rv-item").first()).toContainText("추적 A");
  await page.getByTitle("다시 실행").click();
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("표시 파일").setInputFiles(path);
  await expect(page.locator(".rv-message")).toContainText("2개 표시");
  await button(page, "뷰어").click();
  await expect(page.locator(".iv-image [data-finding]")).toHaveCount(1);
});

test("mobile review edits an outline, rejects a mismatched restore and keeps the drawing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#imaging");
  await button(page, "병변 검토").click();
  await button(page, "사각형").click();
  await draw(page, "기준 검사");
  const shape = page.locator(".rv-image [data-finding] rect");
  await expect(shape).toHaveCount(1);
  const x = await shape.getAttribute("x");
  const width = Number(await shape.getAttribute("width"));
  const handle = page.locator('.rv-image [data-grip="1"]');
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 26, box.y + 19, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number(await shape.getAttribute("width")))
    .toBeGreaterThan(width);
  await expect(shape).toHaveAttribute("x", x!);
  const input = page.getByLabel("표시 파일");
  await input.setInputFiles({
    name: "wrong.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "openhealth-roi-v1",
        findings: [{ reference: "unknown" }],
      }),
    ),
  });
  await expect(page.locator(".rv-message")).toContainText("일치하는 검사");
  await expect(shape).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
