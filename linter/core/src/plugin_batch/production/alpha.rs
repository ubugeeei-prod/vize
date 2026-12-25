//! Typed projection of the actual producer's canonical α contract JSON.
//! A roundtrip check rejects unsupported/unknown/missing fields while the
//! returned value keeps every original string, null and type dependency.

use super::super::error::HostError;
use serde::Serialize;
use serde_json::{Map, Value, json};
use vize_ir_l2::summary::{AlphaEntry, AlphaPages, Facet};
use vize_semantic::croquis::alpha::{
    ComponentContract, EmitContract, PropContract, ReactivityContract, SignatureContract,
    SlotContract,
};

pub(super) fn project(
    pages: &AlphaPages,
    names: &[String],
) -> Result<Map<String, Value>, HostError> {
    let mut output = Map::new();
    for facet in Facet::ALL {
        if !names.iter().any(|name| name == facet.group()) {
            continue;
        }
        let rows = match facet {
            Facet::Signature => vec![json!([
                pages.signature.name.as_str(),
                contract(&pages.signature.params, SignatureContract::from_json)?
            ])],
            Facet::Prop => rows(&pages.props, PropContract::from_json)?,
            Facet::Emit => rows(&pages.emits, EmitContract::from_json)?,
            Facet::Slot => rows(&pages.slots, SlotContract::from_json)?,
            Facet::Reactivity => rows(&pages.reactivity, ReactivityContract::from_json)?,
            Facet::Component => rows(&pages.components, ComponentContract::from_json)?,
        };
        output.insert(facet.group().to_owned(), Value::Array(rows));
    }
    Ok(output)
}

fn rows<T: Serialize>(
    entries: &[AlphaEntry],
    read: fn(&str) -> serde_json::Result<T>,
) -> Result<Vec<Value>, HostError> {
    entries
        .iter()
        .map(|entry| {
            Ok(json!([
                entry.name.as_str(),
                contract(&entry.contract, read)?
            ]))
        })
        .collect()
}

fn contract<T: Serialize>(
    text: &str,
    read: fn(&str) -> serde_json::Result<T>,
) -> Result<Value, HostError> {
    let typed = read(text)
        .map_err(|error| HostError::Split(format!("invalid production alpha contract: {error}")))?;
    let original: Value = serde_json::from_str(text)
        .map_err(|error| HostError::Split(format!("invalid production alpha JSON: {error}")))?;
    let roundtrip = serde_json::to_value(typed).map_err(|error| {
        HostError::Split(format!("invalid production alpha serialization: {error}"))
    })?;
    if roundtrip != original {
        return Err(HostError::Split(
            "production alpha contract contains unknown or missing fields".into(),
        ));
    }
    Ok(original)
}
