export type Triple = [number, number, number];
export type Point = [number, number];
export type Series = {
  times: number[];
  trim: [number, number] | null;
  video: boolean;
  scout: boolean;
  hasLut: boolean;
  peers: number[];
  unit: string;
  windows: Point[];
  radiograph: boolean;
  label: string;
  modality: string;
  subject: number | null;
  date: string;
  cine: boolean;
  fps: number | null;
  reference: string;
  portable: boolean;
  dims: Triple;
  spacing: Triple;
  stack: boolean;
  calibrated: boolean;
  axes: [string, string][];
  window: Point;
  inverse: boolean;
  color: boolean;
  tags: Record<string, string>;
};
export type Catalog = { series: Series[]; skipped: number };
export type Stats = {
  count: number;
  min: number;
  max: number;
  mean: number;
  sd: number;
  bins: number[];
  ml?: number;
};
export type Measurement = {
  pairedValue?: number | null;
  pairedUnit?: string;
  pairedRoi?: Stats | null;
  value: number;
  unit: string;
  length?: number;
  angle?: number;
  roi?: Stats;
};
export type Plane =
  "axial" | "sagittal" | "coronal" | "volume" | "mesh" | "mip";
export type Tool =
  | "pan"
  | "zoom"
  | "window"
  | "length"
  | "circle"
  | "angle"
  | "draw"
  | "text"
  | "point"
  | "cross";
export type Mark = {
  plane: Plane;
  index: number;
  points: Point[];
  tool: Tool;
  label: string;
};
export type Options = {
  color_adjust?: Triple;
  peer?: number;
  blend?: number;
  floor?: number;
  ceiling?: number;
  radius?: number;
  projection?: string;
  sharpen?: number;
  hot?: boolean;
  voi?: string;
  series: number;
  center: number;
  width: number;
  invert: boolean;
  mask: boolean;
  segmented?: boolean;
  revision?: number;
  threshold: number;
  upper: number;
  start: number;
  end: number;
  opacity: number;
  wire: boolean;
  clip?: Point;
  light: number;
  stride: number;
  smooth: number;
};
export const axes = {
  axial: [0, 1, 2],
  coronal: [0, 2, 1],
  sagittal: [1, 2, 0],
} as const;
export const clamp = (v: number, max: number, min = 0) =>
  Math.min(Math.max(v, min), max);
