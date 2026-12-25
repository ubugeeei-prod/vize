//! A project whose Tailwind answers are seeded, so rule tests need no Node.js.

use super::design_system::{Facts, seed};
use super::settings::TailwindConfig;
use std::path::PathBuf;
use vize_linter::RuleRegistry;
use vize_linter::{LintResult, Linter};
use vize_linter_rule::rule::Rule;
use vize_shared_lib::String;
use vize_shared_lib::config::{TailwindEntry, TailwindSettings};

/// `class` with Tailwind's answer: whether it is known and what it sets.
pub(super) type Seed<'a> = (&'a str, bool, Option<&'a str>);

pub(super) struct Project {
    _root: tempfile::TempDir,
    pub(super) component: std::string::String,
    pub(super) entry: PathBuf,
}

impl Project {
    /// A project with `src/app.css`, answered with `facts` or refused with
    /// `failure`.
    pub(super) fn new(facts: &[Seed<'_>], failure: Option<&str>) -> Self {
        let facts = facts
            .iter()
            .map(|&(class, known, signature)| {
                (
                    String::from(class),
                    Facts {
                        known,
                        signature: signature.map(String::from),
                        canonical: None,
                    },
                )
            })
            .collect();
        Self::seeded(facts, Vec::new(), failure)
    }

    /// A project whose classes are known, with Tailwind's canonical spelling
    /// of each (`(class, canonical)`; an unknown class has `known` false).
    pub(super) fn canonical(spellings: &[(&str, bool, &str)]) -> Self {
        let facts = spellings
            .iter()
            .map(|&(class, known, canonical)| {
                (
                    String::from(class),
                    Facts {
                        known,
                        signature: None,
                        canonical: Some(canonical.into()),
                    },
                )
            })
            .collect();
        Self::seeded(facts, Vec::new(), None)
    }

    /// A project that sorts each authored list (space-joined) as given.
    pub(super) fn sorted(lists: &[(&str, &[&str])]) -> Self {
        let sorted = lists
            .iter()
            .map(|&(list, sorted)| {
                (
                    String::from(list),
                    sorted.iter().map(|&class| String::from(class)).collect(),
                )
            })
            .collect();
        Self::seeded(Vec::new(), sorted, None)
    }

    fn seeded(
        facts: Vec<(String, Facts)>,
        sorted: Vec<(String, Vec<String>)>,
        failure: Option<&str>,
    ) -> Self {
        let root = tempfile::tempdir().expect("temp project");
        let src = root.path().join("src");
        std::fs::create_dir_all(src.join("components")).expect("src");
        let entry = src.join("app.css");
        std::fs::write(&entry, "@import \"tailwindcss\";\n").expect("entry");
        seed(&entry, facts, sorted, failure.map(String::from));
        let component = src
            .join("components/Card.vue")
            .to_string_lossy()
            .into_owned();
        Self {
            _root: root,
            component,
            entry,
        }
    }

    pub(super) fn lint(&self, rule: Box<dyn Rule>, template: &str) -> LintResult {
        let mut registry = RuleRegistry::new();
        registry.register(rule);
        Linter::with_registry(registry).lint_template(template, &self.component)
    }
}

/// Settings that point every file at `src/app.css`.
pub(super) fn config() -> TailwindConfig {
    config_with(TailwindEntry::Path("src/app.css".into()))
}

pub(super) fn config_with(entry: TailwindEntry) -> TailwindConfig {
    TailwindConfig::new(&TailwindSettings {
        entry: Some(entry),
        callees: None,
    })
}

/// Each finding as its reported text and message.
pub(super) fn found<'s>(
    source: &'s str,
    result: &LintResult,
) -> Vec<(&'s str, std::string::String)> {
    result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            (
                &source[diagnostic.start as usize..diagnostic.end as usize],
                diagnostic.message.as_str().into(),
            )
        })
        .collect()
}

/// The source after applying every fix.
pub(super) fn fixed(source: &str, result: &LintResult) -> std::string::String {
    let mut edits = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| diagnostic.fix.as_ref())
        .flat_map(|fix| fix.edits.iter())
        .collect::<Vec<_>>();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start));
    let mut text: std::string::String = source.into();
    for edit in edits {
        text.replace_range(edit.start as usize..edit.end as usize, &edit.new_text);
    }
    text
}
