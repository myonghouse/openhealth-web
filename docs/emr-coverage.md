# Outpatient EMR coverage

This inventory uses [USCDI v5](https://healthit.gov/wp-content/uploads/2025/03/USCDI-Version-5-July-2024-Final.pdf) for clinical data classes and [ONC order entry](https://healthit.gov/wp-content/uploads/2025/05/Computerized-provider-order-entry-CPOE-medications.pdf) for medication, laboratory and imaging workflows. It describes the clients and makes no certification claim.

## Shared server mode

Both clients can open an explicitly selected server chart. The existing JSON adapter maps requests to the ClinicalRecords gRPC service. These records use the server patient ID. Neither client automatically copies FHIR data or temporary drafts into the server.

| Workflow | Server chart in both clients |
| --- | --- |
| Patient | Profile under an authorized ID. No global search |
| Appointments | Reserve by clinician and UTC start minute, reschedule, check in, start, complete, cancel or mark no-show |
| Clinical history | Vitals with value/unit, problems, allergies, medications, immunizations, procedures, goals, devices, family and social history, care team, directives |
| SOAP | Subjective, objective, assessment, plan, finalize, append an addendum |
| Orders | Manual prescription review, lab and imaging results, acknowledge, amend and acknowledge again |
| Tasks | Referrals, follow-up and goal completion |
| Other entries | Consent and revocation, admission and discharge, medication administration, nursing, messages and reconciliation |
| Custom | CUSTOM with type, title, optional note and additional string fields such as `{"room":"A1"}` |
| Storage | Versioned event history with server author and timestamp. Refresh manually on conflict |

Messages and orders have no external delivery. Consent records do not change authorization. Nursing and medication administration are entries without workflow automation. Use a verified patient ID. These features require a configured service and identity provider.

## Clinic desk

The server desk operates on one verified patient and payer at a time. Open the desk from the integrated server sheet on Mac or the standalone clinical page on web. Enter a separate payer ID. The desk does not infer the payer from the patient. Read access requires emr.desk.read, changes also require emr.desk.write, and the token must grant both emr_patients and emr_payers.

| Operation | Implemented scope |
| --- | --- |
| Reception | Walk-in or optional appointment link, waiting, start, finish, cancellation |
| Charges | Manually verified plan and reference, itemized quantity and unit price, insurance share, non-covered share, copay and void |
| Cashier | Record partial payments by method, link partial refunds to the original entry, track outstanding balances |
| Statements | Internal receipt numbers, current statement and historical reprint |
| Insurance | Local review with diagnosis and document reference, preparation, return and re-review |
| Reconciliation | Visit close and reopen, per-pair daily service totals and KST net collections by payment method |

The desk records transactions already handled elsewhere. It does not authorize cards, check payer eligibility, submit claims or issue official receipts. No clinic-wide settlement is calculated.

## Local and FHIR modes

| Workflow | macOS EMR | Web |
| --- | --- | --- |
| Patient directory, identifiers, demographics | Register, edit, search | Search and read |
| Appointments, arrival, visits | Schedule, conflict check, reschedule, cancel, no-show, checkout | Temporary appointment and arrival stages |
| Vitals, problems, allergies, medications | Versioned chart and trends | FHIR review and separate drafts |
| Progress notes | SOAP, finalize, dated addenda | SOAP and addendum drafts |
| Immunizations, procedures, devices, goals, family and social history, care team, advance directives | Dated text entries with revision history | Text drafts |
| Medication orders | Local record after manual review | Draft with review confirmation |
| Lab and imaging | Orders, results, acknowledgment and amendment | Order, result and acknowledgment drafts |
| Referrals and follow-up | Orders and task queue | Temporary tasks |
| Accounting | Local KRW ledger and statements | Server desk only |
| Exchange | FHIR search, JSON, identity-confirmed import, PDF | Authenticated FHIR read and JSON |
| Storage | Single-user local vault or demo | Drafts in page memory only |

## Open requirements

Pending scope includes downtime recovery, verified signatures, structured coding and reconciliation workflows, interaction checking, routed orders and prescriptions, consent enforcement, a patient portal, message delivery, quality reporting, inpatient administration workflows, nursing flowsheets and jurisdiction-specific certification. No clinical decisions or submissions are automated.


## Body composition and imaging

The clinic workspace uses binary gRPC-Web under `/api/emr/v1/openhealth.clinic.v1.<Service>/<Method>`. It requires the clinic.proto contract, including ReadAttachment and acknowledgement of PDF uploads. Trends filter by metric, device and time. Adjustments are signed kilograms. Each finding can cite original DICOM instances. Select one PDF up to 3 MiB and explicitly save the draft or amendment. Earlier versions retain their own attachment references.

From the integrated chart choose Imaging and reports, select a study, then List DICOM series. Open a series in the embedded viewer or open one referenced instance. Both paths use same-origin /dicom-web. Close the viewer to return to the report. Export local ROI edits before closing. Multi-frame references require manual frame selection.

## Personal records and clinical workspaces

- [x] Open `#my-records` after OAuth sign-in with `emr.self.read`. Configure the grant in the provider and the requested scope in VITE_AUTH_SCOPE. Keep VITE_FHIR_READ_SCOPE explicit for directory users. A personal-only grant opens the personal page by default. Its Account menu controls the entire signed-in session.
- [x] With both grants, use My records in `#clinical` alongside the staff patient selector. Changing that selector does not select a different personal record. `PatientRecordsService/ReadMyRecords` takes paging parameters only. The server determines the subject and releases only permitted measurements and report summaries.
- [x] The personal and clinical paths share `src/emr/trends`. TrendChart wraps [D3 Shape](https://d3js.org/d3-shape/line) for both summary cards and body measurements. Time gaps follow elapsed time. Cards retain compatible units and codes. Measurement history preserves the submitted local offset and panel ID. The patient search cache lives in `core/src/search.rs` and stores row positions for one filter, invalidated on data changes.
- [ ] Verify real provider scope issuance, withdrawal of released records, and concurrent device sessions. Test separate users with separate browser profiles. The two views in one browser session share one identity.


## Large charts

- [x] Request up to 100 records with BodyCompositionService.List and PatientRecordsService.ReadMyRecords. The personal request contains no patient selector. Use the previous and next buttons to load another page within the same snapshot. Trends and device filters cover the displayed page. Refresh after editing.
- [x] Keep at most 100 clinical timeline entries on screen at once. Search all loaded entries.
- [ ] Verify snapshot expiry, session revocation, device memory and frame timing against a real gateway. Older servers without page metadata still return the full first response.

The scoped TanStack Query client in `src/emr/queryState.ts` clears when its owner unmounts. `useMyRecords` cancels obsolete requests. The FHIR timeline keeps the existing resource limits. Local navigation does not request more data. Run `node scripts/clinic-pages-benchmark.mjs` after compiling the synthetic fixture bindings.

## Study and report pages

- [x] Load up to 100 studies at a time. Opening a study fetches its details and first report page concurrently. Fetch DICOM series and image bytes on demand.
- [x] Browse studies and reports independently. Worklist requests include the selected study UID. Older unpaged replies are filtered locally. Keep the active study and unsaved report when moving between pages. Confirm before discarding edits when switching records.
- [x] Refresh reports after a write to obtain a fresh cursor. A selected revision outside the current page cannot be saved until it is current again.
- [ ] Verify snapshot expiration and simultaneous amendments with a live gateway.

## Preliminary and final publication

- [x] PublishPreliminary uses the saved draft revision. Issue accepts a saved draft or read-only preliminary revision when the latest worklist permits it. The server must send can_publish_preliminary and can_issue on each applicable report. Missing flags disable the respective action.
- [x] Check the exact saved content, version increase, new acknowledgement state and final signer metadata. Do not automatically retry a failed write.
- [ ] Verify concurrent finalization, authorization changes, idempotency and signature integration on a live gateway.

## Signed addenda and revision receipts

- [x] AppendAddendum sends only the report ID, revision and text when the latest worklist allows it. Preserve the input, attachments and all signed entries. Display signed entries in the report and history.
- [x] Check corrections before and after acknowledgement, consecutive addenda and late receipts. Only a receipt matching the active content_version with a recipient and timestamp counts as acknowledged.
- [ ] Verify real gateway concurrency, signing and worklist closure. Older unversioned receipts cannot confirm the current content.

## Report notification history

- [x] Record an external contact against the current content_version with a matching request_id. The client uses the time of entry and sends no message.
- [x] Show prior contacts in report history. Require the exact appended contact, unchanged earlier entries and unchanged acknowledgement details. Unversioned contacts do not count for the latest publication.
- [ ] Verify gateway deduplication, concurrent amendments and refreshed follow-up counts with live data.

## Screening results and linked follow-ups

- [x] Staff can open a screening from Follow-ups. Fetch ReadScreeningResult only on selection. Check the patient, screening revision, study UID, published report and addenda before display.
- [x] Match tasks to the screening revision or linked report content_version. Reflect scheduled and completed visits from the current follow-up list. Keep unrelated revisions in the full list.
- [ ] Verify live gateway permissions, concurrent corrections and cross-client refresh.

## Finding evidence previews

- [x] Load one windowed grayscale frame on demand with ReadFramePreview. Match patient, study, series, instance and one-based source frame. Reject mismatched point grids, missing coordinates and malformed pixel buffers.
- [x] Display numbered point labels and pixel coordinates for the selected frame. Keep the full DICOM instance viewer separate.
- [ ] Verify live PACS extraction, point transforms and automatic frame selection in the original viewer. The preview is for reference only.

## Report history and PDF replacement

- [x] Clear Keep in next version for the file being replaced and select a new PDF. Reject reuse of a removed reference from the previous version.
- [x] Compare a chosen prior revision with the saved current report. Count kept, added and removed references. Download each PDF on demand using its own revision and reference.
- [ ] Verify real file retention, authorization changes and concurrent amendments against the gateway.

## ROI review isolation

- [x] Display server annotation review metadata separately from report publication and receipt. Completing a local viewer review does not issue a clinical command.
- [x] Reject receipt display for drafts, unsigned reports and stale content.
- [ ] Check live signature verification and offline recovery.

## Body measurement identity

- [x] RecordOrMatch scopes an external test to patient, source and device across pages. Retain entered values on a match. Load the saved version only after confirmation and require a correction reason.
- [ ] Verify atomic uniqueness and conflicting edits on the real service.

## Screening measurement citations

- [x] Keep the cited version separate from a later correction. Suppress the latest values on void. Validate patient, screening, panel and measurement identity.
- [ ] Verify citation access on a live service.

## Measurement revision history

- [x] Compare a saved panel and one prior revision at a time. Check the current version, patient, panel, measurement identity, page boundary and snapshot. Preserve zero values.
- [ ] Test concurrent corrections and expired cursors with the gateway.

## My appointments

- [x] List appointments with only a self-session and page cursor. Check patient scope, state, unique IDs and offset-aware time ranges.
- [ ] Verify live revocation and implement booking changes separately.

## Patient inbox

- [x] Read self-scoped plain text messages with no staff patient selector. Validate the whole page and never acknowledge a report on view.
- [ ] Verify live session changes and release withdrawal.

## Visit confirmation requests

- [x] Confirm a completed, eligible self visit and verify the versioned receipt. Check appointments after an uncertain result.
- [ ] Verify live deduplication and issuance.

## Release history

- [x] Show self-scoped, paged release and withdrawal metadata. Reject malformed events and mixed identities.
- [ ] Verify live authorization and cursor binding.

## Self appointment actions

- [x] Offer explicit booking, rescheduling and cancellation from a validated self page. Confirm the action, bind the receipt to the offer and versions, then discard the old choices.
- [ ] Verify slot contention, replay handling, authorization and atomic moves against the live service.

## Adversarial review of features 01–35

- [x] Match desk acknowledgements to the submitted event, replay visit stages and financial changes, and verify supplied daily totals using Seoul transaction dates.
- [x] Reject mismatched follow-up reasons, visit references on open or cancelled tasks, and confirmation metadata for incomplete appointments.
- [x] Cross-client regression ran 60 Chrome and 145 Swift tests including synthetic viewer handoff.
- [ ] Check simultaneous updates, real authorization changes, device integration and PACS compatibility with an institution.

## 36 · Facility reception queue

- [x] Open the independent staff queue without a patient selection. Filter by facility, service date and optional department. Reject mixed scopes and invalid snapshots.
- [ ] Enable `emr.queue.read` on the provider and staff grant, verify facility authorization and check lock and resume on a Mac.

## 39 · Facility follow-ups and deadline alerts

- [x] List open screening and imaging follow-ups for all permitted assignees or one assignee. Validate facility, source, due date, full counts and snapshot continuity against the clinic date.
- [x] Refresh the active first page every minute. Subsequent pages retain the selected snapshot. Alerts stay in the staff view.
- [ ] Verify the staff grant `emr.followups.read`, authorization changes and overnight rollover with a live facility. No external notifications.

## Shared schema checks

- Both v1 Protobuf packages use the Buf compatibility baseline in openhealth-app-emr/contracts. Run npm test there to compare client outputs without overwriting files.
- The R4 4.0.1 registry covers eight clinical resource types. AllergyIntolerance uses patient and the other seven use subject. Patient search uses the patient parameter. JSON responses declaring R4B or R5 are rejected.
- AllergyIntolerance and ServiceRequest are read-only in the Swift browser. Unsupported extensions remain in raw JSON. Institution-specific profile validation requires the applicable implementation guide.
