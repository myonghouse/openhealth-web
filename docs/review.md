# Longitudinal image review

Open **의료 영상 → 병변 검토**. The default two CT series are synthetic. Select the earlier date under **비교 검사**. On slice 81, mark the small round feature in the left half of each image. Extend both ranges to slices 80–82, link the marks and choose **평균 편차**.

![Two dates of a synthetic CT with paired reference slices, editable outlines and deviation heatmaps](review.png)

## Compare studies

- Open the reference study in the [viewer](imaging.md). Inside review, choose **검사 추가** for local DICOM files or a ZIP, or **PACS 추가** for DICOMweb. An incomplete or duplicate import leaves the current catalog intact. Opening a new study from the main viewer starts over.
- Comparison requires a nonempty, matching Patient ID and matching issuer strings. Two missing issuers compare equal. Verify identity, anatomy, laterality, sequence and orientation manually. The worker returns a session-local group number instead of the identifiers. Dates come from Study Date when available.
- Each pane shows up to seven neighboring frames. Click a thumbnail, scroll, use the slider or play the active series. Choose corresponding slices manually before **현재 위치 연동**. Movement is relative to those anchors, scaled by slice spacing when both stacks have spatial calibration. Other series step frame by frame. There is no automatic registration or motion correction.
- Drag an ellipse, rectangle or freehand contour. Choose **선택·수정** to move the shape or drag its handles. Set a name, review state, notes and inclusive range. One outline applies unchanged across that range. The original DICOM pixels remain unchanged. A local detector candidate can also initialize an editable region.
- Select one marking in each pane and choose **두 표시를 같은 부위로 연결**. **추적 이력** lists linked marks by study date. Click a date to revisit its anchor. The two plots use independent vertical scales. Click a bar to visit its slice. Linking is manual and does not establish that two structures correspond.
- **표시 저장** writes the findings, notes, signal bands, coordinates and links as local JSON. Reopen all referenced series before **불러오기**. This replaces the current findings after confirmation and supports undo. Reopening requires matching ordered instance and geometry fingerprints. Missing required UIDs prevent export. No automatic persistence or PACS annotation upload occurs. Treat all exports and free text as sensitive.

## Reading the overlays

| Mode | Color meaning |
| --- | --- |
| 신호 강도 | Relative value across each display window, restricted to the selected region when present. |
| 평균 편차 | Absolute distance from that frame’s region mean, from zero to three standard deviations. Values beyond the range saturate. |
| 범위 강조 | Pixels inside the selected region and inclusive signal band. |

These are descriptive overlays for research. They do not estimate disease probability. The profile reports mean, standard deviation, minimum and maximum in the displayed units. Check the unit label, especially for MR signal and color luminance. Acquisition settings and display windows can differ between series.

Calibrated outlines show area in mm². Otherwise the viewer reports pixel count. Ultrasound region calibration requires a single full-frame region with both axes in centimetres when standard pixel spacing is absent. Color cine and repeated phases stay in acquisition order. Only aligned, uniformly spaced grayscale stacks support volume estimates and 3D. With at least two selected slices, **영역 3D 보기** renders voxels inside both the outline and the signal band. **영역 STL** exports the cropped binary surface in local coordinates. Its bounds depend on the chosen outline, interval and thresholds. It has no patient-space transform.

## Shared engine

[review.rs](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/src/review.rs) runs in the browser worker and Apple ImagingSession. Indices start at zero. The following JSON commands work after demo. The region uses pixel-edge coordinates and tests pixel centers. Use two opposing corners for rect or ellipse, or an ordered polygon with at most 256 points.

```json
{"op":"profile","series":0,"region":{"shape":"ellipse","points":[[55,88],[83,124]],"first":79,"last":81},"threshold":-100,"upper":200}
```

- **profile** returns frames, pixel count per outline, optional area, selected voxel count and optional mL.
- **review** takes the same fields plus index, center, width, mode (off, signal, deviation or band) and opacity from 0 to 1. It returns RGBA8. Use size 0 for the source dimensions or a smaller width for a thumbnail.
- **roi3d** adds size, yaw and pitch and returns a square RGBA8 buffer. **roi_stl** returns a binary STL for the same subset.
- Start a staged import with **history_begin**, issue **history_add** once per binary file, then **history_commit**. Send **history_cancel** on failure. The returned catalog adds series without renumbering previous ones.

[Browser tests](../tests/review.spec.ts) exercise synthetic CT, enhanced MR and ultrasound. These fixtures provide software checks only. No clinical validation is implied.
