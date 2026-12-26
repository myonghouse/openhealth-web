import { test, expect, type Locator, type Page } from "@playwright/test";
import { number, tag } from "./dicom";

function table(e: number, first: number, values: number[]) {
  const item = Buffer.concat([
    tag(
      40,
      0x3002,
      "US",
      Buffer.concat([number(values.length), number(first), number(8)]),
    ),
    tag(40, 0x3006, "OW", Buffer.from(values)),
  ]);
  return tag(
    40,
    e,
    "SQ",
    Buffer.concat([
      number(0xfffe),
      number(0xe000),
      number(item.length, 4),
      item,
    ]),
  );
}

function instance(
  kind: "CT" | "PT" | "DX" | "MR",
  z: number,
  id: number,
  frame = "1",
  patient = "SYNTHETIC",
  component = "MAGNITUDE",
  lut = false,
) {
  const base = "1.2.3.777." + id;
  const sop =
    "1.2.840.10008.5.1.4.1.1." +
    { CT: "2", PT: "128", DX: "1.1", MR: "4" }[kind];
  const uid = base + "." + z + "." + (component === "PHASE" ? 2 : 1);
  const meta = Buffer.concat([
    tag(2, 1, "OB", number(256)),
    tag(2, 2, "UI", sop),
    tag(2, 3, "UI", uid),
    tag(2, 16, "UI", "1.2.840.10008.1.2.1"),
    tag(2, 18, "UI", "1.2.3.4"),
  ]);
  const dx = kind === "DX",
    pt = kind === "PT",
    mr = kind === "MR";
  const image = Buffer.alloc(32 * 32 * 2);
  for (let i = 0; i < 1024; i++)
    image.writeUInt16LE(
      dx
        ? i < 128
          ? 4095
          : (i % 32) * 10
        : pt
          ? (z + 1) * 10
          : mr
            ? (z + 1) * 100
            : 150,
      i * 2,
    );
  const buffer = Buffer.concat([
    Buffer.alloc(128),
    Buffer.from("DICM"),
    tag(2, 0, "UL", number(meta.length, 4)),
    meta,
    ...(component === "SCOUT"
      ? [tag(8, 8, "CS", "ORIGINAL\\PRIMARY\\LOCALIZER")]
      : []),
    tag(8, 22, "UI", sop),
    tag(8, 24, "UI", uid),
    tag(8, 96, "CS", kind),
    ...(mr ? [tag(8, 0x9208, "CS", component)] : []),
    tag(16, 32, "LO", patient),
    ...(dx
      ? [tag(24, 0x1164, "DS", "0.20\\0.10"), tag(24, 0x5101, "CS", "PA")]
      : []),
    ...(mr ? [tag(24, 0x25, "CS", "Y")] : []),
    tag(32, 13, "UI", "1.2.3.777"),
    tag(32, 14, "UI", base),
    tag(32, 19, "IS", String(z + 1)),
    tag(32, 50, "DS", "0\\0\\" + (pt ? 2 * z : z)),
    tag(32, 55, "DS", "1\\0\\0\\0\\1\\0"),
    tag(32, 82, "UI", "1.2.3.4." + frame),
    ...(dx ? [tag(32, 98, "CS", "R")] : []),
    tag(40, 2, "US", number(1)),
    tag(40, 4, "CS", dx ? "MONOCHROME1" : "MONOCHROME2"),
    tag(40, 16, "US", number(32)),
    tag(40, 17, "US", number(32)),
    ...(dx ? [] : [tag(40, 48, "DS", "1\\1")]),
    ...[16, 12, 11, 0].map((v, i) => tag(40, 256 + i, "US", number(v))),
    ...(dx ? [tag(40, 288, "US", number(4095))] : []),
    ...(lut
      ? [table(0x3000, 100, [0, 1, 2, 3]), table(0x3010, 0, [30, 60, 120, 220])]
      : [
          tag(40, 0x1050, "DS", pt ? "0.15" : dx ? "155\\100" : "200"),
          tag(40, 0x1051, "DS", pt ? "0.30" : dx ? "310\\200" : "400"),
          tag(40, 0x1052, "DS", "0"),
          tag(40, 0x1053, "DS", pt ? "0.01" : "1"),
        ]),
    ...(pt ? [tag(0x54, 0x1001, "CS", "BQML")] : []),
    tag(0x7fe0, 16, "OW", image),
  ]);
  return { name: uid + ".dcm", mimeType: "application/dicom", buffer };
}

const load = async (p: Page, files: ReturnType<typeof instance>[]) => {
  await p.goto("/#imaging");
  await p.getByLabel("DICOM 파일").setInputFiles(files);
};
const rgb = (l: Locator, x = 10, y = 10) =>
  l.evaluate(
    (el, [x, y]) =>
      Array.from(
        (el as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1)
          .data,
      ).slice(0, 3),
    [x, y],
  );
