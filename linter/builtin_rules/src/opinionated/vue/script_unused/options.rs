//! Rule options in the typescript-eslint `no-unused-vars` and ESLint
//! `prefer-const` shapes.
//!
//! Defaults match typescript-eslint except that `vars` and `args` ignore
//! `^_`, as the rule documents. Caught errors have no default pattern.

use regex::Regex;
use vize_shared_lib::config::{
    NoUnusedScriptVarsOptions as ConfigUnused, PreferConstDestructuring,
    PreferConstOptions as ConfigPreferConst, UnusedArgs, UnusedCaughtErrors, UnusedVarsScope,
};
use vize_shared_lib::{String, ToCompactString, cstr};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Args {
    All,
    AfterUsed,
    None,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Vars {
    All,
    Local,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Caught {
    All,
    None,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Destructuring {
    Any,
    All,
}

pub(super) struct Pattern {
    source: String,
    regex: Regex,
}

impl Pattern {
    fn compile(source: &str) -> Option<Self> {
        let source = source.trim();
        if source.is_empty() {
            return None;
        }
        Regex::new(source).ok().map(|regex| Self {
            source: source.to_compact_string(),
            regex,
        })
    }

    pub(super) fn matches(&self, name: &str) -> bool {
        // This is the documented default for variables and arguments. Keep
        // construction and every configurable regex on their original path,
        // but avoid a lazy-DFA cache for this single literal prefix.
        if self.source == "^_" {
            name.starts_with('_')
        } else {
            self.regex.is_match(name)
        }
    }

    pub(super) fn source(&self) -> &str {
        &self.source
    }
}

pub(super) struct UnusedOptions {
    pub(super) args: Args,
    pub(super) args_ignore: Option<Pattern>,
    pub(super) vars: Vars,
    pub(super) vars_ignore: Option<Pattern>,
    pub(super) caught: Caught,
    pub(super) caught_ignore: Option<Pattern>,
    pub(super) array_ignore: Option<Pattern>,
    pub(super) ignore_rest_siblings: bool,
    pub(super) ignore_static_block_classes: bool,
    pub(super) report_used_ignore_pattern: bool,
}

impl Default for UnusedOptions {
    fn default() -> Self {
        Self {
            args: Args::AfterUsed,
            args_ignore: Pattern::compile("^_"),
            vars: Vars::All,
            vars_ignore: Pattern::compile("^_"),
            caught: Caught::All,
            caught_ignore: None,
            array_ignore: None,
            ignore_rest_siblings: false,
            ignore_static_block_classes: false,
            report_used_ignore_pattern: false,
        }
    }
}

impl UnusedOptions {
    /// Options from `linter.ruleOptions["vue/no-unused-script-vars"]`.
    pub(super) fn from_config(config: &ConfigUnused) -> Self {
        let defaults = Self::default();
        let pattern = |value: &Option<String>, fallback: Option<Pattern>| match value {
            Some(source) => Pattern::compile(source),
            None => fallback,
        };
        Self {
            args: match config.args {
                Some(UnusedArgs::All) => Args::All,
                Some(UnusedArgs::None) => Args::None,
                Some(UnusedArgs::AfterUsed) | None => Args::AfterUsed,
            },
            args_ignore: pattern(&config.args_ignore_pattern, defaults.args_ignore),
            vars: match config.vars {
                Some(UnusedVarsScope::Local) => Vars::Local,
                Some(UnusedVarsScope::All) | None => Vars::All,
            },
            vars_ignore: pattern(&config.vars_ignore_pattern, defaults.vars_ignore),
            caught: match config.caught_errors {
                Some(UnusedCaughtErrors::None) => Caught::None,
                Some(UnusedCaughtErrors::All) | None => Caught::All,
            },
            caught_ignore: pattern(&config.caught_errors_ignore_pattern, None),
            array_ignore: pattern(&config.destructured_array_ignore_pattern, None),
            ignore_rest_siblings: config.ignore_rest_siblings.unwrap_or(false),
            ignore_static_block_classes: config
                .ignore_class_with_static_init_block
                .unwrap_or(false),
            report_used_ignore_pattern: config.report_used_ignore_pattern.unwrap_or(false),
        }
    }
}

#[derive(Clone, Copy)]
pub(super) struct PreferConstOptions {
    pub(super) destructuring: Destructuring,
    pub(super) ignore_read_before_assign: bool,
}

impl Default for PreferConstOptions {
    fn default() -> Self {
        Self {
            destructuring: Destructuring::Any,
            ignore_read_before_assign: false,
        }
    }
}

impl PreferConstOptions {
    /// Options from `linter.ruleOptions["vue/prefer-const"]`.
    pub(super) fn from_config(config: &ConfigPreferConst) -> Self {
        Self {
            destructuring: match config.destructuring {
                Some(PreferConstDestructuring::All) => Destructuring::All,
                Some(PreferConstDestructuring::Any) | None => Destructuring::Any,
            },
            ignore_read_before_assign: config.ignore_read_before_assign.unwrap_or(false),
        }
    }
}

/// `. Allowed unused vars must match /^_/u`, without the leading period.
pub(super) fn allowance(kind: &str, pattern: Option<&Pattern>) -> String {
    let Some(pattern) = pattern else {
        return String::default();
    };
    cstr!(" Allowed unused {kind} must match /{}/u", pattern.source())
}

/// The `reportUsedIgnorePattern` suffix.
pub(super) fn used_allowance(kind: &str, pattern: &Pattern) -> String {
    cstr!(" Used {kind} must not match /{}/u", pattern.source())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_default_prefix_matches_regex_on_complete_names() {
        let pattern = Pattern::compile("^_").unwrap();
        let reference = Regex::new("^_").unwrap();
        for name in [
            "",
            "_",
            "__",
            "_value",
            "value_",
            "unused",
            "0_",
            "é",
            "_日本語",
            "_🍣",
            "_\nnext",
            "\n_unused",
            "\0_",
            "_\0",
            "\r_",
            "_\r\nnext",
        ] {
            assert_eq!(pattern.matches(name), reference.is_match(name), "{name:?}");
        }
    }

    #[test]
    fn configured_patterns_retain_all_regex_semantics() {
        for source in [
            "^unused",
            "^ARG42",
            "^a9_",
            "^",
            "^_+",
            "^tmp$",
            "^[a-z]",
            "(?i)^unused",
            "(?m)^_",
            "^a|b",
            "^é",
            "^🍣",
            "^a\\d",
            "^\\_",
            "^a.b",
            "^a?",
            "^a{2}",
            "_",
            "unused",
            "a$",
            "(?:^_)",
        ] {
            let pattern = Pattern::compile(source).unwrap();
            let reference = Regex::new(source).unwrap();
            for name in [
                "", "_", "__", "a", "aa", "a2", "b", "tmp", "unused", "UNUSED", "é", "🍣", "x\n_",
            ] {
                assert_eq!(
                    pattern.matches(name),
                    reference.is_match(name),
                    "{source}/{name:?}"
                );
            }
        }
    }

    #[test]
    fn trimming_invalid_patterns_and_diagnostic_spelling_stay_exact() {
        for source in ["", " \n\t ", "[", "^(", "^\\"] {
            assert!(Pattern::compile(source).is_none(), "{source:?}");
        }
        for source in ["  ^_ \n", " ^unused \n"] {
            let pattern = Pattern::compile(source).unwrap();
            assert_eq!(pattern.source(), source.trim());
            assert_eq!(
                allowance("vars", Some(&pattern)),
                cstr!(" Allowed unused vars must match /{}/u", source.trim())
            );
            assert_eq!(
                used_allowance("vars", &pattern),
                cstr!(" Used vars must not match /{}/u", source.trim())
            );
        }
    }
}
