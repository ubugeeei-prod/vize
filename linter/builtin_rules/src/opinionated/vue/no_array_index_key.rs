//! vue/no-array-index-key
//!
//! Disallow using the `v-for` index variable directly as the `:key`.
//!
//! The `:key` should be a stable, unique identifier tied to the item's
//! identity. Using the loop index (`v-for="(item, index) in list"` with
//! `:key="index"`) defeats Vue's virtual-DOM reconciliation: when the list is
//! reordered, inserted into, or filtered, the index of an item changes, so Vue
//! reuses the wrong element state. Adapted from `react/no-array-index-key` for
//! Vue templates.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <li v-for="(item, index) in list" :key="index">{{ item }}</li>
//! <li v-for="(value, key, index) in obj" :key="index">{{ value }}</li>
//! ```
//!
//! ### Valid
//! ```vue
//! <li v-for="(item, index) in list" :key="item.id">{{ item }}</li>
//! <li v-for="item in list" :key="item.id">{{ item }}</li>
//! <li v-for="(value, key) in object" :key="key">{{ value }}</li>
//! ```

use oxc_ast::ast::BindingPattern;
use vize_ast::{DirectiveNode, ElementNode, ExpressionNode, PropNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_semantic::drawer::retain_v_for_binding_parameters_with_source;
use vize_shared_lib::{Allocator, CompactString};

static META: RuleMeta = RuleMeta {
    name: "vue/no-array-index-key",
    description: "Disallow using the v-for index variable directly as the :key",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow using the `v-for` index variable directly as the `:key`.
pub struct NoArrayIndexKey;

impl Rule for NoArrayIndexKey {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
            .union(vize_linter_rule::rule::RuleHooks::DIRECTIVE)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        // Find the `v-for` index alias and the `:key` expression on this same
        // element. Both must be present for the anti-pattern to apply.
        let mut index_alias = None;

        for prop in element.props.iter() {
            let PropNode::Directive(dir) = prop else {
                continue;
            };
            if dir.name == "for"
                && let Some(ExpressionNode::Simple(exp)) = &dir.exp
            {
                index_alias = v_for_index_alias(ctx, exp.content);
            }
        }

        if let (Some(index), Some((key_exp, key_loc))) = (index_alias, key_binding(element))
            && expression_is_only_identifier(key_exp, &index)
        {
            report_index_key(ctx, key_loc);
        }
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        if element.tag != "template" || directive.name != "for" {
            return;
        }

        let Some(ExpressionNode::Simple(exp)) = &directive.exp else {
            return;
        };
        let Some(index) = v_for_index_alias(ctx, exp.content) else {
            return;
        };

        for child in element.children.iter() {
            let TemplateChildNode::Element(child_element) = child else {
                continue;
            };
            if has_v_for(child_element) {
                continue;
            }
            if let Some((key_exp, key_loc)) = key_binding(child_element)
                && expression_is_only_identifier(key_exp, &index)
            {
                report_index_key(ctx, key_loc);
            }
        }
    }
}

fn has_v_for(element: &ElementNode<'_>) -> bool {
    element
        .props
        .iter()
        .any(|prop| matches!(prop, PropNode::Directive(dir) if dir.name == "for"))
}

fn key_binding<'a>(
    element: &'a ElementNode<'a>,
) -> Option<(&'a str, &'a vize_ast::SourceLocation)> {
    for prop in element.props.iter() {
        let PropNode::Directive(dir) = prop else {
            continue;
        };
        if dir.name == "bind"
            && let Some(ExpressionNode::Simple(arg)) = &dir.arg
            && arg.is_static
            && arg.content == "key"
            && let Some(ExpressionNode::Simple(exp)) = &dir.exp
        {
            return Some((exp.content, &dir.loc));
        }
    }
    None
}

fn report_index_key(ctx: &mut LintContext<'_>, loc: &vize_ast::SourceLocation) {
    ctx.warn_with_help(
        ctx.t("vue/no-array-index-key.message"),
        loc,
        ctx.t("vue/no-array-index-key.help"),
    );
}

