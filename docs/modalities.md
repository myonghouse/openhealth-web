# X-ray, PET/CT and MR angiography

In **의료 영상**, select **다중 검사 예제** for the synthetic CT, PET, projection X-ray, MRA and reference MR. This opens a new in-memory session. Save existing review markings first. For DICOM files, open all related series together or use **병변 검토 → 검사 추가** before returning to the viewer.

![Synthetic CT and PET on different voxel grids](fusion.png)

## X-ray

Select a DX or CR image. The panel shows projection, laterality, photometric interpretation and presentation intent when available. A detector pitch may preserve the display aspect ratio without establishing patient magnification. The viewer uses pixels for distance unless Pixel Spacing is available and calibration is indicated or differs from detector spacing. Verify the calibration plane. See [DICOM PS3.3 §10.7](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_10.7.html).

The [decoder](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/decode.rs) interprets signed stored values, rescale or a Modality LUT, and separates padding before the transformation. **자동 창 1–99%** samples up to 65,536 positions on the current source frame and excludes marked radiographic padding. The first embedded VOI LUT is available alongside window pairs and linear, exact linear and sigmoid curves. With no window pair, the embedded table takes precedence. MONOCHROME1 and manual inversion are applied after mapping. **윤곽 강조** is a display filter. For-processing images can require vendor-specific processing. Presentation states, calibrated display hardware and mammography quality assurance are outside this implementation. See [Modality LUT](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.11.html) and [VOI LUT](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.11.2.html).

## PET and CT fusion

1. Select the CT as the base. Under **PET/CT 융합**, choose a compatible PT series. Adjust the color scale bounds and blend. Zero opacity leaves the CT unchanged. Select **원본 단면** to turn fusion off.
2. Inspect axial or MPR views. **픽셀 값** reports the source sample and the interpolated value. **원형 ROI** reports the source summary plus the other grid's interpolated mean, maximum and covered sample count. These are samples on the CT grid. A resampled maximum may differ from the maximum on native PET voxels. The original PET series is also available directly with a heat palette and rotating MIP.
3. Verify alignment manually. The [transform](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/fusion.rs) requires matching nonempty patient, study and frame identifiers, matching issuer strings and compatible spatial stacks. Missing issuers can compare equal. It maps pixel centers using the [DICOM image plane](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.6.2.html), then uses trilinear interpolation. Outside the target extent, the CT stays visible and the paired measurement is null. This does not correct motion or register separate frames of reference.
4. The viewer displays rescaled source units. BQML remains Bq/mL. For GML, the SUV type is taken from metadata with BW as the DICOM default when absent. There is no automatic SUV conversion from injected dose, counts or Bq/mL. See [PET Series Module](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.8.9.html).

## MR and MRA

![Maximum intensity projection of a synthetic branching structure](mra.png)

Choose the synthetic MRA or an eligible MR stack. **연속 단면 투영** computes maximum, minimum or mean intensity over every slice in the selected neighborhood. Select the radius on either side of the current plane and scroll. Bounds clip at the first and last slice. The pane displays the actual inclusive interval. Use single-slice mode for measurements. **MRA 회전 MIP** opens the existing sampled 3D projection, where thin structures may be missed.

**MR 차감** subtracts a manually chosen reference from the current source image. Verify acquisition order, contrast, geometry and signal scaling first. Negative differences and out-of-field samples are black in the default display. The viewer separates phase and magnitude when the relevant tags identify them. It does not perform phase unwrapping, flow quantification or motion compensation.

## Apple and WebAssembly

Both call the same Rust engine. In [ImagingSession](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/apple/Sources/OpenHealthImaging/ImagingSession.swift) send each command to execute as JSON. The [worker](../src/imaging/imaging.worker.ts) uses the identical zero-based commands. The first command replaces the catalog with synthetic data. Render returns RGBA8. Other examples return JSON.

```jsonl
{"op":"modalities"}
{"op":"render","series":0,"peer":1,"plane":"axial","index":80,"center":-500,"width":1600,"floor":0,"ceiling":8,"blend":0.7}
{"op":"measure","series":0,"peer":1,"plane":"axial","index":80,"mode":"circle","points":[[67,104],[71,104]]}
{"op":"auto_window","series":2,"index":0}
{"op":"render","series":2,"plane":"axial","index":0,"center":0.5,"width":1,"voi":"LINEAR_EXACT","sharpen":1}
{"op":"render","series":3,"plane":"axial","index":40,"projection":"max","radius":10,"center":450,"width":900}
{"op":"render","series":3,"peer":4,"plane":"axial","index":40,"center":450,"width":900}
```

The catalog includes peer indices, unit, windows, hasLut and radiograph. Use a positive width for LINEAR_EXACT and SIGMOID, at least one for LINEAR, or TABLE with an available embedded LUT. Choose max, min or mean with a radius of 1–128. Use hot on standalone PET or sharpen from 0 to 2 on radiographs. Spatial overlays, slab projection and segmentation are separate modes. Measurements, surface export and [longitudinal review](review.md) use the source data.

[Verification and limitations](imaging-validation.md) · [Workstation and input limits](imaging.md)
