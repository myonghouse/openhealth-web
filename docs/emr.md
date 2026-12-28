# OpenHealth EMR on the web

[Desktop](emr.png) · [Dark mode](emr-dark.png) · [Mobile](emr-mobile.png) · [Access and sign-in](access.md)

The FHIR chart is read-only. Open `/#emr`, select a patient, then use Overview, Timeline or an individual category. On narrow screens the section menu exposes the remaining categories. Open a row for its FHIR JSON. Search runs on loaded entries. The imaging workspace opens separately and does not automatically load a study from an ImagingStudy reference.

## Independent server records

Open `/#clinical` to enter the authorized server patient ID without loading a FHIR directory. In the API chart, the database icon uses the selected ID directly. Use that shortcut only when the two systems share the same identifier namespace. Check the ID before reading or saving. The public sample build excludes server operations.

Configure the existing OAuth provider to request `emr.read` and, for editing, `emr.write`. The access JWT must include the correct audience and an `emr_patients` array. Forward same-origin POST requests to `/api/emr/v1/read` and `/api/emr/v1/append` to the Spring gateway. The gateway invokes Protobuf gRPC. Choose CUSTOM to enter local fields. Review [workflow coverage](emr-coverage.md).

## Visit drafts

Open the notebook button beside Refresh. Drafts are held only in this page's memory and isolated by patient. Changing source, leaving the workspace or reloading clears them. They are separate from chart entries and never sent to the server. Do not rely on drafts for patient care.

Use Appointment to check in, start and complete a visit. Record SOAP notes, measurements, allergy and medication history, or a manual prescription review. Lab and imaging drafts support result entry and acknowledgment. Referrals, goals and follow-ups can be marked complete. [Coverage and outstanding requirements](emr-coverage.md).

## Navigating the chart

On desktop, use the left sidebar for workspace links and chart shortcuts. Collapse the patient list beside the patient name for a wider chart. In a compact window, use **More** for additional categories. The chart follows the system appearance. The allergy heading opens the full allergy list.

Overview and Trends show the three most recent distinct measurement labels from loaded final, amended or corrected observations. Each sparkline uses up to 24 dated numeric readings for the same label, first coding and unit, spaced by time. Components, thresholds and text values are shown without a graph. Each graph has its own scale. Open a card and expand **Recent readings** to select a date and inspect its FHIR JSON. These are loaded observations only. Check the partial results indicator and open Trends to load additional pages.

## Server contract

Use an authorized same-origin FHIR R4 endpoint. In addition to the patient directory, [TanStack Query](../src/emr/clinical.ts) requests the first search page per resource with `GET /api/fhir/{resource}?patient={id}&_count=100`. The server must enforce patient access. The FHIR client has no write path.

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

## Clinic desk

Choose the receipt icon on the API chart or standalone clinical page. Enter the independently verified payer ID and read the desk. The two additional same-origin routes are POST `/api/emr/v1/desk/read` and POST `/api/emr/v1/desk/append`. Configure separate desk permissions as described in [workflow coverage](emr-coverage.md). Only use the chart shortcut when both systems share a patient ID namespace.

Open a visit, start it, record coverage and add individual charges before finishing. Use the checkout stage to record collections, refunds, insurance review and preparation. Reconcile the outstanding balance before closing. A historical receipt opens a read-only snapshot. Refresh the live ledger after a conflict.
