//! vue/no-bare-strings-in-template
//!
//! Disallow raw (bare) human-readable text in the template that should be
//! internationalized.
//!
//! Raw text written directly in a template — whether as an element's text
//! content or inside a user-facing attribute such as `title`, `alt`,
//! `placeholder`, or `aria-label` — bakes a single language into the markup. In
//! an internationalized application that text should instead flow through a
//! translation function (e.g. `{{ $t('...') }}` / `:title="$t('...')"`).
//!
//! The eslint-plugin-vue default punctuation allowlist is honored, while other
//! non-whitespace text (including numbers) is reported. Mustache interpolations
//! `{{ }}` (already dynamic) and bound attributes (`:title="..."`) are skipped.
//! Text nodes inside `<script>` / `<style>` elements are checked just like the
//! upstream rule's unqualified `VText` visitor, as written: character references
//! in raw text are not decoded. A `v-text` string literal is compared by its
//! value, with escapes decoded.
//!
//! Mirrors eslint's `vue/no-bare-strings-in-template`, including its
//! `allowlist`, `attributes` and `directives` options and their defaults. It is
//! opt-in: it only runs when a project explicitly enables the i18n rule set.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div>hello</div>
//! <img alt="a cat" />
//! <input placeholder="Search" />
//! <button title="Close">x</button>
//! ```
//!
//! ### Valid
//! ```vue
//! <div>{{ $t('hello') }}</div>
//! <img :alt="$t('cat')" />
//! <div>-</div>
//! <button :title="$t('close')">{{ $t('x') }}</button>
//! ```

use oxc_ast::ast::Expression;
use regex::Regex;
use targets::{TargetAttributes, TargetDirectives};
use vize_ast::{ElementNode, RootNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::ByteRange;
use vize_linter_rule::markup::{
    MarkupBinding, MarkupBindingKind, MarkupContext, MarkupElement, MarkupNode, MarkupRule,
    MarkupText, MarkupTraversal,
};
use vize_linter_rule::name_patterns::compile_pattern;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::config::NoBareStringsInTemplateOptions;
use vize_shared_lib::{Span, String};

static META: RuleMeta = RuleMeta {
    name: "vue/no-bare-strings-in-template",
    description: "Disallow raw human-readable text in the template that should be internationalized",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow raw human-readable text directly in the template.
pub struct NoBareStringsInTemplate {
    allowlist: BareStringAllowlist,
    attributes: TargetAttributes,
    directives: TargetDirectives,
}

enum BareStringAllowlist {
    Default,
    Custom {
        literals: Option<Regex>,
        patterns: Vec<Regex>,
    },
}

#[expect(
    non_upper_case_globals,
    reason = "the unit-like rule value intentionally shares the rule type name"
)]
/// Default `vue/no-bare-strings-in-template` rule using the upstream allowlist.
pub const NoBareStringsInTemplate: NoBareStringsInTemplate = NoBareStringsInTemplate {
    allowlist: BareStringAllowlist::Default,
    attributes: TargetAttributes::Default,
    directives: TargetDirectives::Default,
};

impl Default for NoBareStringsInTemplate {
    fn default() -> Self {
        NoBareStringsInTemplate
    }
}

impl NoBareStringsInTemplate {
    #[cfg(test)]
    pub(crate) fn with_allowlist(allowlist: Option<Vec<vize_shared_lib::String>>) -> Self {
        Self::with_options(&NoBareStringsInTemplateOptions {
            allowlist,
            ..NoBareStringsInTemplateOptions::default()
        })
    }

    /// Configure the rule from its eslint-plugin-vue-shaped options. Omitted
    /// options keep the upstream defaults.
    pub fn with_options(options: &NoBareStringsInTemplateOptions) -> Self {
        Self {
            allowlist: options
                .allowlist
                .as_deref()
                .map_or(BareStringAllowlist::Default, compile_allowlist),
            attributes: options
                .attributes
                .as_ref()
                .map_or(TargetAttributes::Default, TargetAttributes::custom),
            directives: options
                .directives
                .clone()
                .map_or(TargetDirectives::Default, TargetDirectives::Custom),
        }
    }

