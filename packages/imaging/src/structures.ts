import { clamp, type Triple } from "./types.js";
import type { Part, View } from "./renderer.js";

export type Structure = Pick<
  Part,
  "name" | "layer" | "node" | "material" | "center" | "size"
>;

// The renderer addresses primitives; the UI addresses their shared glTF node.
// Compute focus bounds from every enabled material, including attached tendons.
export function structures(parts: Part[], opacity: number[]): Structure[] {
  const grouped = new Map<number, Part[]>();
  for (const p of parts) {
    if (!opacity[p.layer]) continue;
    const group = grouped.get(p.node);
    if (group) group.push(p);
    else grouped.set(p.node, [p]);
  }
  return Array.from(grouped.values(), (group) => {
    const main = group.reduce((best, p) =>
      (p.layer === 1 && best.layer !== 1) ||
      ((p.layer === 1) === (best.layer === 1) && p.count > best.count)
        ? p
        : best,
    );
    const center: Triple = [0, 0, 0];
    let size = 0;
    for (let i = 0; i < 3; i++) {
      const low = Math.min(...group.map((p) => p.min[i]));
      const high = Math.max(...group.map((p) => p.max[i]));
      size = Math.max(size, high - low);
      center[i] = (low + high) / 2;
    }
    return {
      name: main.name,
      layer: main.layer,
      node: main.node,
      material: [...new Set(group.map((p) => p.material))].join(" · "),
      center,
      size,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export function focus(view: View, p: Structure): View {
  return {
    ...view,
    selected: p.node,
    center: p.center,
    zoom: clamp(0.96 / Math.max(0.01, p.size), 24, 1),
    pan: [0, 0],
    cut: 100,
    hidden: view.hidden.filter((n) => n !== p.node),
    activation: 0,
  };
}
export function hide(view: View, node: number): View {
  const selected = view.selected === node;
  return {
    ...view,
    hidden: view.hidden.includes(node)
      ? view.hidden.filter((n) => n !== node)
      : [...view.hidden, node],
    solo: false,
    selected: selected ? -1 : view.selected,
    activation: selected ? 0 : view.activation,
  };
}

// Cache the current model only. Opacity affects grouping only when a layer crosses zero.
export function createStructureSelector() {
  let model: Part[] | undefined;
  let enabled: boolean[] = [];
  let nodes: Structure[] = [];
  return (parts: Part[], opacity: number[]) => {
    if (
      model !== parts ||
      enabled.length !== opacity.length ||
      opacity.some((value, i) => Boolean(value) !== enabled[i])
    ) {
      nodes = structures(parts, opacity);
      model = parts;
      enabled = opacity.map(Boolean);
    }
    return nodes;
  };
}

export function setLayerOpacity(
  view: View,
  parts: Part[],
  layer: number,
  value: number,
): View {
  const opacity = [...view.opacity];
  opacity[layer] = clamp(value, 100);
  if (view.selected < 0 || opacity[layer] > 0) return { ...view, opacity };
  const active = parts.some(
    (p) => p.node === view.selected && opacity[p.layer] > 0,
  );
  if (!active)
    return { ...view, opacity, selected: -1, solo: false, activation: 0 };
  return { ...view, opacity, activation: opacity[1] ? view.activation : 0 };
}
