# OpenHealth imaging

[OpenHealth Web](../README.md) → **의료 영상** or `/#imaging`. This research viewer has no clinical validation. The built-in CT contains two dated simulations of the same procedural phantom. Use [병변 검토](review.md) for longitudinal comparison, editable outlines, heatmaps and local 3D models.

![Synthetic CT with a source slice and volume](imaging.png)

## Local workflow

1. Open DICOM Part 10 files, a folder, or a ZIP. Select all slices together. Successfully opening a new study here replaces the in-memory session and annotations. To keep them, use **검사 추가** or **PACS 추가** inside **병변 검토**. Opening the patient page also discards the session. The worker reads one file at a time. Local import, rendering and model execution never upload the study. PACS requests require explicit actions. The viewer does not persist studies in browser storage.
2. Select a series. Scroll a source image to step through frames or use the arrow keys. Space toggles playback outside form controls. Drag with a selected tool. Double-click to restore the viewport scale and position.
3. Use MPR and the crosshair to link planes. A distance or circle takes a drag. An angle takes three clicks, with the vertex second. The circle displays mean, standard deviation and pixel count. Choose all frames before drawing to share a mark inside one plane. Undo, clear and JSON export operate on the current series.
4. Adjust the density band and slice interval. The 2D overlay and region statistics apply those bounds. Counts and the volume estimate include every voxel in the interval that passes the band. They do not identify organs. The histogram edges are −1000, −500, −100, 100, 300 and 1000 in rescaled units. MIP uses the maximum along the ray within the slab and the selected display window.
5. Rotate the volume or mesh by dragging, zoom with the wheel or use the camera presets. In the mesh view set the sampling interval, smoothing passes, edge display, lighting and clipping. Larger intervals can miss thin structures. The XYZ preview clip and lighting do not alter STL. The selected frame interval, sampling, density band and smoothing do. The STL uses local millimetres, has no patient coordinate transform, and can have open boundaries at clipped faces.
6. The camera button saves the rendered image buffer without viewport transforms or annotations. PNGs can contain identifying text burned into pixels. Annotation JSON can contain free text. Handle all exports as sensitive data.

Open **다중 검사 예제** for [X-ray, PET/CT fusion and MR angiography](modalities.md). [Verification and performance](imaging-validation.md)

For frame timing, endoscopy, the study navigator and current benchmarks, see the [workstation review](workstation.md).

## Engine boundary

- [decode.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/decode.rs) reads DICOM through dicom-rs with native JPEG, RLE and deflate features. It accepts supported 8/16-bit monochrome and 8-bit RGB, YBR_FULL and native YBR_FULL_422 frames. [compressed.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/compressed.rs) uses pure Rust JPEG 2000 and JPEG-LS decoders. The lossless monochrome paths have synthetic tests. Unsupported layouts are skipped on local import. The tag panel returns a technical allowlist from the first imported instance. Patient identifiers are excluded from the panel.
- [lib.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/lib.rs) groups compatible images by study, series, frame of reference and patient context. It sorts positions along the orientation normal. A calibrated grayscale stack requires aligned positions and uniform spacing. [study.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/study.rs) reads functional groups for enhanced spatial multi-frame images and calibration for a single full-frame ultrasound region. Single frames, cine loops, repeated positions, color images and inconsistent stacks remain frame-only. The original plane is always the acquired frame. MPR uses the acquisition grid. Oblique data are not resampled into patient-aligned axes.
- [render.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/render.rs) performs windowing, mask overlay, orthogonal reslicing, MIP and shaded volume ray casting. [surface.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/surface.rs) and [mesh.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/mesh.rs) build, smooth, cache, rasterize and export the Marching Cubes surface. The cache holds one mesh. Moving the camera leaves geometry intact.
- [imaging.worker.ts](../src/imaging/imaging.worker.ts) owns the WASM memory and transfers RGBA or STL buffers. [Viewport.tsx](../src/imaging/Viewport.tsx) coalesces rapid updates per pane and requests a smaller render during interaction. React owns navigation, input, pan, zoom, flip, rotation, playback and SVG annotations.
- Limits include 128 MiB input per file, 512 MiB expanded per ZIP, 4,096 archive entries, 256 series, 32 Mi voxels per instance and 128 Mi voxels per session. Mesh limits are two million triangles or 500,000 with smoothing. Actual memory availability can be lower.

