//! A project whose Tailwind answers are seeded, so rule tests need no Node.js.

use super::design_system::{Facts, seed};
use super::settings::TailwindConfig;
use crate::linter::{LintResult, Linter};
use crate::rule::{Rule, RuleRegistry};
use std::path::PathBuf;
use vize_l0::String;
use vize_l0::config::{TailwindEntry, TailwindSettings};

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
        let root = tempfile::tempdir().expect("temp project");
        let src = root.path().join("src");
        std::fs::create_dir_all(src.join("components")).expect("src");
        let entry = src.join("app.css");
        std::fs::write(&entry, "@import \"tailwindcss\";\n").expect("entry");
        seed(
            &entry,
            facts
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
                .collect(),
            failure.map(String::from),
        );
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
