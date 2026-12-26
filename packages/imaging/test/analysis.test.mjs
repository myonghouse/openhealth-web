import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sourceGrid,
  huSlice,
  writeRequest,
  readRequest,
  readResult,
  writeResult,
  requestLimit,
} from "@openhealth/imaging/analysis";
const p = {
  reference: "b".repeat(64),
  dims: [3, 3, 4],
  spacing: [0.5, 0.5, 2],
  kind: "nodule",
  start: 1,
  end: 2,
  position: [2, 1, 2],
};
const candidate = { position: p.position, diameter: 8.5, score: -0.02 };
const mask = new Uint8Array(36);
mask[9] = mask[23] = mask[26] = 1;
const floatRow = (z) => {
  const row = new Uint8Array(36);
  for (let i = 0; i < 9; i++)
    new DataView(row.buffer).setFloat32(i * 4, z * 10 + i - 24.5, true);
  return row;
};
test("only stable axial HU series can be exchanged", () => {
  const meta = {
    ...p,
    stack: true,
    portable: true,
    unit: "HU",
    modality: "CT",
    axes: [
      ["R", "L"],
      ["A", "P"],
      ["F", "H"],
    ],
  };
  assert.deepEqual(sourceGrid(meta).dims, p.dims);
  for (const bad of [
    { portable: false },
    { unit: "SUV" },
    { modality: "MR" },
    { axes: [["R", "L"]] },
    { reference: "session-0" },
    { spacing: [1, 1, 0] },
  ]) {
    assert.throws(() => sourceGrid({ ...meta, ...bad }));
  }
});
test("request contains only selected little-endian HU frames and allowlisted fields", async () => {
  const seen = [];
  const bytes = await writeRequest(
    { ...p, label: "EXCLUDED_LABEL", tags: { sample: "EXCLUDED_TAG" } },
    (z) => {
      seen.push(z);
      return floatRow(z);
    },
  );
  assert.deepEqual(seen, [1, 2]);
  assert.ok(!new TextDecoder().decode(bytes).includes("EXCLUDED"));
  const { plan, hu } = await readRequest(bytes);
  assert.deepEqual(plan, p);
  assert.equal(hu.byteLength, 72);
  assert.equal(hu.getFloat32(0, true), -14.5);
  assert.equal(hu.getFloat32(68, true), 3.5);
  await assert.rejects(readResult(bytes, p));
});
test("HU subviews ignore unaligned and aligned prefix or suffix bytes", () => {
  for (const offset of [4, 6]) {
    const buf = Buffer.alloc(52, 255).subarray(offset, offset + 36);
    buf.set(floatRow(2));
    const view = huSlice(buf, 3, 3);
    assert.deepEqual([view.length, view[0], view[8]], [9, -4.5, 3.5]);
    assert.throws(() => huSlice(buf.subarray(0, 32), 3, 3));
  }
});
test("bit-packed result restores absolute voxel coordinates and negative detector scores", async () => {
  const bytes = await writeResult(p, mask, [candidate]);
  const result = await readResult(bytes, p);
  assert.equal(result.count, 3);
  assert.deepEqual(result.candidates, [candidate]);
  assert.deepEqual(result.mask, mask);
  assert.deepEqual([...bytes.slice(-35, -32)], [1, 64, 2]);
  await assert.rejects(readRequest(bytes));
  for (const bad of [
    { reference: "c".repeat(64) },
    { dims: [1, 9, 4] },
    { spacing: [0.5, 0.5, 1] },
  ])
    await assert.rejects(readResult(bytes, { ...p, ...bad }), /identity/);
});
test("reject corruptions, truncation, trailing bytes and noncanonical mask bits", async () => {
  const bytes = await writeResult(p, mask);
  for (const offset of [0, 4, 11, bytes.length - 33, bytes.length - 1]) {
    const bad = bytes.slice();
    bad[offset] ^= 1;
    await assert.rejects(readResult(bad, p));
  }
  await assert.rejects(readResult(bytes.slice(0, -1), p));
  await assert.rejects(readResult(new Uint8Array([...bytes, 0]), p));
  bytes[bytes.length - 33] |= 128;
  bytes.set(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes.subarray(0, -32)),
    ),
    bytes.length - 32,
  );
  await assert.rejects(readResult(bytes, p));
});
test("reject invalid ranges, values outside the selected interval and malformed findings", async () => {
  for (const bad of [
    { kind: "other" },
    { start: 3 },
    { end: 4 },
    { end: 1.5 },
    { position: [0, 0, -1] },
  ])
    assert.throws(() => writeResult({ ...p, ...bad }, mask));
  for (const bad of [
    { diameter: 0 },
    { diameter: Infinity },
    { score: NaN },
    { position: [1, 2, 1] },
    { position: [2, 1, 3] },
  ])
    assert.throws(() => writeResult(p, mask, [{ ...candidate, ...bad }]));
  assert.throws(() => writeResult(p, mask, Array(21).fill(candidate)));
  assert.throws(() => writeResult({ ...p, kind: "lung" }, mask, [candidate]));
  await assert.rejects(writeResult(p, mask.with(0, 1)));
  await assert.rejects(writeResult(p, mask.with(10, 2)));
  assert.throws(() =>
    writeRequest(
      { ...p, dims: [requestLimit, 1, 3], position: [0, 0, 1] },
      assert.fail,
    ),
  );
  await assert.rejects(writeRequest(p, () => new Uint8Array(7)));
  await assert.rejects(writeRequest(p, () => new Uint8Array(36).fill(255)));
});

