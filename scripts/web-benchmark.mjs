// Run after a production build, with no authentication settings.
// All requests stay local. Only generated Patient data and the CT phantom are used.
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { strict as assert } from "node:assert";

const server = await preview({
  preview: {
    host: "127.0.0.1",
    port: 4294,
    strictPort: true,
    open: false,
    proxy: {},
  },
  logLevel: "error",
});
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.PW_CHANNEL,
    headless: true,
  });
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  const origin = "http://127.0.0.1:4294";
  const resource = {
    resourceType: "Patient",
    id: "benchmark",
    name: [{ text: "Synthetic Benchmark" }],
    extension: Array.from({ length: 600 }, (_, i) => ({
      url: "urn:synthetic:" + i,
      valueString: "A".repeat(32),
    })),
  };
  let requests = 0;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/fhir/Patient") {
      requests++;
      return route.fulfill({
        json: {
          resourceType: "Bundle",
          type: "searchset",
          total: 1,
          entry: [{ resource }],
        },
      });
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    window.axialRequests = 0;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.cmd?.op === "render" && message.cmd.plane === "axial")
        window.axialRequests++;
      return send.call(this, message, ...args);
    };
  });
  await page.goto(origin);
  await page.getByText("Synthetic Benchmark").first().waitFor();
  const typeBatch = () =>
    page.getByLabel("Search term").evaluate((input) => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set;
      const runs = [];
      // Force a distinct React input event for each character. Excludes paint and automation latency.
      for (let b = 0; b < 9; b++) {
        const start = performance.now();
        for (let n = 1; n <= 16; n++) {
          set.call(input, "x".repeat(n));
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        runs.push(performance.now() - start);
      }
      if (!document.querySelector('button[aria-label="Clear search"]'))
        throw Error("Input event did not reach React");
      return runs.slice(2).sort((a, b) => a - b)[3];
    });
  const summary = await typeBatch();
  await page.getByRole("tab", { name: "FHIR JSON" }).click();
  await page.locator(".json code").waitFor();
  const chars = await page
    .locator(".json code")
    .evaluate((c) => c.textContent.length);
  assert.ok(chars > 40000 && chars < 100000);
  const json = await typeBatch();
  assert.equal(requests, 1);
  await page.getByRole("link", { name: "Imaging" }).click();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const canvas = page.locator(".iv-grid canvas[data-rendered]").first();
  await canvas.waitFor();
  const count = () => page.evaluate(() => window.axialRequests);
  const threshold = page.getByLabel("Minimum", { exact: true });
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  const before = await count();
  for (let i = 0; i < 8; i++) {
    await threshold.press("ArrowRight");
    await settle();
    await canvas.waitFor();
  }
  const after = await count();
  await page.getByLabel("Highlight slices").check();
  await page.waitForFunction(() =>
    document
      .querySelector(".iv-grid canvas[data-rendered]")
      ?.dataset.rendered.includes('"mask":true'),
  );
  const state = JSON.parse(await canvas.getAttribute("data-rendered"));
  assert.equal(+(await threshold.inputValue()), state.threshold);
  assert.equal(await count(), after + 1);
  console.log(
    JSON.stringify({
      chars,
      requests,
      summaryMs: summary,
      jsonMs: json,
      unmaskedThresholdDraws: after - before,
      enableMaskDraws: 1,
    }),
  );
} finally {
  await browser?.close();
  await server.close();
}