/// Extract the index alias from a `v-for` expression string, if any.
///
/// The positional index alias only exists in the parenthesized tuple form:
///
/// - `(item, index) in list` → `index` (the array index)
/// - `(value, key, index) in obj` → `index` (the object iteration index)
///
/// The third binding is always a positional index. The second binding is
/// ambiguous: Vue uses that position for an array index *or* an object property
/// key. Report it by default so unconventionally named array indices remain
/// covered. Exempt object-key names when the source's type is not available;
/// an array or range source still makes any second alias an index.
fn v_for_index_alias(ctx: &LintContext<'_>, raw: &str) -> Option<CompactString> {
    // Only the parenthesized tuple form exposes a positional index.
    if !raw.trim_start().starts_with('(') {
        return None;
    }
    let allocator = Allocator::default();
    let (aliases, source) = retain_v_for_binding_parameters_with_source(&allocator, raw)?;
    let mut second = None;
    let mut position = 0;
    let mut end = 0;
    for item in &aliases.parameters.items {
        // `(item, , index)` leaves a position out, but the parser keeps no hole.
        position += count_commas(aliases.raw.get(end..item.span.start as usize)?);
        end = item.span.end as usize;
        let name = match &item.pattern {
            BindingPattern::BindingIdentifier(name) => Some(CompactString::new(name.name.as_str())),
            _ => None,
        };
        match position {
            1 => second = name,
            2 => return name,
            _ => {}
        }
    }
    let second = second?;
    if is_known_object_source(source) || script_binds_object(ctx, source) {
        return None;
    }
    (is_known_array_source(source) || !is_object_key_name(&second)).then_some(second)
}

/// Count the commas between two aliases, outside of block comments.
fn count_commas(gap: &str) -> usize {
    gap.split("/*")
        .enumerate()
        .map(|(part, text)| match text.split_once("*/") {
            Some((_, after)) if part > 0 => after,
            _ => text,
        })
        .map(|text| text.matches(',').count())
        .sum()
}

/// Literal sources can be classified without guessing from variable names.
fn is_known_object_source(source: &str) -> bool {
    source.starts_with('{') && source.ends_with('}')
}

/// Whether a script block of the SFC declares `source` as an object literal,
/// directly or through `reactive`/`ref` (`const colors = { … }`,
/// `const state = reactive({ … })`). Its second `v-for` alias is then a
/// property key.
fn script_binds_object(ctx: &LintContext<'_>, source: &str) -> bool {
    if !is_plain_identifier(source) {
        return false;
    }
    // The engine attaches the descriptor for this rule (SHARED_SFC_DESCRIPTOR_RULES).
    let Some(descriptor) = ctx.sfc_descriptor() else {
        return false;
    };
    [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
        .into_iter()
        .flatten()
        .any(|block| declares_object(block.content.as_ref(), source))
}

fn declares_object(script: &str, name: &str) -> bool {
    ["const ", "let ", "var "].iter().any(|keyword| {
        script.match_indices(keyword).any(|(start, _)| {
            let Some(rest) = script.get(start + keyword.len()..) else {
                return false;
            };
            let Some(rest) = rest.strip_prefix(name) else {
                return false;
            };
            if rest.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == '$') {
                return false;
            }
            let Some((_, value)) = rest.split_once('=') else {
                return false;
            };
            let value = value.trim_start();
            let value = [
                "reactive(",
                "shallowReactive(",
                "readonly(",
                "ref(",
                "shallowRef(",
            ]
            .iter()
            .find_map(|wrapper| value.strip_prefix(wrapper))
            .unwrap_or(value);
            value.trim_start().starts_with('{')
        })
    })
}

fn is_known_array_source(source: &str) -> bool {
    (source.starts_with('[') && source.ends_with(']'))
        || source.starts_with("Array.from(")
        || source.starts_with("Array.of(")
        || source.starts_with("new Array(")
        || source.starts_with("Object.keys(")
        || source.starts_with("Object.values(")
        || source.starts_with("Object.entries(")
        || (!source.is_empty() && source.bytes().all(|c| c.is_ascii_digit()))
}

/// Common object-property aliases. With an unresolved source, this convention
/// avoids falsely diagnosing object iteration; a visibly array-valued source
/// still treats its second alias as an index regardless of its name.
fn is_object_key_name(name: &str) -> bool {
    matches!(name, "key" | "type" | "source" | "file" | "variantName")
}

/// Returns true when `expression` is exactly the identifier `name` (after
/// trimming), i.e. `:key="index"` rather than `:key="item.id"` or
/// `:key="`row-${index}`"`. Only a bare reference to the index is reported;
/// composing the index into a larger key string is left alone.
fn expression_is_only_identifier(expression: &str, name: &str) -> bool {
    expression.trim() == name
}

/// Returns true when `s` is a plain JS identifier (no member access, calls,
/// destructuring, etc.).
fn is_plain_identifier(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' || c == '$' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

#[cfg(test)]
mod tests;
