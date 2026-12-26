import { clamp, type Options, type Plane, type Point } from "./types.js";

export const isProjection = (plane: Plane) =>
  plane === "volume" || plane === "mip" || plane === "mesh";

// The serialized command also identifies which pixels are safe for measurements.
// Exclude unrelated controls while retaining the exact parameters consumed by WASM.
export function renderCommand(
  plane: Plane,
  opts: Options,
  index: number,
  size: number,
  camera: Point,
) {
  const {
    series,
    center,
    width,
    voi,
    invert,
    mask,
    segmented,
    revision,
    threshold,
    upper,
    start,
    end,
  } = opts;
  const source = { op: "render", series, plane, index, segmented, revision };
  const windowing = { center, width, voi, invert };
  if (!isProjection(plane)) {
    const {
      color_adjust,
      peer,
      blend,
      floor,
      ceiling,
      radius,
      projection,
      sharpen,
      hot,
    } = opts;
    return JSON.stringify({
      ...source,
      ...windowing,
      color_adjust,
      peer,
      blend,
      floor,
      ceiling,
      radius,
      projection,
      sharpen,
      hot,
      mask,
      ...(mask || segmented ? { threshold, upper, start, end } : {}),
    });
  }
  const view = {
    ...source,
    size,
    yaw: camera[0],
    pitch: camera[1],
    start,
    end,
  };
  if (plane === "mip")
    return JSON.stringify({ ...view, ...windowing, hot: opts.hot });
  const { opacity, wire, clip, light, stride, smooth } = opts;
  return JSON.stringify({
    ...view,
    center: 0,
    width: 1,
    threshold,
    upper,
    opacity,
    ...(plane === "mesh" ? { wire, clip, light, stride, smooth } : {}),
  });
}

export function paintPixels(
  canvas: HTMLCanvasElement,
  bytes: Uint8Array,
  width: number,
  height: number,
) {
  const rgba = new Uint8ClampedArray(
    bytes.buffer as ArrayBuffer,
    bytes.byteOffset,
    bytes.byteLength,
  );
  const image = new ImageData(rgba, width, height);
  // Even assigning the same dimensions clears the backing store and resets the context.
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw Error("engine");
  context.putImageData(image, 0, 0);
}

// Voxel indexing excludes the far edge. ROI contours may reach that edge.
export function imagePoint(
  svg: SVGSVGElement,
  e: Pick<PointerEvent, "clientX" | "clientY">,
  width: number,
  height: number,
  bounds: "voxel" | "contour",
): Point {
  const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    svg.getScreenCTM()!.inverse(),
  );
  const inset = bounds === "voxel" ? 0.001 : 0;
  return [clamp(point.x, width - inset), clamp(point.y, height - inset)];
}
