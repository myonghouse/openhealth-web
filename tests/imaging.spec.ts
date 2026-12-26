import { test, expect, type Locator } from "@playwright/test";

import { readFileSync } from "node:fs";
import { dicom } from "./fixtures/dicom";
async function fingerprint(c: Locator) {
  return c.evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const data = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) n += data[i];
    return n;
  });
}
test("synthetic CT renders, measures, rotates and exports locally", async ({
  page,
}) => {
  await page.goto("/#imaging");
  const ax = page.getByLabel("AX 영상"),
    vol = page.getByLabel("3D 영상");
  await expect.poll(() => fingerprint(vol)).toBeGreaterThan(0);
  const before = await fingerprint(vol);
  await page.getByRole("button", { name: "앞", exact: true }).click();
  await expect.poll(() => fingerprint(vol)).not.toEqual(before);
  await page.getByTitle("다음 프레임").click();
  await expect(page.getByLabel("원본 단면 위치")).toHaveValue("82");
  await page.getByLabel("윈도우 프리셋").selectOption({ label: "뼈" });
  await expect(page.getByLabel("폭 WW", { exact: true })).toHaveValue("1800");
  await page.getByTitle("거리", { exact: true }).click();
  await expect(ax).toHaveAttribute("data-rendered", /"width":1800/);
  const r = (await ax.boundingBox())!;
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.55, r.y + r.height * 0.5);
  await page.mouse.up();
  await expect(page.locator(".iv-note")).toContainText("84.0 mm");
  await page.getByTitle("주석 실행 취소").click();
  await expect(page.locator(".iv-note")).toHaveCount(0);
  await page.getByRole("button", { name: "MPR" }).click();
  await expect(page.locator("canvas[data-rendered]")).toHaveCount(4);
  await page.getByRole("button", { name: "MIP" }).click();
  await expect
    .poll(() => fingerprint(page.getByLabel("MIP 영상")))
    .toBeGreaterThan(0);
  await page.getByText("영역 통계").click();
  await expect(page.locator(".iv-stats")).toContainText("mL");
  await page.getByRole("button", { name: "메쉬", exact: true }).click();
  const mesh = page.getByLabel("STL 영상");
  await expect.poll(() => fingerprint(mesh)).toBeGreaterThan(0);
  const full = await fingerprint(mesh);
  await page.getByRole("button", { name: "X 절단" }).click();
  await expect.poll(() => fingerprint(mesh)).toBeLessThan(full);
  const smoothing = page.getByLabel("표면 평활화", { exact: true });
  await smoothing.press("ArrowRight");
  await expect(mesh).toHaveAttribute("data-rendered", /"smooth":1/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "STL", exact: true }).click();
  expect((await download).suggestedFilename()).toEqual("surface.stl");
});
test("DICOM Part 10 import orders slices, guards geometry and sends no files", async ({
  page,
}) => {
  const outgoing: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("/api/"))
      outgoing.push(r.method());
  });
  await page.goto("/#imaging");
  const input = page.getByLabel("DICOM 파일");
  await input.setInputFiles([dicom(4), dicom(2), dicom(3)]);
  await expect(page.getByLabel("원본 단면 위치")).toHaveValue("2");
  const ax = page.getByLabel("AX 영상");
  await expect(ax).toHaveAttribute("width", "32");
  await expect(page.getByRole("button", { name: "CT 3D" })).toBeEnabled();
  await expect(page.locator("body")).not.toContainText("PRIVATE");
  const sum = await fingerprint(ax);
  await page.getByTitle("다음 프레임").click();
  await expect.poll(() => fingerprint(ax)).toBeGreaterThan(sum);
  await input.setInputFiles([dicom(1), dicom(2), dicom(4)]);
  await expect(page.getByRole("button", { name: "CT 3D" })).toBeDisabled();
  await input.setInputFiles({
    name: "bad.dcm",
    mimeType: "application/dicom",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByRole("alert")).toContainText("DICOM");
  expect(outgoing).toEqual([]);
});
test("mobile viewer stays in the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#imaging");
  await expect(page.locator("canvas[data-rendered]")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "MPR" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

for (const codec of ["jls", "j2k"] as const)
  test("WASM decodes lossless " + codec, async ({ page }) => {
    await page.goto("/#imaging");
    await page.getByLabel("DICOM 파일").setInputFiles(dicom(1, codec));
    const canvas = page.getByLabel("AX 영상");
    await expect(canvas).toHaveAttribute("width", "32");
    const pixels = await canvas.evaluate((el) => {
      const ctx = (el as HTMLCanvasElement).getContext("2d")!;
      return [
        ctx.getImageData(4, 5, 1, 1).data[0],
        ctx.getImageData(25, 5, 1, 1).data[0],
      ];
    });
    expect(pixels).toEqual([140, 242]);
  });

test("PACS queries and retrieves a study, STOW only after explicit confirmation", async ({
  page,
}) => {
  let writes = 0;
  await page.route("**/dicom-web/**", async (r) => {
    const request = r.request(),
      url = new URL(request.url());
    if (request.method() === "POST") {
      writes++;
      expect(request.headers()["content-type"]).toContain("multipart/related");
      expect(request.postDataBuffer()!.includes(dicom(1).buffer)).toBeTruthy();
      return r.fulfill({ json: { "00081199": { Value: [{}] } } });
    }
    if (url.pathname.endsWith("studies"))
      return r.fulfill({
        json: [
          {
            "0020000D": { Value: ["1.2.3"] },
            "00080020": { Value: ["20260102"] },
          },
        ],
      });
    if (url.pathname.endsWith("series"))
      return r.fulfill({
        json: [
          {
            "0020000E": { Value: ["1.2.3.4"] },
            "00080060": { Value: ["CT"] },
            "00200011": { Value: [30] },
          },
        ],
      });
    if (url.pathname.endsWith("instances"))
      return r.fulfill({
        json: [1, 2, 3].map((i) => ({
          "00080018": { Value: ["1.2.3.4." + i] },
        })),
      });
    return r.fulfill({
      contentType: 'multipart/related; type="application/dicom"; boundary="OH"',
      body: Buffer.concat([
        Buffer.from("--OH\r\nContent-Type: application/dicom\r\n\r\n"),
        dicom(Number(url.pathname.slice(-1))).buffer,
        Buffer.from("\r\n--OH--\r\n"),
      ]),
    });
  });
  await page.goto("/#imaging");
  const pacs = page.getByRole("button", { name: "PACS", exact: true });
  await pacs.click();
  await page.getByText("검사 조회").click();
  await page.getByText(/20260102/).click();
  await page.getByText(/CT Series 30/).click();
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  expect(writes).toBe(0);
  await page.getByLabel("DICOM 파일").setInputFiles(dicom(1));
  await pacs.click();
  const send = page.getByText("원본 1개 저장");
  page.once("dialog", (dialog) => dialog.dismiss());
  await send.click();
  expect(writes).toBe(0);
  page.once("dialog", (dialog) => dialog.accept());
  await send.click();
  await expect(page.getByText(/PACS 저장 확인/)).toBeVisible();
  expect(writes).toBe(1);
});

test("local ONNX runtime maps a deterministic test tensor to a 3D overlay", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page
    .getByLabel("DICOM 파일")
    .setInputFiles([dicom(1), dicom(2), dicom(3)]);
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  await page.getByText("폐 · 간 · 결절 후보").click();
  await page.locator(".iv-model input").setInputFiles({
    name: "lungmask_r231.onnx",
    mimeType: "application/octet-stream",
    buffer: readFileSync("tests/fixtures/concat.onnx"),
  });
  await page.getByText("로컬 분석 실행").click();
  // Body crop contains the 16 foreground columns plus 5 padding columns, for 32 rows and 3 frames.
  await expect(page.getByText(/분할 영역 2,016/)).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByLabel("AX 영상")).toHaveAttribute(
    "data-rendered",
    /"segmented":true/,
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "AI 결과 내보내기" }).click();
  const path = await (await download).path();
  await page.getByLabel("분석 종류").selectOption("liver");
  await page.getByLabel("AI 결과 가져오기").setInputFiles(path);
  await expect(page.getByText("외부 분석 결과", { exact: true })).toBeVisible();
  await expect(page.getByLabel("분석 종류")).toHaveValue("lung");
  await expect(page.getByText(/분할 영역 2,016/)).toBeVisible();
});

