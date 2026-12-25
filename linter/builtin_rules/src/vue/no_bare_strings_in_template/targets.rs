//! Which static attributes and directives `vue/no-bare-strings-in-template`
//! checks, following eslint-plugin-vue's `attributes` and `directives` options.

use regex::Regex;
use vize_shared_lib::{FxHashMap, String, cstr};

use vize_linter_rule::markup::{MarkupBinding, MarkupBindingKind};
use vize_linter_rule::name_patterns::compile_pattern;

/// Attribute names whose raw string value is user-facing and should be
/// internationalized. Matches eslint `vue/no-bare-strings-in-template`'s default
/// target attributes.
const COMMON_TARGET_ATTRIBUTES: &[&str] = &[
    "title",
    "aria-label",
    "aria-placeholder",
    "aria-roledescription",
    "aria-valuetext",
];

/// The static attributes checked on each element.
pub(super) enum TargetAttributes {
    /// eslint-plugin-vue's `DEFAULT_ATTRIBUTES`.
    Default,
    /// An authored `attributes` map, which replaces the defaults.
    Custom(Vec<AttributeSelector>),
}

/// One `attributes` entry: an element selector and the attributes it checks.
pub(super) struct AttributeSelector {
    element: NameSelector,
    attributes: Vec<String>,
}

/// An exact element name, or a `/pattern/flags` tested anywhere in the name.
enum NameSelector {
    Exact(String),
    Pattern(Regex),
}

/// The directives whose string-literal value is checked.
pub(super) enum TargetDirectives {
    /// eslint-plugin-vue's `DEFAULT_DIRECTIVES` (`v-text`).
    Default,
    /// Authored directive names with their `v-` prefix.
    Custom(Vec<String>),
}

impl TargetAttributes {
    /// An authored `attributes` map keyed by element name or `/pattern/flags`.
    pub(super) fn custom(attributes: &FxHashMap<String, Vec<String>>) -> Self {
        Self::Custom(
            attributes
                .iter()
                .map(|(element, attributes)| AttributeSelector {
                    element: NameSelector::new(element),
                    attributes: attributes.clone(),
                })
                .collect(),
        )
    }

    pub(super) fn is_target(&self, tag: &str, binding: &MarkupBinding<'_>) -> bool {
        match self {
            Self::Default => {
                COMMON_TARGET_ATTRIBUTES
                    .iter()
                    .any(|target| binding.is_unqualified_arg_exact(target))
                    || (tag == "input" && binding.is_unqualified_arg_exact("placeholder"))
                    || (tag == "img" && binding.is_unqualified_arg_exact("alt"))
            }
            Self::Custom(selectors) => {
                // Like upstream `getTargetAttrs`, a kebab-case element also
                // reads the attributes configured for its PascalCase name.
                let pascal = is_kebab_case(tag).then(|| pascal_case(tag));
                selectors.iter().any(|selector| {
                    (selector.element.matches(tag)
                        || pascal
                            .as_deref()
                            .is_some_and(|pascal| selector.element.matches(pascal)))
                        && selector
                            .attributes
                            .iter()
                            .any(|attribute| binding.is_unqualified_arg_exact(attribute))
                })
            }
        }
    }
}

impl NameSelector {
    fn new(entry: &str) -> Self {
        let anchored =
            sticky_pattern(entry).map(|(pattern, flags)| cstr!("/^(?:{pattern})/{flags}"));
        compile_pattern(
            anchored
                .as_ref()
                .map_or(entry, |anchored| anchored.as_str()),
        )
        .map_or_else(|| Self::Exact(entry.into()), Self::Pattern)
    }

    fn matches(&self, name: &str) -> bool {
        match self {
            Self::Exact(expected) => expected == name,
            Self::Pattern(pattern) => pattern.is_match(name),
        }
    }
}

/// The pattern and flags of a `/pattern/flags` selector with the sticky flag.
/// Upstream tests a selector from `lastIndex` 0, so `y` anchors the match at
/// the start of the element name.
fn sticky_pattern(entry: &str) -> Option<(&str, &str)> {
    let end = entry
        .rfind('/')
        .filter(|&end| end > 0 && entry.starts_with('/'))?;
    let flags = entry.get(end + 1..)?;
    let pattern = entry.get(1..end)?;
    flags.contains('y').then_some((pattern, flags))
}

impl TargetDirectives {
    /// Whether the binding is a checked directive. Upstream names a directive
    /// `v-${name}` regardless of its argument, so `:title` is `v-bind`.
    pub(super) fn is_target(&self, binding: &MarkupBinding<'_>) -> bool {
        match self {
            Self::Default => {
                binding.kind() == MarkupBindingKind::Custom
                    && binding.is_unqualified_arg_exact("text")
            }
            Self::Custom(directives) => directives.iter().any(|directive| {
                let Some(name) = directive.strip_prefix("v-") else {
                    return false;
                };
                match binding.kind() {
                    MarkupBindingKind::Attribute => false,
                    MarkupBindingKind::Bind => name == "bind",
                    MarkupBindingKind::On => name == "on",
                    MarkupBindingKind::Model => name == "model",
                    MarkupBindingKind::Custom => binding.is_unqualified_arg_exact(name),
                }
            }),
        }
    }
}

/// eslint-plugin-vue's `isKebabCase`: no ASCII uppercase, no symbols other
/// than `-`, `_`, `$` and space, no leading `-`, and no `_`, `--` or whitespace.
fn is_kebab_case(name: &str) -> bool {
    const SYMBOLS: &str = "!\"#%&'()*+,./:;<=>?@[\\]^`{|}";
    !name.chars().any(|character| {
        character.is_ascii_uppercase() || SYMBOLS.contains(character) || character.is_whitespace()
    }) && !name.starts_with('-')
        && !name.contains('_')
        && !name.contains("--")
}

/// eslint-plugin-vue's `pascalCase` for a kebab-case name: each `-` followed by
/// an ASCII word character is dropped and that character is uppercased, then
/// the first character is uppercased.
fn pascal_case(name: &str) -> String {
    let mut camel = String::default();
    let mut characters = name.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '-'
            && let Some(&next) = characters.peek()
            && (next.is_ascii_alphanumeric() || next == '_')
        {
            camel.push(next.to_ascii_uppercase());
            characters.next();
        } else {
            camel.push(character);
        }
    }
    let mut characters = camel.chars();
    characters.next().map_or_else(String::default, |first| {
        first.to_uppercase().chain(characters).collect()
    })
}
