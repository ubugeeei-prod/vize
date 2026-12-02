//! Fixed Q50 real public product requests; source preparation is not execution proof.
mod adapter;
mod fixtures;
mod host;
mod lookup;
mod observer;
mod original;
mod resident;
mod wire;

use crate::harness::{CaseRunner, CellSpec, Packet};
use fixtures::{Family, Sources};
use serde_json::Value;
use vize_l0::{Allocator, pass::NoObserver};

pub fn cells() -> Vec<CellSpec> {
    let values: Vec<CellSpec> = serde_json::from_str(include_str!("query/cells.json"))
        .expect("frozen typed Q descriptor source");
    assert_eq!(values.len(), 50);
    assert!(values.iter().all(|value| value.packet == Packet::Q));
    let ids: std::collections::BTreeSet<_> = values.iter().map(|value| value.id.as_str()).collect();
    assert_eq!(ids.len(), 50);
    values
}
fn source(spec: &CellSpec) -> String {
    spec.input
        .get("source")
        .and_then(Value::as_str)
        .expect("fixed original source")
        .to_owned()
}
pub fn execute(spec: &CellSpec, runner: &mut impl CaseRunner) -> Result<(), String> {
    let frozen = cells()
        .into_iter()
        .find(|cell| cell.id == spec.id)
        .ok_or_else(|| "unlisted Q cell".to_owned())?;
    if frozen != *spec {
        return Err("Q input/options/window/repetitions differ from frozen descriptor".to_owned());
    }
    let pieces: Vec<_> = spec.id.split('.').collect();
    match pieces.as_slice() {
        ["q", "resident", family, phase] => {
            let family = Family::from_name(family);
            let input = Sources::new(family).wire();
            if input != spec.input {
                return Err("resident fixture bytes differ".to_owned());
            }
            let mut request = resident::ResidentRequest::new(family, phase);
            runner.run(spec, &mut request)
        }
        ["q", "host", family, phase] => {
            let family = Family::from_name(family);
            let input = Sources::new(family).wire();
            if input != spec.input {
                return Err("host fixture bytes differ".to_owned());
            }
            let mut request = host::HostRequest::new(family, phase);
            runner.run(spec, &mut request)
        }
        ["q", "original", _fixture, phase] => {
            let mut request = original::OriginalRequest::new(source(spec), phase);
            runner.run(spec, &mut request)
        }
        ["q", "lookup", _fixture] => {
            let source = source(spec);
            let arena = Allocator::default();
            let query = original::query(&arena, &source, &mut NoObserver);
            let mut request = lookup::LookupRequest::new(&query);
            runner.run(spec, &mut request)
        }
        _ => Err("unlisted Q entry shape".to_owned()),
    }
}
