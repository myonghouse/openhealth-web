import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dicom } from "./fixtures/dicom";
import {
  readRequest,
  writeResult,
  readResult,
} from "../packages/imaging/src/analysis";
async function open(page: Page) {
  await page.goto("/#imaging");
  await page
    .getByLabel("DICOM 파일")
    .setInputFiles([dicom(3), dicom(1), dicom(2)]);
  await expect(page.getByLabel("원본 단면 위치")).toHaveAttribute("max", "3");
  await page.getByText("폐 · 간 · 결절 후보").click();
}
async function download(page: Page, name: string) {
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name }).click();
  const file = await ready;
  expect(file.suggestedFilename()).toMatch(
    /^openhealth-(request|result)\.ohai$/,
  );
  return readFileSync(await file.path());
}
const upload = (page: Page, bytes: Uint8Array) =>
  page.getByLabel("AI 결과 가져오기").setInputFiles({
    name: "result.ohai",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(bytes),
  });
test("OHAI exports ordered HU and round trips a packed result through WASM, MPR and 3D", async ({
  page,
}) => {
  const posted: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "GET") posted.push(req.method());
  });
  await open(page);
  await page.getByLabel("분석 종류").selectOption("nodule");
  const request = await download(page, "AI 요청 내보내기");
  expect(request.includes("PRIVATE^FIXTURE")).toBe(false);
  expect(request.includes("1.2.3.4.")).toBe(false);
  const { plan, hu } = await readRequest(request);
  expect(plan.dims).toEqual([32, 32, 3]);
  expect(plan.kind).toBe("nodule");
  expect(hu.getFloat32(0, true)).toBe(-900);
  expect(hu.getFloat32(31 * 4, true)).toBe(100);
  expect(hu.getFloat32((2048 + 31) * 4, true)).toBe(300);
  const mask = new Uint8Array(3072);
  for (let y = 8; y < 24; y++)
    mask.fill(1, 1024 + 32 * y + 8, 1024 + 32 * y + 24);
  const file = await writeResult(plan, mask, [
    { position: [16, 16, 1], diameter: 10, score: 1.25 },
  ]);
  await upload(page, file);
  await expect(page.getByText(/분할 영역 256/)).toBeVisible();
  await expect(page.getByLabel("AX 영상")).toHaveAttribute(
    "data-rendered",
    /"segmented":true/,
  );
  const saved = await readResult(
    await download(page, "AI 결과 내보내기"),
    plan,
  );
  expect(saved.count).toBe(256);
  expect(saved.candidates[0].position).toEqual([16, 16, 1]);
  await page.getByRole("button", { name: "최대 분할 단면" }).click();
  await expect(page.getByLabel("원본 단면 위치")).toHaveValue("2");
  await page.getByRole("button", { name: "분할 3D 표면" }).click();
  await expect(page.getByLabel("STL 영상")).toHaveAttribute(
    "data-rendered",
    /"segmented":true/,
  );
  await page.getByRole("button", { name: "검토 표시", exact: true }).click();
  await expect(page.locator(".rv-item")).toHaveCount(1);
  expect(posted).toEqual([]);
});
test("unrelated, damaged or oversized AI files preserve the last valid overlay", async ({
  page,
}) => {
  await open(page);
  const req = await download(page, "AI 요청 내보내기");
  const { plan } = await readRequest(req);
  const mask = new Uint8Array(3072).fill(1);
  const good = await writeResult(plan, mask);
  await upload(page, good);
  const canvas = page.getByLabel("AX 영상");
  await expect(canvas).toHaveAttribute("data-rendered", /"segmented":true/);
  const key = await canvas.getAttribute("data-rendered");
  await upload(
    page,
    await writeResult({ ...plan, reference: "0".repeat(64) }, mask),
  );
  await expect(page.getByText(/현재 시리즈의 좌표/)).toBeVisible();
  for (const bad of [req, good.slice(0, -1), new Uint8Array(9 << 20)]) {
    await upload(page, bad);
    await expect(page.getByText(/AI 파일의 버전/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "AI 결과 내보내기" }),
    ).toBeEnabled();
    await expect(canvas).toHaveAttribute("data-rendered", key!);
  }
  await upload(page, await writeResult(plan, new Uint8Array(3072)));
  await expect(page.getByText(/영역 없음/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "최대 분할 단면" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "분할 3D 표면" })).toHaveCount(
    0,
  );
  await expect(canvas).toHaveAttribute("data-rendered", /"segmented":false/);
});