    fn check_bindings(&self, ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        // Bare string in a user-facing static attribute, or a string literal
        // in a checked directive. Bound attributes (`:title="..."`) are
        // `v-bind` directives, checked only when `directives` lists it.
        element.walk_bindings(&mut |binding| {
            if binding.kind() == MarkupBindingKind::Attribute
                && self.attributes.is_target(element.tag(), &binding)
                && let Some(value) = binding.static_value()
                && self.has_bare_string(value)
            {
                ctx.warn_at_with_help(
                    ctx.t("vue/no-bare-strings-in-template.message"),
                    value_range(ctx.source, binding),
                    ctx.t("vue/no-bare-strings-in-template.help"),
                );
            } else {
                self.check_directive(ctx, binding);
            }
        });
        // `walk_bindings` leaves out `v-if` / `v-else-if` / `v-for`, which
        // upstream checks like any other directive. The default `v-text` is
        // never structural, so only a configured list needs them.
        if matches!(self.directives, TargetDirectives::Custom(_)) {
            element.walk_structural_bindings(&mut |binding| self.check_directive(ctx, binding));
        }
    }

    fn check_directive(&self, ctx: &mut LintContext<'_>, binding: MarkupBinding<'_>) {
        if self.directives.is_target(&binding)
            && let Some(value) = directive_string(ctx, &binding)
            && self.has_bare_string(&value)
        {
            ctx.warn_at_with_help(
                ctx.t("vue/no-bare-strings-in-template.message"),
                value_range(ctx.source, binding),
                ctx.t("vue/no-bare-strings-in-template.help"),
            );
        }
    }

    fn check_text(&self, ctx: &mut LintContext<'_>, text: &MarkupText<'_>, raw: bool) {
        // Raw text elements keep character references as written.
        let range = text.range();
        let content = raw
            .then(|| ctx.source.get(range.start as usize..range.end as usize))
            .flatten()
            .unwrap_or(text.content());
        if self.has_bare_string(content) {
            ctx.warn_at_with_help(
                ctx.t("vue/no-bare-strings-in-template.message"),
                text.range(),
                ctx.t("vue/no-bare-strings-in-template.help"),
            );
        }
    }

    fn check_element_legacy(&self, ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        // The legacy Relief visitor has no text callback. Keep its direct-child
        // projection here while the unified markup lane uses `enter_text`.
        let raw = RAW_TEXT_ELEMENTS.contains(&element.tag());
        element.walk_children(&mut |child| {
            if let MarkupNode::Text(text) = child {
                self.check_text(ctx, &text, raw);
            }
        });
        self.check_bindings(ctx, element);
    }

    fn has_bare_string(&self, text: &str) -> bool {
        let text = trim_javascript(text);
        match &self.allowlist {
            BareStringAllowlist::Default => default_has_bare_string(text),
            BareStringAllowlist::Custom { literals, patterns } => {
                let mut remaining: String = literals.as_ref().map_or_else(
                    || text.into(),
                    |literals| literals.replace_all(text, "").into_owned().into(),
                );
                for pattern in patterns {
                    remaining = pattern.replace_all(&remaining, "").into_owned().into();
                }
                !trim_javascript(&remaining).is_empty()
            }
        }
    }
}

impl MarkupRule for NoBareStringsInTemplate {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::ElementsAndText
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        // JSX diagnostics follow authored source order: attributes precede
        // children. Vue keeps the legacy visitor's element-exit ordering below.
        if ctx.is_jsx() {
            self.check_bindings(ctx.lint(), element);
        }
    }

    fn exit_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if ctx.is_template() {
            self.check_element_legacy(ctx.lint(), element);
        }
    }

    fn enter_text<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, text: &MarkupText<'a>) {
        if ctx.is_jsx() || ctx.current_element().is_none() {
            self.check_text(ctx.lint(), text, false);
        }
    }
}

