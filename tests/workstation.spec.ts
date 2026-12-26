import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { number as n, tag } from "./dicom";

function endoscopy(video = false) {
  const sop = "1.2.840.10008.5.1.4.1.1.77.1.1" + (video ? ".1" : "");
  const uid = video ? "1.7.3.8.2.1" : "1.7.3.8.1.1";
  const meta = Buffer.concat([
    tag(2, 1, "OB", n(256)),
    tag(2, 2, "UI", sop),
    tag(2, 3, "UI", uid),
    tag(2, 16, "UI", video ? "1.2.840.10008.1.2.4.102" : "1.2.840.10008.1.2.1"),
    tag(2, 18, "UI", "1.7.3.8"),
  ]);
  const data = video
    ? readFileSync("tests/fixtures/synthetic-cine.mp4")
    : Buffer.alloc(96 * 64 * 3 * 4);
  if (!video)
    for (let i = 0; i < 4; i++)
      data.fill(
        Buffer.from([160, 64 + i * 10, 20]),
        i * 96 * 64 * 3,
        (i + 1) * 96 * 64 * 3,
      );
  const pixels = video
    ? Buffer.concat([
        n(0x7fe0),
        n(16),
        Buffer.from("OB"),
        n(0),
        n(0xffffffff, 4),
        n(0xfffe),
        n(0xe000),
        n(0, 4),
        n(0xfffe),
        n(0xe000),
        n(data.length + (data.length % 2), 4),
        data,
        Buffer.alloc(data.length % 2),
        n(0xfffe),
        n(0xe0dd),
        n(0, 4),
      ])
    : tag(0x7fe0, 16, "OB", data);
  const buffer = Buffer.concat([
    Buffer.alloc(128),
    Buffer.from("DICM"),
    tag(2, 0, "UL", n(meta.length, 4)),
    meta,
    tag(8, 22, "UI", sop),
    tag(8, 24, "UI", uid),
    tag(8, 96, "CS", "ES"),
    tag(16, 32, "LO", "TEST"),
    ...(!video
      ? [
          tag(8, 0x2142, "IS", "2"),
          tag(8, 0x2143, "IS", "3"),
          tag(24, 0x1065, "DS", "0\\100\\250\\150"),
        ]
      : []),
    tag(32, 13, "UI", "1.7.3.8"),
    tag(32, 14, "UI", video ? "1.7.3.8.2" : "1.7.3.8.1"),
    tag(40, 2, "US", n(3)),
    tag(40, 4, "CS", video ? "YBR_PARTIAL_420" : "RGB"),
    tag(40, 6, "US", n(0)),
    tag(40, 8, "IS", video ? "8" : "4"),
    tag(40, 16, "US", n(64)),
    tag(40, 17, "US", n(96)),
    ...[8, 8, 7, 0].map((v, i) => tag(40, 256 + i, "US", n(v))),
    pixels,
  ]);
  return { name: uid + ".dcm", mimeType: "application/dicom", buffer };
}
const label = (p: Page, name: string) => p.getByLabel(name, { exact: true });
test("ES color, true frame times, trim range and per-series state survive switching or failed import", async ({
  page: p,
}) => {
  await p.goto("/#imaging");
  await label(p, "DICOM 파일").setInputFiles([endoscopy(), endoscopy(true)]);
  await expect(p.locator(".iv-modality")).toContainText("내시경");
  await expect(p.locator(".ws-bookmarks time")).toHaveText("0.35 s");
  await expect(p.getByText("시작 2", { exact: true })).toBeVisible();
  const pixel = () =>
    label(p, "AX 영상").evaluate((el) =>
      Array.from(
        (el as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
          .data,
      ),
    );
  await expect.poll(pixel).toEqual([160, 84, 20, 255]);
  await p.getByText("흑백 보기").click();
  await expect.poll(pixel).toEqual([99, 99, 99, 255]);
  await p.getByTitle("연속 재생").click();
  await expect(label(p, "원본 단면 위치")).toHaveValue("2");
  await p.getByTitle("일시 정지").click();
  await label(p, "원본 단면 위치").press("Home");
  await p.getByTitle("다음 프레임").click();
  await p.getByTitle("프레임 북마크").click();
  await label(p, "시리즈").selectOption("1");
  await expect(label(p, "DICOM 동영상")).toHaveJSProperty("readyState", 4);
  await p.getByText("위치 저장").click();
  await expect(p.locator(".iv-note")).toHaveCount(1);
  const wait = p.waitForEvent("download");
  await p.getByText("프레임 PNG").click();
  expect((await wait).suggestedFilename()).toContain(".png");
  await label(p, "동영상 재생 속도").selectOption("1.5");
  // Change series in the same task as a seek, before the next timeupdate tick.
  await p.evaluate(() => {
    const el = document.querySelector("video")!;
    el.currentTime = 0.4;
    const select = document.querySelector<HTMLSelectElement>(
      'select[aria-label="시리즈"]',
    )!;
    select.value = "0";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await label(p, "시리즈").selectOption("0");
  await expect(label(p, "원본 단면 위치")).toHaveValue("2");
  await expect(label(p, "채도")).toHaveValue("0");
  await label(p, "시리즈").selectOption("1");
  await expect(p.locator(".iv-note")).toHaveCount(1);
  await expect
    .poll(() =>
      label(p, "DICOM 동영상").evaluate(
        (el) => (el as HTMLVideoElement).currentTime,
      ),
    )
    .toBeCloseTo(0.4, 1);
  await expect(label(p, "DICOM 동영상")).toHaveJSProperty("playbackRate", 1.5);
  await label(p, "시리즈").selectOption("0");
  await label(p, "DICOM 파일").setInputFiles({
    name: "unreadable.dcm",
    mimeType: "application/dicom",
    buffer: Buffer.alloc(50),
  });
  await expect(p.getByRole("alert")).toBeVisible();
  await expect(label(p, "북마크 2")).toBeVisible();
  await expect(label(p, "원본 단면 위치")).toHaveValue("2");
});
test("atlas merges multi-material nodes, deselects hidden parts and keeps presets consistent", async ({
  page: p,
}) => {
  await p.goto("/#anatomy");
  await p.getByText("Muscle", { exact: true }).click();
  await label(p, "구조 검색").fill("long head of biceps brachii.l");
  const row = p.locator(".atlas-row");
  await expect(row).toHaveCount(1, { timeout: 18000 });
  await row.locator("button").first().click();
  await expect(p.locator(".atlas-info")).toContainText("Tendon");
  await label(p, "근육 불투명도").press("Home");
  await expect(row).toHaveCount(1);
  await expect(p.locator(".atlas-info")).toContainText("힘줄");
  await row.locator("button").last().click();
  await expect(p.locator(".atlas-info")).toContainText("근골격계");
  await row.locator("button").first().click();
  await p.getByText("단독 보기").click();
  await label(p, "힘줄·인대 등 불투명도").press("Home");
  await expect(p.getByText("단독 보기")).toHaveCount(0);
  await p.getByText("Skeleton", { exact: true }).click();
  await expect(label(p, "구조 검색")).toHaveValue("");
  await expect(p.locator(".atlas-info")).toContainText("개 구조");
});

test("bone picking reads an opaque fragment and survives WebGL context restoration", async ({
  page: p,
}) => {
  test.setTimeout(60000);
  await p.goto("/#anatomy");
  await p.getByText("Skeleton", { exact: true }).click();
  await expect(p.locator(".atlas-row").first()).toBeVisible({ timeout: 20000 });
  const canvas = label(p, "근골격 3D 모델");
  const locate = () =>
    canvas.evaluate((el) => {
      const c = el as HTMLCanvasElement,
        gl = c.getContext("webgl2")!;
      const r = c.getBoundingClientRect(),
        w = c.width,
        h = c.height;
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      for (let y = Math.floor(h * 0.95); y > h * 0.5; y -= 2)
        for (let x = Math.floor(w * 0.4); x < w * 0.6; x += 2) {
          const k = 4 * (y * w + x);
          if (
            data[k + 3] === 255 &&
            data[k + 7] === 255 &&
            data[k - 1] === 255 &&
            data[k] > 40
          )
            return [
              r.left + ((x + 0.5) * r.width) / w,
              r.top + ((h - y - 0.5) * r.height) / h,
            ];
        }
      return [];
    });
  await expect
    .poll(async () => (await locate()).length, { timeout: 15000 })
    .toBe(2);
  const [x, y] = await locate();
  await p.mouse.click(x, y);
  await expect(p.locator(".atlas-info strong")).not.toHaveText("근골격계");
  const bone = await p.locator(".atlas-info strong").innerText();
  await p.mouse.click(x, y, { button: "right" });
  await expect(p.locator(".atlas-info strong")).toHaveText(bone);
  const supported = await canvas.evaluate((el) => {
    const ext = (el as HTMLCanvasElement)
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context");
    if (!ext) return false;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 300);
    return true;
  });
  if (supported) {
    await expect(p.locator(".atlas-row").first()).toBeVisible({
      timeout: 20000,
    });
    await expect
      .poll(async () => (await locate()).length, { timeout: 20000 })
      .toBe(2);
    await expect(p.locator(".atlas-info strong")).toHaveText(bone);
  }
});
