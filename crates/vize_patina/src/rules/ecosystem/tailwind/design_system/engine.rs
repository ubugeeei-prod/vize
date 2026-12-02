//! The process-wide cache in front of the Node.js worker.

use super::worker::Worker;
use super::{Answer, Facts};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use vize_l0::{FxHashMap, FxHashSet, String, cstr};

#[derive(Default)]
struct EntryState {
    stamp: Option<SystemTime>,
    facts: FxHashMap<String, Facts>,
    failure: Option<String>,
    notified: bool,
}

#[derive(Default)]
struct Engine {
    worker: Option<Worker>,
    entries: FxHashMap<PathBuf, EntryState>,
}

static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);

pub(super) fn ask(entry: &Path, classes: &[&str], canonical: bool) -> Answer {
    let Ok(mut guard) = ENGINE.lock() else {
        return Answer::Unavailable {
            message: "the Tailwind design system is unavailable".into(),
            first: false,
        };
    };
    let engine = guard.get_or_insert_with(Engine::default);
    let stamp = std::fs::metadata(entry)
        .and_then(|metadata| metadata.modified())
        .ok();
    let state = engine.entries.entry(entry.to_path_buf()).or_default();
    if state.stamp != stamp {
        *state = EntryState {
            stamp,
            ..EntryState::default()
        };
    }
    if state.failure.is_none() {
        let mut missing = Vec::new();
        let mut seen = FxHashSet::default();
        for &class in classes {
            let cached = state
                .facts
                .get(class)
                .is_some_and(|facts| !canonical || facts.canonical.is_some());
            if !cached && seen.insert(class) {
                missing.push(class);
            }
        }
        if !missing.is_empty() {
            match fetch(&mut engine.worker, entry, &missing, canonical) {
                Ok(facts) => {
                    for (class, facts) in missing.iter().zip(facts) {
                        state.facts.insert((*class).into(), facts);
                    }
                }
                Err(message) => state.failure = Some(message),
            }
        }
    }
    if let Some(message) = &state.failure {
        let first = !state.notified;
        state.notified = true;
        return Answer::Unavailable {
            message: message.clone(),
            first,
        };
    }
    let mut answer = FxHashMap::default();
    for &class in classes {
        if let Some(facts) = state.facts.get(class) {
            answer.insert(class.into(), facts.clone());
        }
    }
    Answer::Facts(answer)
}

/// Ask the worker, starting it when needed. A worker that fails is dropped
/// so the next entry starts a fresh one.
fn fetch(
    worker: &mut Option<Worker>,
    entry: &Path,
    classes: &[&str],
    canonical: bool,
) -> Result<Vec<Facts>, String> {
    if worker.is_none() {
        *worker = Some(Worker::spawn()?);
    }
    let Some(running) = worker.as_mut() else {
        return Err("the Tailwind worker is not running".into());
    };
    let request = json!({
        "entry": entry.to_string_lossy(),
        "classes": classes,
        "canonical": canonical,
    });
    let answer = match running.ask(request) {
        Ok(answer) => answer,
        Err(message) => {
            *worker = None;
            return Err(message);
        }
    };
    if answer.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(failure_message(&answer, entry));
    }
    let Some(list) = answer.get("facts").and_then(Value::as_array) else {
        return Err("the Tailwind worker sent no facts".into());
    };
    Ok(list.iter().map(facts_from_json).collect())
}

/// Answer `entry` from `facts` without a worker, as if Tailwind had sent them.
#[cfg(test)]
pub(in crate::rules::ecosystem::tailwind) fn seed(
    entry: &Path,
    facts: Vec<(String, Facts)>,
    failure: Option<String>,
) {
    let Ok(mut guard) = ENGINE.lock() else {
        return;
    };
    let engine = guard.get_or_insert_with(Engine::default);
    let stamp = std::fs::metadata(entry)
        .and_then(|metadata| metadata.modified())
        .ok();
    engine.entries.insert(
        entry.to_path_buf(),
        EntryState {
            stamp,
            facts: facts.into_iter().collect(),
            failure,
            notified: false,
        },
    );
}

fn facts_from_json(value: &Value) -> Facts {
    let text = |key: &str| value.get(key).and_then(Value::as_str).map(String::from);
    Facts {
        known: value.get("order").is_some_and(|order| !order.is_null()),
        signature: text("signature"),
        canonical: text("canonical"),
    }
}

fn failure_message(answer: &Value, entry: &Path) -> String {
    let reason = answer.get("reason").and_then(Value::as_str).unwrap_or("");
    let version = answer.get("version").and_then(Value::as_str);
    let entry = entry.display();
    match (reason, version) {
        ("missing", _) => cstr!("tailwindcss is not installed where {entry} can import it"),
        ("unsupported", Some(version)) if !version.starts_with('4') => cstr!(
            "tailwindcss {version} is installed, and these rules read the Tailwind CSS v4 design system; upgrade to v4 to use them"
        ),
        _ => answer
            .get("message")
            .and_then(Value::as_str)
            .map_or_else(|| cstr!("Tailwind could not load {entry}"), String::from),
    }
}

#[cfg(test)]
mod tests;
