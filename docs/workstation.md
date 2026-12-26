# DICOM workstation and atlas verification

Open **의료 영상** and choose **다중 검사 예제** for the synthetic CT, PET, X-ray and MR series. The left rail previews the middle image of each visible series. Smaller screens use the series selector. Each series retains its source position, window and display settings, rotation, bookmarks, playback range and rate until the study is replaced or closed. New studies are decoded in a separate worker. If decoding fails the preceding session remains available. A successful replacement clears it. A segmented mask must be selected again after changing series.

![Synthetic paired PET and CT with series previews](workstation.png)

[Mobile MRA view with playback controls](workstation-mobile.png)

## Projection controls

Choose a preset or drag in a 3D projection. Save up to eight camera angles per series. Selecting an angle restores its yaw and pitch. The resolution selector sets the settled image size from 256 to 1024 pixels per side. Interaction uses a 184-pixel preview. PNG export stays disabled until the requested frame has finished drawing. Replacing the study discards the saved angles and cached thumbnails.

## Cine and endoscopy

- **CT and MR** use spatial reconstruction only for eligible stacks. Identified SCOUT and LOCALIZER images stay separate. Repeated positions in a multi-frame sequence remain in acquisition order. For slab and fused images, see [modalities](modalities.md).
- **DX and CR** preserve detector pitch for display even when length must stay in pixels. **US and ES** frames allow local brightness, contrast and saturation adjustment. Original samples remain the source for statistics and review. Brightness applies in pixel units and contrast and saturation are multipliers.
- **Frame controls** let you set an inclusive playback interval and bookmark frames. Press Space away from input controls to play or pause. The original playback setting uses cumulative Frame Time Vector increments when valid. Otherwise it uses Frame Time, Recommended Display Frame Rate, Cine Rate or a default. The viewer waits for pending source renders and pauses advancement while hidden. Time labels describe acquisition time, not the selected playback speed. See the [DICOM Cine Module](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.6.5.html).
- **Video** uses a separate path for supported encapsulated MP4 streams. The shared engine extracts the payload locally. The browser player can seek, change speed, save time positions and capture a paused frame as PNG. The Rust command is `{"op":"video","series":0}`. Apple hosts can use the returned MP4 data with a native media player. H.264 and HEVC support depends on the host decoder. MPEG transport streams, raw elementary streams and stereoscopic video are outside this path. Video does not expose slice measurements or volume analysis. Captured frames can contain identifying text.
- **Session lifetime** is local to the open viewer. Video positions and bookmarks are transient. Save review annotations separately before changing studies. During replacement both studies can temporarily consume memory.

### Implementation

[Viewer](../src/imaging/Viewer.tsx) owns the shell. [useStudy](../src/imaging/workstation/useStudy.ts) manages worker replacement, cancellation and session state. [Workbench](../src/imaging/workstation/Workbench.tsx) coordinates the viewports and tools. [useCine](../src/imaging/workstation/useCine.ts) drives frame timing, range and bookmarks. [SeriesRail](../src/imaging/workstation/SeriesRail.tsx) only requests visible previews. [VideoStudy](../src/imaging/workstation/VideoStudy.tsx) owns video playback and object URL lifetime. [Tests](../tests/workstation.spec.ts) wrap synthetic RGB frames and a one-second silent test pattern in DICOM Part 10 files.

## Atlas review

The bundled atlas has 960 nodes, 1,487 material primitives, 1,758,734 vertices and 3,025,586 triangles. A node can span several materials. The web and Swift implementations combine the bounds of all enabled primitives when focusing. Search, selection, hiding and isolation use node IDs. Toggle the muscle layer while keeping tendons visible to inspect the difference. Activation is a visual simulation only.

The importer respects the active scene, ancestor transforms and reflected winding. One transformed triangle was sampled every 31 faces and its cross product compared with the sum of its vertex normals. Of 97,600 samples, opposite signs fell from 45,311 to 86. Five were near zero on both builds. This is a consistency check, not a guarantee that every original mesh normal agrees with its neighboring faces. Individual triangles were not automatically flipped based on this heuristic.

Picking reads a single-sample offscreen pixel. The displayed drawing buffer never receives ID colors. Opaque ranges and the material palette are reused during camera movement. Translucent primitives are sorted by depth. The WebGL renderer draws back faces before front faces for translucent primitives crossing the section plane and accepts hits on either side. Intersecting translucent geometry can still show ordering artifacts. The viewer reloads the asset on WebGL context restoration.

## Performance measurements

Local release WASM on Apple Silicon, three alternating runs per build. Each value is the median across runs. The comparison uses the immediate pre-review module and the same synthetic inputs. The timings exclude file I/O, compositing, display and GPU time. The nine imaging checksums matched across both builds.

| Operation | Before | After |
| --- | ---: | ---: |
| Atlas first assembly | 189.81 ms | 91.11 ms |
| Atlas warm assembly | 154.51 ms | 61.72 ms |
| WASM linear memory after first assembly | 288.875 MiB | 107.125 MiB |
| CT source slice | 0.211 ms | 0.176 ms |
| 184² rotating MIP | 33.23 ms | 25.10 ms |
| 21-slice MRA slab | 3.61 ms | 0.77 ms |
| PET/CT blend | 3.35 ms | 3.22 ms |
| X-ray sharpening | 0.827 ms | 0.798 ms |

The circle, profile, thumbnail and review medians changed by less than 2%. Linear memory is the WASM heap size after assembly, not peak resident memory. Use [atlas-benchmark.mjs](../scripts/atlas-benchmark.mjs) and [modality-benchmark.mjs](../scripts/modality-benchmark.mjs) after building. Both accept an optional compatible WASM path. Set BENCH_MODALITIES=1 to include the newer modalities with a supplied path.

These are local software checks on synthetic data and a reference mesh. They do not verify clinical accuracy, a physical iOS device, a live PACS or scanner-specific compatibility.
