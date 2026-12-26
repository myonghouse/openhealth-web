# @openhealth/imaging

Framework-independent ESM modules for OpenHealth imaging clients. TypeScript declarations accompany the JavaScript output. The browser app imports the package source directly, so changes reach the development server without rebuilding a distribution.

| Entry point | Purpose |
| --- | --- |
| `@openhealth/imaging/dicom` | Typed series and view settings, plane-specific WASM commands, canvas presentation, thumbnail caching, camera controls, playback timing and pointer coordinates |
| `@openhealth/imaging/analysis` | [OHAI v1](OHAI.md) CT requests, binary masks, candidate validation and slice navigation. Includes an offline Python adapter. |
| `@openhealth/imaging/anatomy` | WebGL 2 renderer, skeletal and muscular structure grouping, focus and visibility |

## Build and use

With Node.js and Python 3.9+ available, from the web project run `npm run test:imaging`. Run `npm pack ./packages/imaging` to create a local package for another client. Install the resulting archive in the consuming project. The library has no React runtime dependency.

```ts
import {
  FrameRenderer, renderCommand, frameReady,
  type Options, type PixelSource,
} from "@openhealth/imaging/dicom";

function presentAxial(
  canvas: HTMLCanvasElement, source: PixelSource, options: Options,
  slice: number, columns: number, rows: number, save: HTMLButtonElement,
) {
  const painter = new FrameRenderer(canvas, console.error, ready => {
    save.disabled = !ready;
  });
  const key = renderCommand("axial", options, slice, 0, [0, 0]);
  const cancel = painter.render(source, key, columns, rows);
  return { cancel, canExport: () => frameReady(canvas, key) };
}
```

Keep one painter per mounted canvas. On each update cancel the previous subscription and call `render` on the same painter. The source owns decoding and returns RGBA bytes for the command. The web app supplies a WASM worker. The decoder, clinical datasets and atlas model are separate from this package. An intermediate frame can remain visible during interaction. Only a matching completed command is valid for measurement or export.

Create one `ThumbnailCache` for each study and clear it when closing that study. The default budget is 4 MiB of RGBA data and pending reservations. Concurrent reads reuse pending requests even after eviction. Clearing detaches pending requests so their results cannot replace new entries.

For anatomy, pass the packed output from the Rust `anatomy` operation to `renderer(canvas, bytes)` on a dedicated canvas. Use `draw(view)` to display and `draw(view, [u, v])` for normalized top-left-origin picking. Replace visibility arrays when changing a view. Use one `createStructureSelector()` per atlas to reuse bounds across nonzero opacity changes. Pass immutable model arrays and apply `setLayerOpacity` to retain selection only while a selected material remains visible. Call `dispose()` on unmount. Recreate the renderer after WebGL context restoration.

The library targets browser visualization and research. It does not establish clinical accuracy or supply a standalone diagnostic system.
