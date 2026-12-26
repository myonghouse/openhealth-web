import { requireValid, volumeLimit } from "./packet.js";
import type { Triple } from "./types.js";
// Choose an actual foreground voxel on the largest axial section, even for disconnected masks.
export function describeMask(mask: Uint8Array, dims: Triple) {
  const [w, h, d] = dims,
    stride = w * h;
  requireValid(
    dims.every((n) => Number.isSafeInteger(n) && n > 0) &&
      mask.length === stride * d &&
      mask.length <= volumeLimit,
  );
  let count = 0,
    largest = 0,
    peak = 0;
  for (let z = 0; z < d; z++) {
    let area = 0;
    for (let i = z * stride, end = i + stride; i < end; i++) {
      const value = mask[i];
      if (value > 1) throw Error("mask");
      area += value;
    }
    count += area;
    if (area > largest) {
      largest = area;
      peak = z;
    }
  }
  if (!largest) return { count, largest, focus: null };
  let target = Math.ceil(largest / 2);
  for (let j = 0; j < stride; j++)
    if (mask[peak * stride + j] && --target === 0)
      return {
        count,
        largest,
        focus: [j % w, Math.floor(j / w), peak] as Triple,
      };
  throw Error("mask");
}
