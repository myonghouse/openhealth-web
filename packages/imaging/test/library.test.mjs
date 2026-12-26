import test from "node:test";
import assert from "node:assert/strict";
import {
  FrameRenderer,
  frameReady,
  ThumbnailCache,
  interval,
  orbit,
  sameAngle,
  projectionSize,
} from "@openhealth/imaging/dicom";
import {
  initial,
  renderer,
  createStructureSelector,
  setLayerOpacity,
} from "@openhealth/imaging/anatomy";
import { setImmediate as tick } from "node:timers/promises";

test("timing ignores the gap outside a trimmed interval and falls back for incomplete vectors", () => {
  const meta = { times: [0, 40, 80, 5080, 5120], fps: 10 };
  assert.equal(interval(meta, 2, 0, 2), 40);
  assert.equal(interval(meta, 2, 0), 5000);
  assert.equal(interval(meta, 3, 25, 3), 40);
  assert.equal(interval({ ...meta, times: [0, 40] }, 3, 0, 4), 100);
  assert.equal(interval({ times: [0, 0], fps: null }, 0, 0), 125);
});
test("camera angles wrap and preview resolution does not change the settled one", () => {
  assert.deepEqual(orbit([175, 85], 10, 10), [-175, 90]);
  assert.deepEqual(orbit([-170, 0], -15, -110), [175, -90]);
  assert.equal(sameAngle([765.0001, -0.0001], [45, 0]), true);
  assert.equal(sameAngle([-179.9, 23], [179.9, 23]), true);
  assert.equal(sameAngle([0, 0], [0, 0.5]), false);
  assert.equal(sameAngle([0, 0], [0.5, 0]), false);
  assert.equal(projectionSize(768, true), 184);
  assert.equal(projectionSize(768, false), 768);
});
test("thumbnail cache coalesces, evicts by byte limit and can be cleared", async () => {
  let requests = 0;
  const store = new ThumbnailCache(
    {
      async request() {
        requests++;
        return new Uint8Array(16);
      },
    },
    16,
  );
  const meta = { dims: [2, 2, 4], window: [0, 1] };
  await Promise.all([store.read(0, meta), store.read(0, meta)]);
  assert.equal(requests, 1);
  await store.read(1, meta);
  await store.read(0, meta);
  assert.equal(requests, 3);
  store.clear();
  await store.read(0, meta);
  assert.equal(requests, 4);
});
test("failed previews are retryable", async () => {
  let count = 0;
  const cache = new ThumbnailCache({
    async request() {
      if (++count === 1) throw Error("decode");
      return new Uint8Array(4);
    },
  });
  const meta = { dims: [1, 1, 3], window: [0, 1] };
  await assert.rejects(cache.read(0, meta), /decode/);
  assert.equal((await cache.read(0, meta)).width, 1);
});