const by = (p: Page, name: string) => p.getByLabel(name, { exact: true });
test("DX distinguishes detector pitch, preserves MONOCHROME1 and excludes padding from auto-window", async ({
  page: p,
}) => {
  await load(p, [instance("DX", 0, 1)]);
  await expect(p.locator(".iv-modality")).toContainText("PA · R · MONOCHROME1");
  await expect(p.locator(".iv-modality")).toContainText("거리 단위 px");
  await expect.poll(() => rgb(by(p, "AX 영상"))).toEqual([172, 172, 172]);
  await by(p, "윈도우 프리셋").selectOption("1");
  await expect(by(p, "폭 WW")).toHaveValue("200");
  await p.getByText("자동 창 1–99%").click();
  await expect(by(p, "폭 WW")).toHaveValue("310");
  await by(p, "표시 곡선").selectOption("SIGMOID");
  await by(p, "윤곽 강조").press("ArrowRight");
  await expect(by(p, "AX 영상")).toHaveAttribute(
    "data-rendered",
    /"sharpen":0.1/,
  );
});
test("PET/CT filters patient and spatial references, resamples between slices and preserves BQML", async ({
  page: p,
}) => {
  const slices = (id: number, frame = "1", patient?: string) =>
    [0, 1].map((z) => instance("PT", z, id, frame, patient));
  await load(p, [
    ...[0, 1, 2].map((z) => instance("CT", z, 1)),
    ...slices(2),
    ...slices(3, "2"),
    ...slices(4, "1", "OTHER"),
  ]);
  const select = by(p, "PET/CT 융합");
  await expect(select.locator("option")).toHaveCount(2);
  await select.selectOption("1");
  await expect(p.locator(".iv-hot-values")).toContainText("Bq/mL");
  const ax = by(p, "AX 영상");
  await expect(ax).toHaveAttribute("data-rendered", /"peer":1/);
  const [r, g, b] = await rgb(ax);
  expect(r).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(b);
  await p.getByTitle("픽셀 값", { exact: true }).click();
  const box = (await ax.boundingBox())!;
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(p.locator(".iv-note")).toContainText("0.15 Bq/mL");
  await by(p, "시리즈").selectOption("1");
  await expect(by(p, "폭 WW")).toHaveValue("0.3");
  await expect.poll(() => rgb(by(p, "AX 영상"))).toEqual([170, 170, 170]);
  await p.getByText("PET 열 색상").click();
  await expect.poll(() => rgb(by(p, "AX 영상"))).toEqual([255, 255, 0]);
});
test("MR groups phase separately and cycles exact slab projections", async ({
  page: p,
}) => {
  await load(
    p,
    ["MAGNITUDE", "PHASE"].flatMap((component) =>
      [0, 1, 2].map((z) => instance("MR", z, 1, "1", "SYNTHETIC", component)),
    ),
  );
  await expect(by(p, "시리즈").locator("option")).toHaveCount(2);
  await expect(by(p, "MR 차감")).toBeDisabled();
  await expect(by(p, "시리즈").locator("option").first()).toContainText("MRA");
  for (const [mode, intensity] of [
    ["max", 192],
    ["min", 64],
    ["mean", 128],
  ] as const) {
    await by(p, "연속 단면 투영").selectOption(mode);
    await expect
      .poll(() => rgb(by(p, "AX 영상")))
      .toEqual([intensity, intensity, intensity]);
  }
  await expect(p.getByTitle("픽셀 값", { exact: true })).toBeDisabled();
  await p.getByText("MRA 회전 MIP").click();
  await expect(by(p, "MIP 영상")).toHaveAttribute(
    "data-rendered",
    /"plane":"mip"/,
  );
});
test("same synthetic PET/CT and MR as the Swift bridge", async ({
  page: p,
}) => {
  await p.goto("/#imaging");
  await p.getByText("다중 검사 예제").click();
  await by(p, "PET/CT 융합").selectOption("1");
  await expect(by(p, "AX 영상")).toHaveAttribute("data-rendered", /"peer":1/);
  const [r, , b] = await rgb(by(p, "AX 영상"), 67, 104);
  expect(r).toBeGreaterThan(b);
  await by(p, "시리즈").selectOption("3");
  await by(p, "MR 차감").selectOption("4");
  await expect(by(p, "AX 영상")).toHaveAttribute("data-rendered", /"peer":4/);
  expect(await rgb(by(p, "AX 영상"), 40, 80)).toEqual([0, 0, 0]);
  expect((await rgb(by(p, "AX 영상"), 80, 80))[0]).toBeGreaterThan(180);
});

test("embedded modality and VOI LUTs clip endpoints and preserve polarity", async ({
  page: p,
}) => {
  await load(p, [instance("DX", 0, 1, "1", "SYNTHETIC", "MAGNITUDE", true)]);
  await expect(by(p, "표시 곡선").locator("option[value=TABLE]")).toHaveCount(
    1,
  );
  const ax = by(p, "AX 영상");
  await expect.poll(() => rgb(ax, 10, 10)).toEqual([225, 225, 225]);
  expect(await rgb(ax, 11, 10)).toEqual([35, 35, 35]);
  await p.getByText("자동 창 1–99%").click();
  await expect(by(p, "폭 WW")).toHaveValue("3");
  await by(p, "표시 곡선").selectOption("LINEAR");
  await expect.poll(() => rgb(ax, 10, 10)).toEqual([255, 255, 255]);
  await by(p, "표시 곡선").selectOption("TABLE");
  await expect.poll(() => rgb(ax, 11, 10)).toEqual([35, 35, 35]);
});

test("CT localizer never becomes a calibrated volume, and the series rail restores prior viewing state", async ({
  page: p,
}) => {
  await load(p, [
    ...[0, 1, 2].map((z) => instance("CT", z, 1)),
    ...[0, 1].map((z) => instance("CT", z, 2, "1", "SYNTHETIC", "SCOUT")),
  ]);
  await expect(
    p.getByRole("button", { name: "검사 2 Localizer" }),
  ).toBeVisible();
  await p.getByTitle("다음 프레임").click();
  await by(p, "윈도우 프리셋").selectOption({ label: "폐" });
  await p.getByRole("button", { name: "검사 2 Localizer" }).click();
  await expect(
    p.getByRole("button", { name: "CT 3D", exact: true }),
  ).toBeDisabled();
  await expect(p.locator(".iv-modality")).not.toContainText("HU");
  await p.getByRole("button", { name: "검사 1 CT" }).click();
  await expect(by(p, "원본 단면 위치")).toHaveValue("3");
  await expect(by(p, "폭 WW")).toHaveValue("1500");
});
