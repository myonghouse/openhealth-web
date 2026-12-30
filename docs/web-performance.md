# Web rendering and input performance

## Component boundaries

- [PatientSearch](../src/patients/PatientSearch.tsx) keeps the draft field and text local. Only submitting or resetting changes the active query. [PatientList](../src/patients/PatientList.tsx) owns the table model. [PatientHeader](../src/patients/PatientHeader.tsx) owns source selection, navigation and help.
- [JsonView](../src/components/JsonView.tsx) builds syntax spans when the JSON tab opens and reuses them while the text is unchanged. Resources over 100,000 characters display as plain text.
- [RangeControl](../src/imaging/RangeControl.tsx) shares numeric input handling across image controls, the review heatmap and the anatomy atlas. A formatted readout and accessible label can differ from the numeric value and visible title.
- [Rendering helpers](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/src/rendering.ts) share RGBA uploads and SVG coordinate conversion. Voxel selection stays just inside the last pixel. Contours can extend to the image boundary. [useRender](../src/imaging/useRender.ts) binds a canvas to the [frame renderer](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/src/frames.ts), which coalesces requests and hides stale slices until their replacement is ready. Preview images and viewports reuse canvas storage when dimensions match.
- Each plane's serialized render command includes its pixel dependencies. For example, MIP reacts to window changes and the mesh reacts to surface smoothing. Unmasked slices ignore density limits. Update [the regression cases](../tests/rendering.spec.ts) when introducing a new WASM display option.

## Imaging regression checks

Use `npm run test:imaging` for the [library cases](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/test/library.test.mjs). Use `npm test` for the browser integration suite, including [series switching and interrupted edits](../tests/review-rounds.spec.ts) and [video and atlas controls](../tests/workstation.spec.ts).

| Interaction | Required behavior |
| --- | --- |
| Window drag or rapid projection changes | Keep one active draw and the latest replacement. A preview can remain visible while measurement and PNG export wait for the final frame. |
| Cancel after a frame finishes | Revoke readiness once. Older subscriptions cannot cancel a newer draw. |
| Switch between two synthetic CT series and back | Issue two preview requests in total. Loading another study starts with a fresh cache. |
| Evict an unfinished preview | Concurrent callers share the pending request, even when the cache is too small for the result. |
| Loop a trimmed cine sequence | Exclude the gap to the first frame outside the selected interval. |
| Seek and immediately switch series | Restore the live position and speed when returning. |
| Change slice or lose pointer capture while marking | Discard the draft and leave saved contours unchanged. |
| Repeat a saved camera angle | Treat yaw and pitch differences under half a degree as equivalent, including across the yaw boundary. |
| Fail during WebGL setup or clip a translucent layer | Release partially built resources. On success, render and pick either side of a cut primitive. |
| Change muscle opacity from 100 to 1 | Reuse the grouped structure list. At zero, recompute bounds using remaining layers and clear muscle activation. |

## Reproduce the browser benchmark

Use the default API build without authentication settings. Run `npm run build` followed by `npm run bench:web`. Set `PW_CHANNEL=chrome` to use installed Chrome. The [benchmark](../scripts/web-benchmark.mjs) starts a local preview, intercepts the synthetic FHIR request and loads the CT phantom.

| Local Chrome workload | Before | After |
| --- | ---: | ---: |
| 16 input events with the patient summary visible | 12.3 ms | 0.8 ms |
| 16 input events with the JSON tab visible | 51.8 ms | 0.7 ms |
| Extra axial renders for eight threshold changes with highlighting off | 8 | 0 |
| Axial renders when enabling highlighting with the new threshold | 1 | 1 |

Each timing is the median of seven batches after two warm-ups in one local run per build. The synthetic JSON display contained 61,829 characters. Both builds made one Patient request. The timing measures synchronous event dispatch and UI processing. It excludes paint, network and automation latency. These results do not estimate end-to-end viewer speed or performance on other hardware.
