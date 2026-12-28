# Outpatient EMR coverage

This inventory uses [USCDI v5](https://healthit.gov/wp-content/uploads/2025/03/USCDI-Version-5-July-2024-Final.pdf) for clinical data classes and [ONC order entry](https://healthit.gov/wp-content/uploads/2025/05/Computerized-provider-order-entry-CPOE-medications.pdf) for medication, laboratory and imaging workflows. It describes the clients and makes no certification claim.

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
| Accounting | Local KRW ledger and statements | Pending |
| Exchange | FHIR search, JSON, identity-confirmed import, PDF | Authenticated FHIR read and JSON |
| Storage | Single-user local vault or demo | Drafts in page memory only |

## Open requirements

Shared clinical writes need patient-scoped authorization, durable audit history, concurrency control, sign-off, correction and downtime recovery. Pending scope includes structured coding and reconciliation, interaction checking, routed orders and prescriptions, consent, patient access and messaging, quality reporting, inpatient administration, nursing flowsheets and jurisdiction-specific certification. No clinical decisions or submissions are automated.
