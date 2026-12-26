export type Timing = { times: readonly number[]; fps: number | null };
export function timestamp(meta: Timing, index: number) {
  const time = meta.times[index];
  if (Number.isFinite(time)) return time;
  return meta.fps && meta.fps > 0 ? (index * 1000) / meta.fps : null;
}
// A trim loop never waits for a timestamp outside the selected interval.
export function interval(
  meta: Timing,
  index: number,
  rate: number,
  end = meta.times.length - 1,
) {
  if (Number.isFinite(rate) && rate > 0) return 1000 / rate;
  const fps =
    meta.fps && Number.isFinite(meta.fps) && meta.fps > 0 ? meta.fps : 8;
  const t = meta.times;
  if (index < 0 || index > end || index >= t.length) return 1000 / fps;
  const delta =
    index < end && index + 1 < t.length
      ? t[index + 1] - t[index]
      : t[index] - t[index - 1];
  return Number.isFinite(delta) && delta > 0 ? delta : 1000 / fps;
}
