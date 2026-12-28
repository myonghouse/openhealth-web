// Generated from hl7.fhir.r4.core#4.0.1 by contracts/check.py. Do not edit.
pub(super) fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !matches!(id, "." | "..")
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'.')
}