test("packet allocation rejects invalid sizes before calling the fill function", async () => {
  const { packet } = await import("../dist/packet.js");
  for (const n of [-1, 1.5, NaN, Infinity, 64 * 1024 * 1024 + 1])
    await assert.rejects(packet({}, n, assert.fail), /protocol/);
});
test("largest-section navigation targets an actual voxel and breaks ties by slice order", async () => {
  const { describeMask } = await import("@openhealth/imaging/analysis");
  const data = new Uint8Array(36);
  assert.equal(describeMask(data, p.dims).focus, null);
  for (const index of [0, 9, 17, 18, 26]) data[index] = 1;
  assert.deepEqual(describeMask(data, p.dims), {
    largest: 2,
    count: 5,
    focus: [0, 0, 1],
  });
});

test("Python adapter reads TypeScript HU requests and returns an aligned binary mask", async () => {
  const { spawnSync } = await import("node:child_process");
  const request = await writeRequest(p, floatRow);
  const run = spawnSync(
    "python3",
    [
      "-B",
      "-c",
      `
import sys, struct, ohai
plan, hu = ohai.read_request(sys.stdin.buffer)
assert struct.unpack_from("<f", hu)[0] == -14.5
mask = bytearray(18)
mask[0] = mask[14] = mask[17] = 1
sys.stdout.buffer.write(ohai.encode_result(plan,mask,[dict(position=[2,1,2],diameter=8.5,score=-0.02)]))
`,
    ],
    { cwd: new URL("../python/", import.meta.url), input: request },
  );
  assert.equal(run.status, 0, run.stderr?.toString());
  const result = await readResult(run.stdout, p);
  assert.deepEqual(result.mask, mask);
  assert.deepEqual(result.candidates, [candidate]);
});

test("rejects unrecognized header fields, versions, missing fields and candidate metadata", async () => {
  const { packet } = await import("../dist/packet.js");
  const { protocol } = await import("@openhealth/imaging/analysis");
  const base = { protocol, ...p, type: "result", candidates: [candidate] };
  for (const bad of [
    { ...base, unrecognized: true },
    { ...base, protocol: "openhealth.dicom.ai/2" },
    { ...base, kind: undefined },
    { ...base, candidates: [{ ...candidate, label: "unrecognized" }] },
  ]) {
    const bytes = await packet(bad, 3, (b) => b.set([1, 64, 2]));
    await assert.rejects(readResult(bytes, p));
  }
});

test("aborting a request stops reading before the next slice", async () => {
  const control = new AbortController();
  const seen = [];
  await assert.rejects(
    writeRequest(
      p,
      (index) => {
        seen.push(index);
        control.abort();
        return floatRow(index);
      },
      { signal: control.signal },
    ),
    { name: "AbortError" },
  );
  assert.deepEqual(seen, [1]);
});