test("coalesced windowing never exports an intermediate frame or paints another slice", async (t) => {
  const saved = globalThis.ImageData;
  globalThis.ImageData = class {
    constructor(data) {
      this.data = data;
    }
  };
  t.after(() => {
    if (saved) globalThis.ImageData = saved;
    else delete globalThis.ImageData;
  });
  const painted = [],
    waiting = [];
  const target = {
    dataset: {},
    style: {},
    width: 1,
    height: 1,
    getContext() {
      return {
        putImageData(image) {
          painted.push(image.data[0]);
        },
      };
    },
  };
  const source = {
    request() {
      return new Promise((resolve) => waiting.push(resolve));
    },
  };
  const readiness = [];
  const painter = new FrameRenderer(target, assert.fail, (v) =>
    readiness.push(v),
  );
  const draw = (index, width, plane = "axial") => {
    const key = JSON.stringify({
      op: "render",
      series: 1,
      plane,
      index,
      width,
    });
    painter.render(source, key, 1, 1);
    return key;
  };
  async function finish(pixel) {
    waiting.shift()(Uint8Array.of(pixel, 0, 0, 255));
    await tick();
  }
  const first = draw(0, 1);
  await finish(1);
  assert.ok(frameReady(target, first));
  draw(0, 2);
  draw(0, 3);
  const last = draw(0, 4);
  assert.equal(target.style.visibility, "visible");
  assert.equal(frameReady(target, first), false);
  await finish(2);
  assert.equal(frameReady(target, last), false);
  assert.deepEqual(painted, [1, 2]);
  await finish(4);
  assert.ok(frameReady(target, last));
  draw(1, 5);
  draw(2, 6);
  assert.equal(target.style.visibility, "hidden");
  await finish(5);
  assert.deepEqual(painted, [1, 2, 4]);
  await finish(6);
  const a = draw(0, 1, "volume");
  await finish(7);
  assert.ok(frameReady(target, a));
  const b = draw(0, 2, "volume");
  assert.equal(frameReady(target, a), false);
  assert.equal(frameReady(target, b), false);
  await finish(8);
  assert.ok(frameReady(target, b));
  readiness.length = 0;
  const cancel = painter.render(source, a, 1, 1);
  await finish(9);
  assert.ok(frameReady(target, a));
  cancel();
  cancel();
  assert.equal(frameReady(target, a), false);
  assert.deepEqual(readiness, [false, true, false]);
  const stale = painter.render(source, a, 1, 1);
  const current = painter.render(source, b, 1, 1);
  stale();
  await finish(10);
  await finish(11);
  assert.ok(frameReady(target, b));
  current();
  const abandoned = painter.render(source, a, 1, 1);
  abandoned();
  await finish(12);
  assert.equal(frameReady(target, a), false);
  assert.equal(painted.at(-1), 11);
});

for (const stage of ["compile", "link", "target", "complete"])
  test("WebGL resources released after " + stage, () => {
    const allocated = new Set(),
      bindings = new Map();
    const gl = new Proxy(
      {
        getShaderParameter: () => stage !== "compile",
        getProgramParameter: () => stage !== "link",
        getShaderInfoLog: () => "shader",
        checkFramebufferStatus: () =>
          stage === "target" ? "failed" : "FRAMEBUFFER_COMPLETE",
        useProgram: (v) => bindings.set("program", v),
        bindVertexArray: (v) => bindings.set("vao", v),
      },
      {
        get(target, key) {
          if (key in target) return target[key];
          if (key.startsWith("create"))
            return () => {
              const handle = { key };
              allocated.add(handle);
              return handle;
            };
          if (key.startsWith("delete"))
            return (handle) => assert.equal(allocated.delete(handle), true);
          if (key.startsWith("bind"))
            return (kind, value) => bindings.set(kind, value);
          if (key.toUpperCase() === key) return key;
          return () => {};
        },
      },
    );
    const mount = () => renderer({ getContext: () => gl }, packedModel([]));
    if (stage === "complete") {
      const scene = mount();
      scene.dispose();
      scene.dispose();
    } else assert.throws(mount, /shader|picking/);
    assert.equal(allocated.size, 0);
    assert.ok([...bindings.values()].every((x) => x === null));
  });

function packedModel(parts) {
  const header = new TextEncoder().encode(
    JSON.stringify({ parts, vertices: 0 }),
  );
  const bytes = new Uint8Array((header.length + 7) & ~3);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  return bytes;
}

