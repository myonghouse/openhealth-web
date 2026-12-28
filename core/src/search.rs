use super::{Field, Patient, PatientIndex, Result};
use serde_json::{json, Value};

// One bounded set of row positions per index. A successful append reorders
// patients and invalidates positions. Load and clear replace the whole index.
pub(super) struct Matches {
    field: Field,
    query: String,
    positions: Vec<usize>,
}
impl Matches {
    fn indices<'a>(
        cache: &'a mut Option<Self>,
        patients: &[Patient],
        field: Field,
        query: &str,
    ) -> &'a [usize] {
        if !cache
            .as_ref()
            .is_some_and(|old| old.field == field && old.query == query)
        {
            let folded = query.to_lowercase();
            let positions = patients
                .iter()
                .enumerate()
                .filter_map(|(i, p)| {
                    let matched = match field {
                        Field::Name => p.search_name.contains(&folded),
                        Field::Identifier => p.identifiers.iter().any(|v| v == query),
                        Field::Id => unreachable!(),
                    };
                    matched.then_some(i)
                })
                .collect();
            *cache = Some(Self {
                field,
                query: query.to_owned(),
                positions,
            });
        }
        &cache.as_ref().unwrap().positions
    }
}
impl PatientIndex {
    pub(super) fn page(
        &mut self,
        field: Field,
        query: &str,
        offset: usize,
        limit: usize,
        descending: bool,
    ) -> Result<Value> {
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
            let matches = Matches::indices(&mut self.matches, &self.patients, field, q);
            let count = matches.len();
            rows.extend((offset..count).take(limit).map(|i| {
                let position = if descending { count - 1 - i } else { i };
                &self.patients[matches[position]].row
            }));
            count
        };
        Ok(json!({"rows": rows, "count": count, "loaded": loaded, "total": self.total}))
    }
}
