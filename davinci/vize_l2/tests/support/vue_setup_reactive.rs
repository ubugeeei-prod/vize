//! The original reactive-source corpus comparison, with source-bound additions.

use std::collections::BTreeMap;

use super::ui_inventory::{Inventory, assert_new_ui_present, inventory};
use super::vue_setup::{corpus, observe, slice};
use super::vue_setup_additions::{Additions, Walk};
use crate::croquis_reactive;
use vize_l0::{String, cstr};

pub fn compare_corpus() {
    let (root, files) = corpus();
    let mut additions = Additions::load(&root, &files, Walk::Reactive);
    let (mut compared, mut sources, mut hydrated, mut new_ui, mut native_host) =
        (0usize, 0usize, 0usize, 0usize, 0usize);
    assert_new_ui_present(&root, &files);
    let mut mismatches = Vec::new();
    for file in &files {
        let Ok(source) = std::fs::read_to_string(file) else {
            continue;
        };
        let Some((content, base, Ok(facts))) = observe(&source) else {
            continue;
        };
        compared += 1;
        let path = file.strip_prefix(&root).unwrap_or(file);
        additions.source(path, &source);
        let mut native: Vec<(String, Option<_>)> = Vec::new();
        let mut original = BTreeMap::new();
        for binding in facts.bindings() {
            let name = slice(&content, base, binding.name).unwrap_or_default();
            original.insert(name.clone(), binding.source);
            native.retain(|(known, _)| *known != name);
            native.push((name, binding.source.map(croquis_reactive)));
        }
        native.retain(|(_, kind)| kind.is_some());
        let tracker = vize_croquis::script_parser::parse_script_setup(&content).reactivity;
        let mut oracle: Vec<(String, Option<_>)> = Vec::new();
        for registered in tracker.sources() {
            let name = String::from(registered.name.as_str());
            oracle.retain(|(known, _)| *known != name);
            oracle.push((name, Some(registered.kind)));
        }
        let mut added = 0;
        for (name, source) in native {
            let expected = oracle
                .iter()
                .rev()
                .find(|(known, _)| known == name)
                .and_then(|(_, source)| *source);
            if source != expected {
                let relative = path.display();
                mismatches.push(cstr!(
                    "{relative}: {name} native {source:?} croquis {expected:?}"
                ));
            }
            if additions.reactive(
                path,
                &name,
                *original.get(&name).expect("observed binding"),
                expected,
            ) {
                added += 1;
            }
        }
        let count = original.values().filter(|source| source.is_some()).count() - added;
        match inventory(path) {
            Inventory::Pinned => sources += count,
            Inventory::NewUi => new_ui += count,
            Inventory::NativeHost => native_host += count,
            Inventory::Hydrated => hydrated += count,
        }
    }
    eprintln!(
        "compared {sources} reactive sources (+{hydrated} in hydrated fixtures) in {compared} setup scripts"
    );
    assert_eq!(sources, 3_194, "corpus reactive-source inventory changed");
    assert_eq!(new_ui, 29, "new UI reactive-source inventory changed");
    assert_eq!(
        native_host, 1,
        "native host reactive-source inventory changed"
    );
    assert_eq!(mismatches, Vec::<String>::new());
    additions.finish();
}
