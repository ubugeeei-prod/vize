//! The process-wide cache in front of the Node.js worker.

use super::worker::Worker;
use super::{Facts, Reply};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use vize_shared_lib::{FxHashMap, FxHashSet, String, cstr};

#[derive(Default)]
struct EntryState {
    stamp: Option<SystemTime>,
    facts: FxHashMap<String, Facts>,
    /// Sorted classes keyed by the authored list, joined with spaces.
    sorted: FxHashMap<String, Vec<String>>,
    failure: Option<String>,
    notified: bool,
    /// Set when this Tailwind version cannot canonicalize, until noted once.
    canonical_note: Option<String>,
    canonical_noted: bool,
}

#[derive(Default)]
struct Engine {
    worker: Option<Worker>,
    entries: FxHashMap<PathBuf, EntryState>,
}

static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);

/// Run `work` on the entry's state and the worker, refreshing the state when
/// the entry file changed, and turn a failure into an unavailable reply.
fn with_entry<T>(
    entry: &Path,
    work: impl FnOnce(&mut Option<Worker>, &mut EntryState) -> Result<T, String>,
) -> Reply<T> {
    let Ok(mut guard) = ENGINE.lock() else {
        return Reply::Unavailable {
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
        match work(&mut engine.worker, state) {
            Ok(value) => return Reply::Ready(value),
            Err(message) => state.failure = Some(message),
        }
    }
    let message = state.failure.clone().unwrap_or_default();
    let first = !std::mem::replace(&mut state.notified, true);
    Reply::Unavailable { message, first }
}

/// Facts for `classes`, and once per entry a note when canonical spellings
/// were asked of a Tailwind version that cannot give them.
pub(super) fn ask(
    entry: &Path,
    classes: &[&str],
    canonical: bool,
) -> Reply<(FxHashMap<String, Facts>, Option<String>)> {
    with_entry(entry, |worker, state| {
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
            let answer = request(
                worker,
                entry,
                json!({ "classes": missing, "canonical": canonical }),
            )?;
            if answer.get("canonicalizes").and_then(Value::as_bool) == Some(false) {
                let version = answer.get("version").and_then(Value::as_str).unwrap_or("4");
                state.canonical_note.get_or_insert_with(|| {
                    cstr!("tailwindcss {version} cannot canonicalize classes; update to 4.1.15 or later")
                });
            }
            let list = answer
                .get("facts")
                .and_then(Value::as_array)
                .ok_or_else(|| String::from("the Tailwind worker sent no facts"))?;
            for (class, facts) in missing.iter().zip(list) {
                state.facts.insert((*class).into(), facts_from_json(facts));
            }
        }
        let mut answer = FxHashMap::default();
        for &class in classes {
            if let Some(facts) = state.facts.get(class) {
                answer.insert(class.into(), facts.clone());
            }
        }
        let note = if canonical && !state.canonical_noted {
            state.canonical_noted = state.canonical_note.is_some();
            state.canonical_note.clone()
        } else {
            None
        };
        Ok((answer, note))
    })
}

/// Each list in Tailwind's order. Tailwind ranks classes relative to the
/// list it is given, so whole lists are asked and cached.
pub(super) fn sort(entry: &Path, lists: &[Vec<&str>]) -> Reply<Vec<Vec<String>>> {
    with_entry(entry, |worker, state| {
        let key = |list: &[&str]| -> String { list.join(" ").as_str().into() };
        let missing = lists
            .iter()
            .filter(|list| !state.sorted.contains_key(&key(list)))
            .collect::<Vec<_>>();
        if !missing.is_empty() {
            let answer = request(worker, entry, json!({ "lists": missing }))?;
            let sorted = answer
                .get("sorted")
                .and_then(Value::as_array)
                .ok_or_else(|| String::from("the Tailwind worker sent no order"))?;
            for (list, sorted) in missing.iter().zip(sorted) {
                let classes = sorted
                    .as_array()
                    .map(|classes| {
                        classes
                            .iter()
                            .filter_map(Value::as_str)
                            .map(String::from)
                            .collect()
                    })
                    .unwrap_or_default();
                state.sorted.insert(key(list), classes);
            }
        }
        Ok(lists
            .iter()
            .map(|list| state.sorted.get(&key(list)).cloned().unwrap_or_default())
            .collect())
    })
}

/// Send `body` for `entry`, starting the worker when needed. A worker that
/// fails is dropped so the next request starts a fresh one.
fn request(worker: &mut Option<Worker>, entry: &Path, mut body: Value) -> Result<Value, String> {
    if worker.is_none() {
        *worker = Some(Worker::spawn()?);
    }
    let Some(running) = worker.as_mut() else {
        return Err("the Tailwind worker is not running".into());
    };
    if let Value::Object(object) = &mut body {
        object.insert("entry".into(), Value::from(entry.to_string_lossy()));
    }
    let answer = match running.ask(body) {
        Ok(answer) => answer,
        Err(message) => {
            *worker = None;
            return Err(message);
        }
    };
    if answer.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(failure_message(&answer, entry));
    }
    Ok(answer)
}

/// Answer `entry` from `facts` and `sorted` without a worker, as if Tailwind
/// had sent them.
#[cfg(test)]
pub(in crate::rules::ecosystem::tailwind) fn seed(
    entry: &Path,
    facts: Vec<(String, Facts)>,
    sorted: Vec<(String, Vec<String>)>,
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
            sorted: sorted.into_iter().collect(),
            failure,
            ..EntryState::default()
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