## Shared command interface

The Rust session accepts a UTF-8 JSON command and optional input bytes. Series and frame indices are zero-based. Use one serial owner. The browser and Swift bridge both receive UTF-8 JSON except for video, render, review, roi3d, roi_stl, stl, hu and anatomy.

| Command | Input and result |
| --- | --- |
| clear, add, catalog | Clear, then add each file or ZIP as bytes, then finalize. The catalog returns series metadata and skipped-file count. Use history commands to append after finalizing. |
| modalities | Replace the catalog with paired CT and PT, an X-ray and two MR series. |
| demo | Replace all data with the two phantom series and return their catalog. |
| history_begin, history_add, history_commit, history_cancel | Stage a separate import, add each file as bytes and commit to return the expanded catalog. Cancel on failure. |
| review, profile, roi3d, roi_stl | [Region commands](review.md#shared-engine) return RGBA8 pixels, JSON statistics, RGBA8 pixels and binary STL respectively. |
| video | Return an encapsulated MP4 for host playback. See [cine and endoscopy](workstation.md#cine-and-endoscopy). |
| render | Set series, plane, index, center, width, invert and mask. Axial, coronal and sagittal planes return RGBA8 with XY, XZ and YZ dimensions. The latter two display the last Z slice at the top. |
| render in volume, mip or mesh | Supply square size 64–1024, yaw and pitch in degrees, opacity 0–1, threshold, upper and inclusive start/end. Mesh accepts stride 1–4, smooth 0–5, light, wire and optional clip [axis, percent]. |
| measure | Supply series, plane, index and one to three [x, y] image points. Two points return length in mm or pixels. Three return the angle. Mode circle returns region statistics. |
| stats | Supply series, start, end, mask, threshold and upper. Volume in mL appears only for valid stacks. |
| stl | Supply series, threshold, upper, start, end, stride and smooth. Returns a binary STL. |

Build the [Apple package](../apple/Package.swift) with `npm run apple`. Example using the same imaging core in Swift follows.

```swift
import OpenHealth

let session = try ImagingSession()
let metadata = try await session.execute(#"{"op":"demo"}"#)
let pixels = try await session.execute(#"{"op":"render","series":0,"plane":"axial","index":80,"center":50,"width":400}"#)
```

Run `npm test` for Rust, WASM build and Playwright checks. After building, `node scripts/imaging-benchmark.mjs` reports first-frame and warm median timings on the phantom in Node. It excludes file I/O, browser compositing and startup.

## Skeletal and muscular atlas

Open **3D 해부학** or `/#anatomy`. Switching routes releases the active study. The [atlas](anatomy.png) includes separate [Skeleton](skeleton.png) and [Muscle](muscle.png) views. It loads the repository's [Z-Anatomy reference asset](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/public/atlas/z-anatomy-musculoskeletal.glb) on demand. See [model credits and licensing](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/public/atlas/NOTICE.txt). This is a reference body with 960 nodes, independent of CT segmentation.

Rust [assembles](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/anatomy.rs) the GLB hierarchy and transforms positions and normals. The [WebGL 2 renderer](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/src/renderer.ts) applies per-part colors and opacity, clipping and ID-based picking. Use Skeleton or Muscle, search English structure names, select on the model, isolate or hide a structure, and focus by selecting a search result. Drag to orbit, Shift-drag to pan and scroll to zoom. Fascia and unassigned primitives start hidden. The activation slider simulates a color change only.

Native consumers can use [ImagingSession.anatomy(glb:)](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/apple/Sources/OpenHealthImaging/AnatomyGeometry.swift) for typed parts and buffers, or call `ImagingSession.execute` with `{"op":"anatomy"}` and the same GLB bytes. The output starts with a little-endian u32 JSON byte count, followed by UTF-8 metadata padded to a four-byte boundary. The metadata contains the vertex buffer byte count in `vertices` and draw ranges with world-space min and max bounds in `parts`. Swift `structures(visibleLayers:)` merges enabled parts by node for selection and focus. Each 20-byte vertex stores XYZ float32 values, three normalized signed bytes for the normal, a padding byte and a u32 part ID. The remainder is a u32 triangle index buffer. Part offsets and counts are in indices. Only the layout of this supplied GLB is supported. The Apple package provides geometry and imaging commands. The host app supplies its own Metal view.

## DICOMweb

The [client](../src/imaging/dicomweb.ts) uses a same-origin `/dicom-web` gateway. For local Vite development set `DICOMWEB_PROXY` to the server origin, preserving that path. Production hosting must route the path to an authorized PACS and enforce access and write permissions. The client contains no credentials. The FHIR Patient API is separate.

- QIDO-RS lists up to 50 studies, optionally by Study Instance UID, then series and instances. Narrow the query if the server indicates truncation.
- WADO-RS retrieves individual instances in DICOM or single-part multipart form. Rust checks the study, series and SOP instance UIDs before admitting the data. The client rejects incomplete retrievals and limits transfers to 512 MiB.
- STOW-RS sends all successfully opened local Part 10 originals after explicit confirmation. ZIPs, synthetic data and remote sessions are excluded. The original files can contain patient identifiers. An incomplete or ambiguous response is reported as unconfirmed. Check the archive before retrying.

## Local analysis

[OHAI v1 exchange protocol and Python adapter](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/OHAI.md) covers CT request export and result import. File exchange works independently of the local models.

Set `OPENHEALTH_MODEL_DIR` to your own directory containing the model archives and detector file. Run `npm run models:prepare` with 7-Zip available as `7z`. This extracts the legacy split archives into the ignored `local-models/` directory. The model weights are not added to the web build. In **로컬 ONNX 분석** choose the matching local files, set the slice range and run the job. Inference uses ONNX Runtime Web with a local WASM binary inside the worker. No remote AI endpoint is used.

| Workflow | Weights | Output |
| --- | --- | --- |
| LungMask | lungmask_r231.onnx | Binary lung mask over the selected source slices |
| LiverMask | livermask_parenchyma.onnx | Binary liver mask over the selected source slices |
| DeepOpenLung | lungmask_r231.onnx and dol_detector.onnx | Lung mask and up to 20 candidate locations in one 144 mm cube centered on the MPR crosshair |

Only calibrated L/P/H axis-aligned CT stacks up to 64 Mi voxels are accepted. Source-grid preprocessing, binary thresholding and limited-field detection differ from the legacy server's full postprocessing and tiled detector. A candidate is an unverified model output. No risk score, diagnosis, full-volume nodule screening or clinical validation is provided. Recheck the selected interval and crosshair before each run. The overlay drives region statistics, 3D rendering and STL until toggled off.

For native integration `hu` returns a source frame of little-endian float32 modality values. `segment` accepts a one-byte binary XYZ mask with X varying fastest. Set `segmented` to true on render, stats and stl commands. Each series has its own mask within a combined budget of 64 Mi voxels. Use `segment_bytes` for a whole mask or inclusive start/end range and `clear_segment` to release one series. Swift exposes these through `ImagingSession`. The Apple host supplies its own inference runtime.

Browser tests use synthetic DICOM, mock DICOMweb endpoints and small deterministic ONNX tensor graphs. They do not contact a real PACS, evaluate the clinical weights or exercise an iOS device. Server-side study editing and annotation storage, full multi-organ labeling, AI chat and automated reports remain outside this viewer.