test("only sectioned translucent meshes draw a back face, including during selection", () => {
  let culling = false,
    face;
  const passes = [];
  const gl = new Proxy(
    {
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE",
      isContextLost: () => false,
      enable: (flag) => {
        if (flag === "CULL_FACE") culling = true;
      },
      disable: (flag) => {
        if (flag === "CULL_FACE") culling = false;
      },
      cullFace: (mode) => {
        face = mode;
      },
      drawElements: () => passes.push(culling ? face : "both"),
      readPixels: (...args) => {
        args.at(-1)[0] = 1;
      },
    },
    {
      get(target, key) {
        if (key in target) return target[key];
        if (key.startsWith("create")) return () => ({});
        return key.toUpperCase() === key ? key : () => {};
      },
    },
  );
  const bytes = packedModel([
    {
      node: 7,
      layer: 1,
      first: 0,
      count: 3,
      min: [0, 0.2, 0],
      max: [1, 1, 1],
      center: [0, 0.6, 0],
    },
  ]);
  const scene = renderer(
    { width: 100, height: 100, getContext: () => gl },
    bytes,
  );
  const view = { ...initial, opacity: [0, 55] };
  scene.draw(view);
  assert.deepEqual(passes.splice(0), ["BACK"]);
  scene.draw({ ...view, cut: 25 });
  assert.deepEqual(passes.splice(0), ["FRONT", "BACK"]);
  assert.equal(scene.draw({ ...view, cut: 25 }, [0.5, 0.5]), 7);
  assert.deepEqual(passes.splice(0), ["both"]);
  scene.draw({ ...view, cut: 1 });
  assert.deepEqual(passes, []);
  scene.dispose();
});

test("opacity scrubbing reuses node bounds and hiding a muscle resets activation even when its tendon remains", () => {
  const part = {
    name: "arm",
    node: 8,
    layer: 1,
    count: 3,
    min: [0, 0, 0],
    max: [1, 1, 1],
    material: "muscle",
  };
  const parts = [
    part,
    { ...part, layer: 3, max: [1, 2, 1], material: "tendon" },
  ];
  const select = createStructureSelector();
  let view = {
    ...initial,
    opacity: [0, 100, 0, 100],
    selected: 8,
    solo: true,
    activation: 70,
  };
  const visible = select(parts, view.opacity);
  assert.equal(visible[0].size, 2);
  for (let i = 99; i > 0; i--) {
    view = setLayerOpacity(view, parts, 1, i);
    assert.equal(select(parts, view.opacity), visible);
  }
  view = setLayerOpacity(view, parts, 1, 0);
  assert.equal(view.selected, 8);
  assert.equal(view.activation, 0);
  assert.equal(select(parts, view.opacity)[0].material, "tendon");
  view = setLayerOpacity(view, parts, 3, 0);
  assert.equal(view.solo, false);
  assert.equal(view.selected, -1);
  assert.deepEqual(select(parts, view.opacity), []);
  view = setLayerOpacity(view, parts, 1, 100);
  assert.equal(select(parts, view.opacity)[0].size, 1);
  assert.equal(view.selected, -1);
  assert.notEqual(select([...parts], view.opacity), visible);
});

for (const limit of [1, 16])
  test(
    "coalesces evicted and oversized pending thumbnails with budget " + limit,
    async () => {
      const waiting = [];
      const cache = new ThumbnailCache(
        {
          request() {
            return new Promise((resolve, reject) =>
              waiting.push({ resolve, reject }),
            );
          },
        },
        limit,
      );
      const meta = { dims: [2, 2, 1], window: [0, 1] };
      const first = cache.read(0, meta);
      const other = cache.read(1, meta);
      assert.equal(cache.read(0, meta), first);
      assert.equal(waiting.length, 2);
      cache.clear();
      const replacement = cache.read(0, meta);
      assert.notEqual(replacement, first);
      waiting[0].reject(Error("old"));
      await assert.rejects(first, /old/);
      assert.equal(cache.read(0, meta), replacement);
      waiting[1].resolve(new Uint8Array(16));
      waiting[2].resolve(new Uint8Array(16));
      await Promise.all([other, replacement]);
      assert.equal(waiting.length, 3);
    },
  );

test("portrait previews scale with the longer edge using worker rounding", async () => {
  const cache = new ThumbnailCache({
    async request(cmd) {
      assert.equal(cmd.size, 32);
      return new Uint8Array(32 * 128 * 4);
    },
  });
  const meta = { dims: [256, 1024, 1], window: [0, 1] };
  assert.equal((await cache.read(0, meta)).height, 128);
  await assert.rejects(
    cache.read(1, { ...meta, dims: [0, 64, 1] }),
    /geometry/,
  );
});
