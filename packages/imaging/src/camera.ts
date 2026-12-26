import { clamp, type Point } from "./types.js";
export const projectionSizes = [256, 512, 768, 1024] as const;
export type ProjectionSize = (typeof projectionSizes)[number];
export const cameraPresets = {
  oblique: [-28, 13],
  front: [0, 0],
  back: [180, 0],
  left: [90, 0],
  right: [-90, 0],
  top: [0, 90],
  bottom: [0, -90],
} satisfies Record<string, Point>;

export function orbit(camera: Point, yawDelta: number, pitchDelta = 0): Point {
  const yaw = camera[0] + yawDelta;
  return [
    yaw - 360 * Math.floor((yaw + 180) / 360),
    clamp(camera[1] + pitchDelta, 90, -90),
  ];
}
export function projectionSize(quality: ProjectionSize, interacting: boolean) {
  return interacting ? 184 : quality;
}

// Match the nearest half-degree across the signed yaw boundary.
export function sameAngle(a: Point, b: Point): boolean {
  const [yaw] = orbit(a, -b[0]);
  return Math.abs(yaw) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
}
