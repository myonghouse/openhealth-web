//! Stateful Patient search index shared by the Web Worker and the Swift package.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
mod ffi;

// Preserve the combined Apple library's existing imaging ABI.
#[cfg(not(target_arch = "wasm32"))]
pub use openhealth_imaging::ffi as imaging_ffi;

const MAX_BYTES: usize = 16 * 1024 * 1024;
const MAX_ROWS: usize = 50_000;
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Serialize)]
struct Summary {
    id: String,
    name: String,
    identifier: String,
    birth: String,
    gender: String,
    active: Option<bool>,
}

struct Patient {
    row: Summary,
    search_name: String,
    identifiers: Vec<String>,
    resource: Value,
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("").trim()
}

fn elements(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !matches!(id, "." | "..")
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'.')
}

fn name_of(name: &Value) -> String {
    let label = text(&name["text"]);
    if !label.is_empty() {
        return label.into();
    }
    elements(&name["given"])
        .iter()
        .map(text)
        .chain([text(&name["family"])])
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

impl Patient {
    fn parse(resource: Value) -> Result<Self> {
        if resource["resourceType"] != "Patient" {
            return Err("invalid_patient");
        }
        let id = resource["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .ok_or("invalid_id")?;
        let names = elements(&resource["name"]);
        let name = names
            .iter()
            .filter(|n| n["use"] == "official")
            .chain(names)
            .map(name_of)
            .find(|n| !n.is_empty())
            .unwrap_or_default();
        let identifiers = elements(&resource["identifier"]);
        let primary = identifiers
            .iter()
            .filter(|v| !text(&v["value"]).is_empty())
            .min_by_key(|v| v["system"] != "https://openhealth.myong.us/id/patient");
        let row = Summary {
            id: id.into(),
            name,
            identifier: primary.map(|v| text(&v["value"])).unwrap_or("").into(),
            birth: text(&resource["birthDate"]).into(),
            gender: text(&resource["gender"]).into(),
            active: resource["active"].as_bool(),
        };
        let search_name = names
            .iter()
            .map(name_of)
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        let identifiers = identifiers
            .iter()
            .flat_map(|v| {
                let value = text(&v["value"]);
                [
                    value.to_owned(),
                    format!("{}|{}", text(&v["system"]), value),
                ]
            })
            .collect();
        Ok(Self {
            row,
            search_name,
            identifiers,
            resource,
        })
    }

    fn detail(&self) -> Value {
        let r = &self.resource;
        let phone = elements(&r["telecom"])
            .iter()
            .find(|t| t["system"] == "phone")
            .map(|t| text(&t["value"]));
        let address = &r["address"][0];
        let location = if text(&address["text"]).is_empty() {
            ["state", "city", "district"]
                .iter()
                .map(|k| text(&address[*k]))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            text(&address["text"]).to_owned()
        };
        json!({"row":self.row,"phone":phone,"address":location,"updated":text(&r["meta"]["lastUpdated"]),
            "identifiers":elements(&r["identifier"]).iter().map(|i|json!({"system":text(&i["system"]),"value":text(&i["value"])})).collect::<Vec<_>>(),
            "json":serde_json::to_string_pretty(r).unwrap()})
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Command {
    Load,
    Append,
    Page {
        field: Field,
        query: String,
        offset: usize,
        limit: usize,
        descending: bool,
    },
    Detail {
        id: String,
    },
    Inspect {
        id: String,
    },
    Clear,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Field {
    Name,
    Identifier,
    Id,
}

#[derive(Default)]
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct PatientIndex {
    patients: Vec<Patient>,
    by_id: HashMap<String, usize>,
    total: usize,
    bytes: usize,
}

fn parse(data: &[u8]) -> Result<Value> {
    if data.len() > MAX_BYTES {
        return Err("too_large");
    }
    let resource: Value = serde_json::from_slice(data).map_err(|_| "invalid_json")?;
    if resource["resourceType"] == "OperationOutcome" {
        return Err(match text(&resource["issue"][0]["code"]) {
            "not-found" => "not_found",
            "forbidden" | "security" => "denied",
            _ => "outcome",
        });
    }
    Ok(resource)
}

fn patient_order(a: &Patient, b: &Patient) -> std::cmp::Ordering {
    a.row
        .name
        .is_empty()
        .cmp(&b.row.name.is_empty())
        .then_with(|| a.row.name.cmp(&b.row.name))
        .then_with(|| a.row.id.cmp(&b.row.id))
}
impl PatientIndex {
    fn load(&mut self, data: &[u8]) -> Result<Value> {
        *self = Self::default();
        let mut bundle = parse(data)?;
        if bundle["resourceType"] != "Bundle" || bundle["type"] != "searchset" {
            return Err("invalid_bundle");
        }
        let entries = match bundle.get_mut("entry").map(Value::take) {
            None => Vec::new(),
            Some(Value::Array(v)) => v,
            _ => return Err("invalid_bundle"),
        };
        if entries.len() > MAX_ROWS {
            return Err("too_large");
        }
        let mut patients = Vec::with_capacity(entries.len());
        for mut entry in entries {
            if entry["search"]["mode"] == "include" {
                continue;
            }
            let resource = entry.get_mut("resource").ok_or("invalid_bundle")?.take();
            patients.push(Patient::parse(resource)?);
        }
        let total = match bundle.get("total") {
            Some(n) => usize::try_from(n.as_u64().ok_or("invalid_bundle")?)
                .map_err(|_| "invalid_bundle")?,
            None => patients.len(),
        };
        if total < patients.len() {
            return Err("invalid_bundle");
        }
        patients.sort_unstable_by(patient_order);
        let by_id: HashMap<_, _> = patients
            .iter()
            .enumerate()
            .map(|(i, p)| (p.row.id.clone(), i))
            .collect();
        if by_id.len() != patients.len() {
            return Err("duplicate_id");
        }
        *self = Self {
            patients,
            by_id,
            total,
            bytes: data.len(),
        };
        Ok(json!({"loaded":self.patients.len(),"total":total}))
    }

    // Validate the incoming page before touching the active search. The
    // payloads of earlier pages are never parsed or copied back to JavaScript.
    fn append(&mut self, data: &[u8]) -> Result<Value> {
        if self.bytes == 0 {
            return Err("invalid_query");
        }
        if data.len() > MAX_BYTES - self.bytes {
            return Err("too_large");
        }
        let mut page = Self::default();
        page.load(data)?;
        let count = self.patients.len() + page.patients.len();
        if count > MAX_ROWS {
            return Err("too_large");
        }
        if page.by_id.keys().any(|id| self.by_id.contains_key(id)) {
            return Err("duplicate_id");
        }
        // Merge already sorted runs in linear time. Reuse existing ID keys.
        let mut merged = Vec::with_capacity(count);
        let mut left = std::mem::take(&mut self.patients).into_iter().peekable();
        let mut right = page.patients.into_iter().peekable();
        while let (Some(a), Some(b)) = (left.peek(), right.peek()) {
            if patient_order(a, b).is_lt() {
                merged.push(left.next().unwrap());
            } else {
                merged.push(right.next().unwrap());
            }
        }
        merged.extend(left);
        merged.extend(right);
        self.by_id.extend(page.by_id);
        for (i, p) in merged.iter().enumerate() {
            *self.by_id.get_mut(&p.row.id).unwrap() = i;
        }
        self.patients = merged;
        self.total = self.total.max(page.total).max(count);
        self.bytes += page.bytes;
        Ok(json!({"loaded":count,"total":self.total}))
    }

    fn run(&mut self, command: Command, data: &[u8]) -> Result<Value> {
        match command {
            Command::Load => self.load(data),
            Command::Append => self.append(data),
            Command::Clear => {
                *self = Self::default();
                Ok(Value::Null)
            }
            Command::Inspect { id } => {
                let patient = Patient::parse(parse(data)?)?;
                if patient.row.id != id {
                    return Err("id_mismatch");
                }
                Ok(patient.detail())
            }
            Command::Detail { id } => self
                .by_id
                .get(&id)
                .map(|i| self.patients[*i].detail())
                .ok_or("not_found"),
            Command::Page {
                field,
                query,
                offset,
                limit,
                descending,
            } => {
                if !(1..=100).contains(&limit) || query.len() > 1024 {
                    return Err("invalid_query");
                }
                let q = query.trim();
                let loaded = self.patients.len();
                let mut rows = Vec::with_capacity(limit);
                let at = |i: usize| &self.patients[if descending { loaded - 1 - i } else { i }];
                // Paging a sorted search set touches only the visible rows, even near its end.
                let count = if q.is_empty() {
                    rows.extend((offset..loaded).take(limit).map(|i| &at(i).row));
                    loaded
                } else if matches!(field, Field::Id) {
                    if let Some(&i) = self.by_id.get(q) {
                        if offset == 0 {
                            rows.push(&self.patients[i].row);
                        }
                        1
                    } else {
                        0
                    }
                } else {
                    let folded = q.to_lowercase();
                    let mut count = 0;
                    for p in (0..loaded).map(at) {
                        let matched = match field {
                            Field::Name => p.search_name.contains(&folded),
                            Field::Identifier => p.identifiers.iter().any(|v| v == q),
                            Field::Id => unreachable!(),
                        };
                        if matched {
                            if count >= offset && rows.len() < limit {
                                rows.push(&p.row);
                            }
                            count += 1;
                        }
                    }
                    count
                };
                Ok(json!({"rows": rows, "count": count, "loaded": loaded, "total": self.total}))
            }
        }
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl PatientIndex {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn execute(&mut self, request: &str, payload: &[u8]) -> String {
        let result = serde_json::from_str(request)
            .map_err(|_| "invalid_query")
            .and_then(|command| self.run(command, payload));
        match result {
            Ok(data) => json!({"data":data}),
            Err(code) => json!({"error":code}),
        }
        .to_string()
    }
}