impl Rule for NoBareStringsInTemplate {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        // The legacy JSX fallback turns string expression children such as
        // `{'Hello'}` into text nodes. Keep JSX on the lowered markup lane so
        // the i18n rule does not silently stop reporting those authored strings.
        true
    }

    fn exit_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        self.check_element_legacy(ctx, &MarkupElement::new(element));
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        // Root-level text has no owning element, so the legacy element-exit
        // visitor cannot observe it.
        for child in &root.children {
            let TemplateChildNode::Text(text) = child else {
                continue;
            };
            if self.has_bare_string(text.content) {
                ctx.warn_at_with_help(
                    ctx.t("vue/no-bare-strings-in-template.message"),
                    ByteRange::new(text.loc.span.start, text.loc.span.end),
                    ctx.t("vue/no-bare-strings-in-template.help"),
                );
            }
        }
    }
}

/// vue-eslint-parser's RAWTEXT elements.
const RAW_TEXT_ELEMENTS: &[&str] = &[
    "style", "xmp", "iframe", "noembed", "noframes", "noscript", "script",
];

/// A directive value eslint-plugin-vue checks: a string literal, compared by
/// its value with escapes decoded.
fn directive_string(ctx: &mut LintContext<'_>, binding: &MarkupBinding<'_>) -> Option<String> {
    let string = |expression: &Expression<'_>| match expression.without_parentheses() {
        Expression::StringLiteral(literal) => Some(String::from(literal.value.as_str())),
        _ => None,
    };
    if let Some(retained) = binding.retained_expression() {
        return string(retained.ast);
    }
    let source = binding.expression()?;
    let range = binding.range();
    string(ctx.compatibility_expression(Span::new(range.start, range.end), source)?)
}

fn default_has_bare_string(text: &str) -> bool {
    const ALLOWLIST: &[char] = &[
        '(', ')', ',', '.', '&', '+', '-', '=', '*', '/', '#', '%', '!', '?', ':', '[', ']', '{',
        '}', '<', '>', '·', '•', '‐', '–', '—', '−', '|',
    ];
    text.chars()
        .any(|character| !is_javascript_whitespace(character) && !ALLOWLIST.contains(&character))
}

fn compile_allowlist(entries: &[String]) -> BareStringAllowlist {
    let mut literals = Vec::new();
    let mut patterns = Vec::new();
    for entry in entries {
        if let Some(pattern) = compile_pattern(entry) {
            patterns.push(pattern);
        } else if !entry.is_empty() {
            literals.push(entry.as_str());
        }
    }
    literals
        .sort_unstable_by(|left, right| right.len().cmp(&left.len()).then_with(|| left.cmp(right)));
    let literals = (!literals.is_empty())
        .then(|| {
            literals
                .into_iter()
                .map(regex::escape)
                .collect::<Vec<_>>()
                .join("|")
        })
        .and_then(|pattern| Regex::new(&pattern).ok());
    BareStringAllowlist::Custom { literals, patterns }
}

fn trim_javascript(value: &str) -> &str {
    value.trim_matches(is_javascript_whitespace)
}

fn is_javascript_whitespace(character: char) -> bool {
    matches!(
        character,
        '\u{0009}'..='\u{000d}'
            | '\u{0020}'
            | '\u{00a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
            | '\u{feff}'
    )
}

fn value_range(source: &str, binding: MarkupBinding<'_>) -> ByteRange {
    let range = binding.range();
    let Some(authored) = source.get(range.start as usize..range.end as usize) else {
        return range;
    };
    let Some(equal) = authored.find('=') else {
        return range;
    };
    let Some(value) = authored.get(equal + 1..) else {
        return range;
    };
    let whitespace = value.bytes().take_while(u8::is_ascii_whitespace).count();
    ByteRange::new(range.start + (equal + 1 + whitespace) as u32, range.end)
}

mod targets;

#[cfg(test)]
mod allowlist_tests;

#[cfg(test)]
mod target_tests;

#[cfg(test)]
mod tests;
