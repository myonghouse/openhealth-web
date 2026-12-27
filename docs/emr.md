# OpenHealth EMR on the web

[Desktop](emr.png) · [Mobile](emr-mobile.png) · [Access and sign-in](access.md)

The EMR is a read-only chart. Open `/#emr`, select a patient, then use Overview, Timeline or an individual category. On narrow screens the section menu exposes the remaining categories. Open a row for its FHIR JSON. Search runs on loaded entries. The imaging workspace opens separately and does not automatically load a study from an ImagingStudy reference.

## Server contract

Use an authorized same-origin FHIR R4 endpoint. In addition to the patient directory, [TanStack Query](../src/emr/clinical.ts) requests the first search page per resource with `GET /api/fhir/{resource}?patient={id}&_count=100`. The server must enforce patient access. The client has no write path.

| Resource | Chart |
| --- | --- |
| Encounter | Visits |
| Observation | Measurements and summary values |
| Condition | Conditions |
| AllergyIntolerance | Allergies |
| MedicationRequest | Medication requests |
| DiagnosticReport | Reports |
| ImagingStudy | Study descriptions |
| ServiceRequest | Orders |

Each response must be a JSON searchset Bundle. Matched entries require distinct IDs and a matching Patient reference in subject, or patient for AllergyIntolerance. Relative Patient references and references under this origin's FHIR base are accepted. Included entries are ignored. A malformed or mismatched page fails independently. A next link or a larger total flags partial data. Use Load more or scroll in the resource view or timeline to retrieve the next page. The client checks each continuation against the same-origin FHIR endpoint, detects repeated cursors and rejects duplicate matched IDs. Each category has a limit of 10 pages or 1,000 records. Empty results do not establish absence of a condition or allergy.

The client cancels requests and clears chart state on patient or source changes. Each page has a 15 second timeout and 2 MiB limit. Refresh reloads the chart. There is no disk cache for chart data. Original statuses and values are available in the details. Display order is based on recorded resource dates and can be incomplete. For evaluation with test data only.

## Static demo

In a clean checkout with the imaging submodule, install dependencies as described in the README and run `bash scripts/build-demo.sh`. Serve the resulting directory at `/openhealth-web/`. It starts on the synthetic chart and blocks the FHIR transport. Do not put live records, local environment files, tokens or a FHIR reverse proxy on the public site. For the separate API build use `npm run build` at the origin root.