test("3D atlas loads the GLB, separates bone and muscle and focuses a node", async ({
  page,
}) => {
  await page.goto("/#anatomy");
  await expect(page.locator(".atlas-row").first()).toBeVisible({
    timeout: 15000,
  });
  await page.getByText("Skeleton", { exact: true }).click();
  await expect(page.getByLabel("근육 불투명도")).toHaveValue("0");
  await page.getByText("Muscle", { exact: true }).click();
  await expect(page.getByLabel("골격 불투명도")).toHaveValue("0");
  await page.getByLabel("구조 검색").fill("biceps");
  await page.locator(".atlas-row button").first().click();
  await page.getByText("단독 보기").click();
  await expect(page.locator(".atlas-info")).toContainText(/biceps/i);
  await expect(page.locator(".atlas-scene canvas")).toBeVisible();
});

test("LiverMask and detector adapters validate tensor layouts without a medical model", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page
    .getByLabel("DICOM 파일")
    .setInputFiles([dicom(1), dicom(2), dicom(3)]);
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  await page.getByText("폐 · 간 · 결절 후보").click();
  const models = page.locator(".iv-model input");
  const graph = (name: string, file: string) => ({
    name,
    mimeType: "application/octet-stream",
    buffer: readFileSync("tests/fixtures/" + file + ".onnx"),
  });
  await page.getByLabel("분석 종류").selectOption("liver");
  await models
    .first()
    .setInputFiles(graph("livermask_parenchyma.onnx", "channels"));
  await page.getByText("로컬 분석 실행").click();
  await expect(page.getByText(/분할 영역 1,536/)).toBeVisible({
    timeout: 15000,
  });
  await page.getByLabel("분석 종류").selectOption("nodule");
  await models.first().setInputFiles(graph("lungmask_r231.onnx", "concat"));
  await models.last().setInputFiles(graph("dol_detector.onnx", "empty"));
  await page.getByText("로컬 분석 실행").click();
  await expect(page.getByText(/후보 0개/)).toBeVisible({ timeout: 15000 });
});