test("series retain separate results and clearing one releases only that mask", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page
    .getByLabel("DICOM 파일")
    .setInputFiles(
      [4, 5].flatMap((group) =>
        [1, 2, 3].map((n) => dicom(n, undefined, group)),
      ),
    );
  const series = page.getByLabel("시리즈", { exact: true });
  await expect(series.locator("option")).toHaveCount(2);
  const panel = page.getByText("폐 · 간 · 결절 후보");
  const openPanel = async () => {
    if (!(await page.getByLabel("AI 결과 가져오기").isVisible()))
      await panel.click();
  };
  for (let id = 0; id < 2; id++) {
    await series.selectOption(String(id));
    await openPanel();
    const { plan } = await readRequest(
      await download(page, "AI 요청 내보내기"),
    );
    await upload(
      page,
      await writeResult(plan, new Uint8Array(3072).fill(1, 0, 10 + id)),
    );
    await expect(
      page.getByText(new RegExp("분할 영역 " + (10 + id) + " voxels")),
    ).toBeVisible();
  }
  await series.selectOption("0");
  await openPanel();
  await expect(page.getByText(/분할 영역 10 voxels/)).toBeVisible();
  await expect(page.getByLabel("AX 영상")).toHaveAttribute(
    "data-rendered",
    /"segmented":true/,
  );
  await page.getByRole("button", { name: "분할 결과 지우기" }).click();
  await expect(
    page.getByRole("button", { name: "AI 결과 내보내기" }),
  ).toHaveCount(0);
  await series.selectOption("1");
  await openPanel();
  await expect(page.getByText(/분할 영역 11 voxels/)).toBeVisible();
  await expect(page.getByLabel("AX 영상")).toHaveAttribute(
    "data-rendered",
    /"segmented":true/,
  );
});

test("a late worker result cannot install a mask after switching series", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const metrics = window as Window & {
      resumeAnalysis?: () => void;
      commits?: number;
    };
    metrics.commits = 0;
    const post = Worker.prototype.postMessage;
    const guarded = new WeakSet<Worker>();
    Worker.prototype.postMessage = function (
      message,
      transfer?: StructuredSerializeOptions | Transferable[],
    ) {
      if (message.cmd?.op === "segment") metrics.commits!++;
      if (message.cmd?.op === "ai_import" && !guarded.has(this)) {
        guarded.add(this);
        const original = this.onmessage!;
        this.onmessage = (event: MessageEvent) => {
          if (event.data.id !== message.id || !event.data.result?.mask) {
            original.call(this, event);
            return;
          }
          this.onmessage = original;
          metrics.resumeAnalysis = () => original.call(this, event);
        };
      }
      Reflect.apply(post, this, [message, transfer]);
    };
  });
  await page.goto("/#imaging");
  await page
    .getByLabel("DICOM 파일")
    .setInputFiles(
      [4, 5].flatMap((group) =>
        [1, 2, 3].map((n) => dicom(n, undefined, group)),
      ),
    );
  const series = page.getByLabel("시리즈", { exact: true });
  await expect(series.locator("option")).toHaveCount(2);
  await page.getByText("폐 · 간 · 결절 후보").click();
  const { plan } = await readRequest(await download(page, "AI 요청 내보내기"));
  await upload(page, await writeResult(plan, new Uint8Array(3072).fill(1)));
  await page.waitForFunction(() => "resumeAnalysis" in window);
  expect(
    await page.evaluate(
      () => (window as Window & { commits?: number }).commits,
    ),
  ).toBe(0);
  await series.selectOption("1");
  await expect(series).toHaveValue("1");
  await page.evaluate(() =>
    (window as Window & { resumeAnalysis?: () => void }).resumeAnalysis!(),
  );
  await series.selectOption("0");
  await page.getByText("폐 · 간 · 결절 후보").click();
  await expect(
    page.getByRole("button", { name: "AI 결과 내보내기" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as Window & { commits?: number }).commits,
    ),
  ).toBe(0);
});
