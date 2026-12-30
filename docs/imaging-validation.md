# Imaging verification

The [multimodal viewer](modalities.md) is a research implementation. This review checked functional correctness and performance with synthetic inputs. It does not establish clinical equivalence, device clearance, diagnostic accuracy or production PACS interoperability.

## Defensive review

| Condition | Implemented behavior and evidence |
| --- | --- |
| Different patient, issuer, study or frame of reference | The engine requires a matching subject and nonempty study and reference UIDs. The catalog and command path both check eligibility. [Browser fixtures](../tests/modalities.spec.ts) include an unrelated patient and a different frame. |
| Different voxel spacing, origin or extent | The paired sample is interpolated in patient space. Off-grid samples remain absent and report null. [Rust checks](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/tests/clinical.rs) assert the interpolated value, coverage and a missing value beyond the PET extent. |
| Detector spacing mistaken for patient spacing | DX detector pitch preserves aspect ratio. With no confirmed patient calibration, measurements use pixels. Distinct X-ray view and side tags split the series. |
| Ambiguous MR phases | Separate image type, component, echo and temporal identifiers group distinct images. Repeated positions are excluded from spatial stacks. Known, different complex components cannot be subtracted. Unknown components still need manual verification. |
| Incorrect intensity display | Test vectors cover MONOCHROME1, fractional PET windows, rescale, Modality LUT and VOI LUT, padding mapped onto the same output as valid samples and linear versus sigmoid curves. The PT panel preserves supplied units. |
| Editing the previous frame during an asynchronous update | Source and review canvases remove their rendered marker during refresh. New measurements and source snapshots require the matching render. Cine waits for outstanding source frames. Slabs disable source annotations and measurements. |
| Accidentally combining image operations | Single-plane fusion and slab views clear competing mask settings. The engine rejects combining these views with active segmentation or masks. Derived overlays do not modify source voxels. |

### Remaining limits

- Verify identity, anatomy, laterality, timing and motion before comparing images. Matching identifiers cannot establish spatial alignment. Missing issuers can match. Non-overlapping portions and interpolation affect paired measurements.
- The display supports the first embedded VOI LUT and up to 32 window pairs. No vendor-specific raw detector reconstruction, quantitative kinetic analysis, motion correction, dose-derived SUV or automatic registration is provided. The sampled rotating MIP can miss fine structures. Exact orthogonal slab projections trade additional work for visiting every selected slice.
- Memory limits remain 128 MiB per input, 32 Mi voxels per instance and 128 Mi voxels per session. Very large enhanced series and whole-body studies can exceed them. The web worker retains the decoded study in memory. Test target-device memory limits before considering larger studies.
- The test suite uses local fixtures and a simulated PACS. No real patient data, production services, physical iOS devices, scanner-specific conformance sets or calibrated diagnostic displays were used. No penetration testing was performed.

## Reproduction

Run from openhealth-web. The [browser suite](../tests/modalities.spec.ts) uses generated Part 10 files in addition to the shared Rust phantom. [Swift checks](../apple/Tests/OpenHealthTests/ImagingTests.swift) use the same phantom and commands through the C bridge. The [Apple build](../scripts/apple.sh) assembles arm64 and x86_64 macOS, arm64 iOS and arm64 simulator slices and type-checks both iOS SDK targets. XCTest runs on macOS.

```sh
PW_CHANNEL=chrome npm test
npm run apple
cargo clippy --manifest-path imaging/Cargo.toml --locked --all-targets -- -D warnings
node scripts/modality-benchmark.mjs
```

## Previous performance baseline

For the subsequent atlas and projection improvements see [workstation measurements](workstation.md#performance-measurements).

[Benchmark](../scripts/modality-benchmark.mjs) on Apple Silicon with Node 26.15.1 and release WASM. The local pre-change and final modules alternated three times. Results are the medians of the three per-run medians and 95th percentiles, in milliseconds. Three cold calls were discarded per case. Timings include crossing the JS/WASM boundary and copying results. They exclude loading, decoding, browser compositing and transfers from the worker. A compatible earlier WASM file can be passed as the first argument for the six common workloads.

| Synthetic workload | Samples per run | Previous median / p95 | Current median / p95 |
| --- | ---: | ---: | ---: |
| CT 224 × 176 | 150 | 0.2148 / 0.2620 | 0.2188 / 0.2648 |
| Small circle statistics | 300 | 0.0341 / 0.0473 | 0.0064 / 0.0219 |
| Review without heat overlay | 100 | 0.3386 / 0.4200 | 0.2974 / 0.3824 |
| Signal thumbnail | 100 | 0.1993 / 0.2150 | 0.1905 / 0.2234 |
| 80-slice profile | 15 | 4.8756 / 5.2142 | 4.8552 / 5.1513 |
| Rotating MIP 184 × 184 | 12 | 38.5866 / 40.7392 | 39.3841 / 42.7914 |
| CT and PET fusion 224 × 176 | 60 | — | 3.4040 / 3.5407 |
| 21-slice MRA projection 160 × 160 | 30 | — | 3.6997 / 3.8556 |
| X-ray sharpening 224 × 160 | 100 | — | 0.8492 / 0.8968 |

The six common cases produced matching output checksums. Bounding the circle scan reduced its median by 81%. Skipping unused region calculations lowered the review median by 12%. The source and rotating MIP medians rose about 2%. The ray marcher is still the slowest measured path. These small synthetic timings cannot predict full-size study latency. In particular the MIP p95 uses only 12 observations per run.
