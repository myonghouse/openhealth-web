# OpenHealth Web

[![Build](https://github.com/openhealth-fhir/openhealth-web/actions/workflows/build.yml/badge.svg)](https://github.com/openhealth-fhir/openhealth-web/actions/workflows/build.yml)

A Korean and English React and TypeScript client for OpenHealth EMR, FHIR R4 and local medical imaging. It uses shadcn/ui, Tailwind CSS and a Rust patient index shared by WebAssembly and Swift. [Desktop preview](docs/desktop.png) · [Mobile preview](docs/mobile.png)

[Language selection, Keycloak SSO and OAuth 2.0 setup](docs/access.md) · [English viewer](docs/workstation-en.png)

## OpenHealth EMR

[Open the synthetic demo](https://openhealth-fhir.github.io/openhealth-web/) · [Chart and FHIR contract](docs/emr.md) · [Dark mode](docs/emr-dark.png) · [Mobile preview](docs/emr-mobile.png)

Open `/#emr` for a read-only patient chart, measurement trends, allergy history, orders, reports and a searchable timeline. The public demo uses fictional records only. The API build uses the configured session.

![OpenHealth EMR with synthetic records](docs/emr.png)

## Get the source

The [imaging repository](https://github.com/openhealth-fhir/openhealth-lib-imaging) is pinned at `imaging/`. It supplies the Rust engine, atlas, Apple bindings and the local npm dependency `@openhealth/imaging`.

```sh
git clone --recurse-submodules https://github.com/openhealth-fhir/openhealth-web.git
cd openhealth-web
```

For an existing checkout, run `git submodule update --init --recursive` before `npm ci`. Repeat the update after pulling a change to the pinned revision.

## Start the client

Use Node 24 with npm, Rust stable, rustup and wasm-pack. The SDK tests also require Python 3.9+. Run these commands in `openhealth-web`.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked   # only when wasm-pack is missing
npm ci
npm run demo
```

The demo starts with 18 fictional records. The source menu changes between sample data and the server and discards the previous worker. Use `npm run dev` to start directly in API mode. Vite forwards FHIR, EMR, measurements and DICOMweb to the sibling `openhealth-app-api` at `http://127.0.0.1:8087` by default. Set `EMR_PROXY` for a different API origin. The API requires an authorized bearer token from the browser or a trusted gateway. For a separate FHIR server run `FHIR_PROXY=http://127.0.0.1:9000 npm run dev`. The API server is a separate service.

| Action | HTTP request |
| --- | --- |
| List or search by name | `GET /api/fhir/Patient` with optional `name` |
| Search by identifier | `GET /api/fhir/Patient?identifier=...` |
| Read by ID or select a row | `GET /api/fhir/Patient/{id}` |

The UI opens with the first search result. Selecting a row requests its current Patient resource. Search uses the server's matching rules. Sample data is never substituted for an API response.

## Medical imaging

The [imaging library](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/README.md) exposes reusable DICOM presentation, WebGL anatomy and [offline CT analysis exchange](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/sdk/OHAI.md) modules. Run `npm run test:imaging` to build and test them independently.

Open **의료 영상** or visit `/#imaging` directly. The [DICOM workstation](docs/imaging.md) starts with a synthetic thorax. Its separate Rust engine runs in a dedicated Web Worker and in the Apple package through `ImagingSession`. Local viewing works offline after asset loading. Use the PACS panel for an optional same-origin DICOMweb service. Open **3D 해부학** or `/#anatomy` for the [skeletal and muscular atlas](docs/anatomy.png). [Viewer preview](docs/imaging.png)

Choose **병변 검토** to mark a region, compare dated CT, MR or ultrasound series, inspect neighboring slices and signal heatmaps, or export a local 3D surface. [Review workflow](docs/review.md) · [Synthetic comparison](docs/review.png)

[Series previews and cine controls](docs/workstation.md) · [Workstation screenshot](docs/workstation.png) · [Atlas and DICOM benchmarks](docs/workstation.md#performance-measurements)

Open **다중 검사 예제** for [X-ray, PET/CT fusion and MR angiography](docs/modalities.md). [Verification and performance](docs/imaging-validation.md)

## Data flow

[TanStack Router](src/routes.tsx) loads the patient directory, EMR, imaging viewer and anatomy atlas on demand after the access gate opens. Existing `#imaging` and `#anatomy` bookmarks and sign-in return paths still work. Search terms and patient IDs stay out of navigation state.

[TanStack Query](src/patients/usePatients.ts) manages submitted patient directory requests. Keys contain only the data source and a local revision under the patient namespace. Cancellation reaches the [worker](src/patients.worker.ts) through a numbered message. Repeated searches are explicit, with no automatic retry or focus refresh. Leaving the patient screen, switching sources or signing out clears the scoped client and terminates the worker.

[TanStack Table](src/patients/usePatientTable.ts) handles sorting controls, stable row IDs and pagination. The available page count uses the number of matching, loaded rows. Sorting and paging within the loaded set use the active WASM index. A continuation loads the next FHIR Bundle and merges the new rows into that index.

The worker owns fetch, cancellation, the 15-second timeout and the WASM instance. Rust validates the Bundle, normalizes names and identifiers, sorts once, and indexes IDs. An unfiltered page touches only its visible rows. Filtering the sample by name or identifier scans the loaded set. The UI receives a page and one selected detail, including a formatted representation of the resource. JSON is parsed and reserialized for display, so formatting and field order can change.

Patient searches accept up to 200 pages, 16 MiB combined and 50,000 matched entries. Choose paging or infinite scrolling in the directory. When a server reports more matches than the loaded set, the UI distinguishes those counts. It does not follow foreign URLs. A source switch destroys the worker. The app writes no patient data to local storage and sends no analytics. Clipboard copying is explicit.

For deployment, serve `dist/` from `npm run build` over HTTPS with `.wasm` served as `application/wasm`. Route `/api/fhir/` to the authorized API on the same origin. The Vite proxy is for development. For a deployed client, configure the [login provider or authenticated gateway](docs/access.md). The release ZIP accepts public sign-in settings in the JSON block in index.html. The Patient client requests `application/fhir+json`. The host must enforce person access and prevent query strings or responses from entering caches and access logs. Never put secrets in Vite environment variables.

## Build artifacts

[GitHub Actions](https://github.com/openhealth-fhir/openhealth-web/actions/workflows/build.yml) builds the web client, Rust WASM modules, imaging SDK and Swift package on pushes to main and pull requests. Successful jobs retain downloadable artifacts for 14 days. Extract the Apple artifact with its directory layout intact.

The [Z-Anatomy reference model and rendered illustrations](https://github.com/openhealth-fhir/openhealth-lib-imaging/blob/master/public/atlas/NOTICE.txt) are distributed under CC BY-SA 4.0. The optional clinical model weights are excluded.

## Native integration

Build on macOS with Xcode and its iOS SDKs.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim aarch64-apple-darwin x86_64-apple-darwin
npm run apple
```

Add the local Swift package in [apple](apple/Package.swift) to Xcode after building. The script generates `apple/Artifacts/COpenHealthCore.xcframework` for arm64 iOS devices, arm64 iOS simulators and universal macOS, type-checks the iOS bindings and runs macOS XCTest. Generated binaries are ignored by Git. Rebuild after changing Rust. Minimum deployment versions are iOS 16 and macOS 13.

```swift
import Foundation
import OpenHealth

func firstPatient(in bundle: Data) async throws -> PatientDetail? {
    let index = try PatientIndex()
    try await index.load(bundle)
    let page = try await index.page(field: .name, query: "", limit: 7)
    guard let row = page.rows.first else { return nil }
    return try await index.detail(id: row.id)
}
```

The native host owns URLSession and authorization. Pass a fresh Patient response to `detail(id:response:)` for identity validation. Keep one index per authorized session and call `clear()` at logout. The Swift actor serializes access to the [C ABI](apple/include/OpenHealth.h).

## Verify

[Web rendering and input performance](docs/web-performance.md) documents component boundaries and reproducible browser measurements.

```sh
npx playwright install chromium
npm run test:imaging
npm test
npm run test:auth
npm run bench
npm run bench:web
```

With installed Chrome use `PW_CHANNEL=chrome npm test`. The tests use synthetic responses and exercise the production worker. The benchmark times the release WASM module in Node on a synthetic 10,000-patient Bundle, then measures 1,000 seven-row requests after 50 warm-ups. It excludes network, browser rendering and module startup. No JavaScript speedup is inferred from those timings.
