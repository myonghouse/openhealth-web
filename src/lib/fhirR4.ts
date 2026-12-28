// Generated from hl7.fhir.r4.core#4.0.1 by contracts/check.py. Do not edit.
export const resources = [
  "Encounter",
  "Observation",
  "Condition",
  "AllergyIntolerance",
  "MedicationRequest",
  "DiagnosticReport",
  "ImagingStudy",
  "ServiceRequest",
] as const;
export const patientField = {
  Encounter: "subject",
  Observation: "subject",
  Condition: "subject",
  AllergyIntolerance: "patient",
  MedicationRequest: "subject",
  DiagnosticReport: "subject",
  ImagingStudy: "subject",
  ServiceRequest: "subject",
} as const;
export const patientSearch = "patient";
export const idPattern = /^[A-Za-z0-9\-\.]{1,64}$/;
export const r4Versions = ["4.0", "4.0.0", "4.0.1"];
