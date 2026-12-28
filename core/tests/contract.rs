use openhealth_core::PatientIndex;
use serde_json::{json, Value};

fn call(index: &mut PatientIndex, command: Value, input: Value) -> Value {
    serde_json::from_str(&index.execute(&command.to_string(), &serde_json::to_vec(&input).unwrap()))
        .unwrap()
}
fn load(index: &mut PatientIndex, entries: Value) -> Value {
    call(
        index,
        json!({"op":"load"}),
        json!({"resourceType":"Bundle","type":"searchset","entry":entries}),
    )
}
fn page(index: &mut PatientIndex, field: &str, q: &str, offset: usize, desc: bool) -> Value {
    call(
        index,
        json!({"op":"page","field":field,"query":q,"offset":offset,"limit":1,"descending":desc}),
        Value::Null,
    )["data"]
        .take()
}
#[test]
fn sorts_and_pages_while_retaining_all_names_and_identifiers() {
    let mut i = PatientIndex::new();
    let entries = json!([
      {"resource":{"resourceType":"Patient","id":"z"}},
      {"resource":{"resourceType":"Patient","id":"b","name":[{"given":["Test"],"family":"Person"}]}},
      {"resource":{"resourceType":"Patient","id":"a","name":[{"text":"Alias"},{"text":"A","use":"official"}],
        "identifier":[{"value":"1","system":"other"},{"value":"2","system":"https://openhealth.myong.us/id/patient"}]}},
      {"search":{"mode":"include"},"resource":{"resourceType":"Organization"}}
    ]);
    assert_eq!(load(&mut i, entries)["data"]["loaded"], 3);
    assert_eq!(page(&mut i, "name", "", 0, false)["rows"][0]["name"], "A");
    assert_eq!(
        page(&mut i, "name", "", 1, true)["rows"][0]["name"],
        "Test Person"
    );
    assert_eq!(page(&mut i, "name", "", 2, false)["rows"][0]["id"], "z");
    assert_eq!(
        page(&mut i, "name", "ALIAS", 0, false)["rows"][0]["identifier"],
        "2"
    );
    assert_eq!(page(&mut i, "identifier", "other|1", 0, false)["count"], 1);
    assert_eq!(page(&mut i, "id", "a", 1, false)["rows"], json!([]));
    assert_eq!(page(&mut i, "id", "x", 0, true)["count"], 0);
    assert_eq!(page(&mut i, "name", "", 999, true)["rows"], json!([]));
}
#[test]
fn empty_hapi_bundle_and_safe_operation_outcome() {
    let mut i = PatientIndex::new();
    let empty = json!({"resourceType":"Bundle","type":"searchset","total":0});
    assert_eq!(
        call(&mut i, json!({"op":"load"}), empty)["data"]["loaded"],
        0
    );
    let outcome = json!({"resourceType":"OperationOutcome","issue":[{"code":"not-found","diagnostics":"redacted"}]});
    assert_eq!(
        call(&mut i, json!({"op":"inspect","id":"a"}), outcome),
        json!({"error":"not_found"})
    );
}
#[test]
fn failed_load_clears_prior_index_and_rejects_duplicates() {
    let mut i = PatientIndex::new();
    let entry = json!({"resource":{"resourceType":"Patient","id":"test"}});
    load(&mut i, json!([entry]));
    assert_eq!(load(&mut i, json!([entry, entry]))["error"], "duplicate_id");
    assert_eq!(
        call(&mut i, json!({"op":"detail","id":"test"}), Value::Null)["error"],
        "not_found"
    );
    assert_eq!(
        load(
            &mut i,
            json!([{"resource":{"resourceType":"Patient","id":".."}}])
        )["error"],
        "invalid_id"
    );
    assert_eq!(
        load(&mut i, json!([{"resource":{"resourceType":"Observation"}}]))["error"],
        "invalid_patient"
    );
}
#[test]
fn read_checks_identity_and_preserves_extensions() {
    let mut i = PatientIndex::new();
    let patient = json!({"resourceType":"Patient","id":"p","extension":[{"url":"urn:test","valueString":"예시"}]});
    assert_eq!(
        call(
            &mut i,
            json!({"op":"inspect","id":"other"}),
            patient.clone()
        )["error"],
        "id_mismatch"
    );
    let result = call(&mut i, json!({"op":"inspect","id":"p"}), patient.clone());
    assert_eq!(
        serde_json::from_str::<Value>(result["data"]["json"].as_str().unwrap()).unwrap(),
        patient
    );
}

#[test]
fn append_merges_search_pages_and_rejects_duplicate_ids_atomically() {
    let mut i = PatientIndex::new();
    let patient =
        |id: &str| json!({"resource":{"resourceType":"Patient","id":id,"name":[{"text":id}]}});
    let append = |i: &mut PatientIndex, rows: Value| {
        call(
            i,
            json!({"op":"append"}),
            json!({"resourceType":"Bundle","type":"searchset","total":5,"entry":rows}),
        )
    };
    assert_eq!(append(&mut i, json!([]))["error"], "invalid_query");
    load(&mut i, json!([patient("b"), patient("d")]));
    assert_eq!(
        append(&mut i, json!([patient("e"), patient("a"), patient("c")]))["data"],
        json!({"loaded":5,"total":5})
    );
    assert_eq!(
        append(&mut i, json!([patient("f"), patient("d")]))["error"],
        "duplicate_id"
    );
    for (offset, id) in ["a", "b", "c", "d", "e"].iter().enumerate() {
        let item = page(&mut i, "name", "", offset, false);
        assert_eq!(item["rows"][0]["id"], *id);
        assert_eq!(item["loaded"], 5);
        assert_eq!(page(&mut i, "id", id, 0, false)["rows"][0]["id"], *id);
    }
    assert_eq!(page(&mut i, "name", "", 0, true)["rows"][0]["id"], "e");
}

#[test]
fn cached_matches_follow_page_order_and_invalidate_after_append_and_clear() {
    let mut i = PatientIndex::new();
    let entry = |id: &str| json!({"resource":{"resourceType":"Patient","id":id,"name":[{"text":format!("Kim {id}")}]}});
    load(&mut i, json!([entry("b"), entry("c")]));
    assert_eq!(page(&mut i, "name", "kim", 0, false)["rows"][0]["id"], "b");
    assert_eq!(page(&mut i, "name", "kim", 0, true)["rows"][0]["id"], "c");
    call(
        &mut i,
        json!({"op":"append"}),
        json!({"resourceType":"Bundle","type":"searchset","entry":[entry("a")]}),
    );
    assert_eq!(page(&mut i, "name", "kim", 0, false)["rows"][0]["id"], "a");
    assert_eq!(page(&mut i, "identifier", "kim", 0, false)["count"], 0);
    assert_eq!(page(&mut i, "name", "kim", 1, true)["rows"][0]["id"], "b");
    call(&mut i, json!({"op":"clear"}), Value::Null);
    assert_eq!(page(&mut i, "name", "kim", 0, false)["count"], 0);
}
