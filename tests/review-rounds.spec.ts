import { expect, test } from "@playwright/test";

test("switching series reuses thumbnails only inside the current study", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    const metrics = window as Window & { previews?: number };
    metrics.previews = 0;
    Worker.prototype.postMessage = function (
      message,
      transfer?: StructuredSerializeOptions | Transferable[],
    ) {
      if (message?.cmd?.op === "review" && message.cmd.size === 128)
        metrics.previews!++;
      Reflect.apply(post, this, [message, transfer]);
    };
  });
  const previews = () =>
    page.evaluate(() => (window as Window & { previews?: number }).previews);
  const ready = () =>
    expect
      .poll(() =>
        page
          .locator(".ws-rail canvas")
          .evaluateAll(
            (nodes) =>
              nodes.filter((n) => (n as HTMLCanvasElement).width === 128)
                .length,
          ),
      )
      .toBe(2);
  await page.goto("/#imaging");
  await ready();
  expect(await previews()).toBe(2);
  const series = page.getByLabel("시리즈", { exact: true });
  for (const id of ["1", "0"]) {
    await series.selectOption(id);
    await expect(series).toHaveValue(id);
    await ready();
  }
  expect(await previews()).toBe(2);
  await page.getByRole("button", { name: "합성 CT", exact: true }).click();
  await expect.poll(previews).toBe(4);
  await ready();
});

test("an interrupted outline cannot be committed on a different frame", async ({
  page,
}) => {
  await page.goto("/#imaging");
  await page.getByRole("button", { name: "병변 검토", exact: true }).click();
  const svg = page.getByLabel("기준 검사 영역 편집");
  const draft = page.locator('[data-finding="draft"]');
  for (const reason of ["lost", "seek"]) {
    await page.locator(".rv-image canvas[data-rendered]").first().waitFor();
    const r = (await svg.boundingBox())!;
    await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.55, r.y + r.height * 0.58, {
      steps: 5,
    });
    await expect(draft.first()).toBeVisible();
    if (reason === "seek")
      await page
        .getByTitle("기준 검사 다음")
        .evaluate((el) => (el as HTMLButtonElement).click());
    else
      await svg.evaluate((el) =>
        el.dispatchEvent(
          new PointerEvent("lostpointercapture", {
            bubbles: true,
            pointerId: 1,
            isPrimary: true,
          }),
        ),
      );
    await expect(draft).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator(".rv-item")).toHaveCount(0);
  }
});
test("camera quality and saved angles survive series changes and trigger a settled render", async ({
  page,
}) => {
  await page.goto("/#imaging");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByLabel("3D 해상도").selectOption("256");
  await btn("앞").click();
  await btn("시점 저장").click();
  await expect(btn("시점 저장")).toBeDisabled();
  await btn("우").click();
  await page.getByLabel("시리즈", { exact: true }).selectOption("1");
  await expect(page.getByLabel("3D 해상도")).toHaveValue("512");
  await page.getByLabel("시리즈", { exact: true }).selectOption("0");
  await page.getByRole("button", { name: /저장한 시점 1/ }).click();
  await expect(btn("앞")).toHaveAttribute("aria-pressed", "true");
  const canvas = page.getByLabel("3D 영상");
  await expect(canvas).toHaveAttribute("data-rendered", /"size":256/);
  await expect(canvas).toHaveAttribute("width", "256");
  await page.getByLabel("시점 삭제 1").click();
  await expect(page.getByRole("button", { name: /저장한 시점 1/ })).toHaveCount(
    0,
  );
});
