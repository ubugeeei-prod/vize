//! Native Vue prop discovery, type assertions, and authored-range mappings.
//!
//! The element table these checks resolve through — `$NativeElements`,
//! `$NativeElement` and `$NativeElementProp` — is declared once per
//! program in `vue_type_helpers_text!` (`virtual_ts/helpers.rs`), not per file,
//! for two reasons.
//!
//! `import('vue').NativeElements` is named there and nowhere else, behind a
//! `// @ts-ignore`. A Vue whose typings do not export it (Vue 2.7, an older
//! Vue 3 minor, a trimmed or shimmed package, a workspace with no `vue` at all)
//! makes that one alias an error type, which TypeScript propagates as `any`, so
//! every check below it accepts any value and the file degrades to unchecked.
//! Naming the module per file, or per use site, reported `TS2307`/`TS2694` on
//! correct code.
//!
//! The `// @ts-ignore` on the alias is load-bearing, not cosmetic. Without it
//! the alias still degrades to `any`, but it *also* emits a real `TS2694`
//! against the helpers file. The diagnostics path drops that, because the
//! helpers text carries no mapping back to authored source, so the degrade
//! looked complete — but declaration emit (`vize check --declaration`) shells
//! out to Corsa and treats any non-zero exit as fatal, so the same unmapped
//! diagnostic aborted the whole emit with `corsa error (exit code 1)`.
//!
//! The neighbouring `type __Ref<T> = import('vue').Ref<T>;` needs no guard:
//! `Ref` predates every Vue version vize supports.
//!
//! `declare function __vizeNativeElementProp` exists solely to reference the two
//! conditional aliases. They are otherwise named only by the checks below, so a
//! program whose files bind no native prop left them unused and Corsa reported
//! `TS6196` — `'$NativeElement' is declared but never used.` — which reached
//! `check-server` clients as an unmapped hint on a clean SFC. `@ts-ignore` does
//! not help here: it filters errors, not the suggestion channel these arrive on.
//! An ambient `declare function` is exempt from unused reporting itself, which is
//! why `__vForList` can remain in the template helper surface. It is never called.
//!
//! Declaring the conditional types once per program also lets TypeScript reuse
//! its instantiation cache across every generated module instead of
//! re-instantiating `keyof $NativeElements` per file.
//!
//! They are deliberately absent from `DECLARATION_HELPERS_DTS`: emitted
//! declarations never contain a native prop check, so shipping the alias would
//! push vize's Vue-version floor onto every consumer of the emitted `.d.ts`.

use super::super::types::{VizeMapping, VizeSubSpan};
use vize_carton::{CompactString, FxHashMap, append, is_native_tag};
use vize_croquis::TemplateExpression;
use vize_relief::{
    DirectiveNode, ElementNode, ExpressionNode, Namespace, PropNode, RootNode, TemplateChildNode,
};

mod dom_types;

pub(crate) type NativePropBindings = FxHashMap<(u32, u32), NativePropBinding>;

pub(crate) struct NativePropBinding {
    target: NativePropTarget,
    name_start: u32,
    name_end: u32,
}

impl NativePropBinding {
    pub(super) fn dom_target_key(&self) -> Option<(&str, u8, &str)> {
        match &self.target {
            NativePropTarget::DomProperty {
                tag,
                namespace,
                name,
            } => Some((tag.as_str(), *namespace as u8, name.as_str())),
            _ => None,
        }
    }
}

enum NativePropTarget {
    Property {
        tag: CompactString,
        name: CompactString,
    },
    /// A `.prop` binding (or the `.foo` shorthand) assigns a DOM property of
    /// the mounted element, not an attribute.
    DomProperty {
        tag: CompactString,
        namespace: Namespace,
        name: CompactString,
    },
    ComponentKey,
    Spread {
        tag: CompactString,
        overridden: Vec<CompactString>,
    },
}

/// Whether a `v-bind` sets a DOM property: the `.prop` modifier, which the
/// parser also synthesizes for the `.foo` shorthand.
pub(crate) fn binds_dom_property(directive: &DirectiveNode<'_>) -> bool {
    directive
        .modifiers
        .iter()
        .any(|modifier| modifier.content == "prop")
}

/// The DOM property key a static `.prop` binding assigns. Vue camelizes the
/// name only for `.camel`; `.prop` alone keeps the authored key.
pub(crate) fn dom_property_key(directive: &DirectiveNode<'_>, name: &str) -> CompactString {
    if directive
        .modifiers
        .iter()
        .any(|modifier| modifier.content == "camel")
    {
        vize_carton::camelize(name).as_str().into()
    } else {
        name.into()
    }
}

/// Opens a lookup of a native element's DOM interface in the tag-name map of
/// its namespace, binding it to `__E`: `(Map extends { "tag": infer __E } ? `.
/// The caller writes the found branch, then `: fallback)` for a tag the map
/// does not list (a deprecated or unknown tag).
pub(crate) fn push_dom_element_lookup(
    output: &mut impl crate::virtual_ts::TsText,
    tag: &str,
    namespace: Namespace,
) {
    let map = match namespace {
        Namespace::Svg => crate::virtual_ts::generated_names::lib("SVGElementTagNameMap"),
        Namespace::MathMl => crate::virtual_ts::generated_names::lib("MathMLElementTagNameMap"),
        _ => crate::virtual_ts::generated_names::lib("HTMLElementTagNameMap"),
    };
    output.push('(');
    output.push_str(map.as_str());
    output.push_str(" extends { ");
    push_ts_string_literal(output, tag);
    output.push_str(": infer __E } ? ");
}

pub(crate) fn collect_native_prop_bindings(
    root: Option<&RootNode<'_>>,
    enabled: bool,
) -> NativePropBindings {
    let mut bindings = NativePropBindings::default();
    let Some(root) = root.filter(|_| enabled) else {
        return bindings;
    };
    for child in &root.children {
        collect_child_bindings(child, &mut bindings);
    }
    bindings
}

fn collect_child_bindings(child: &TemplateChildNode<'_>, bindings: &mut NativePropBindings) {
    match child {
        TemplateChildNode::Element(element) => collect_element_bindings(element, bindings),
        TemplateChildNode::If(node) => {
            for branch in &node.branches {
                for child in &branch.children {
                    collect_child_bindings(child, bindings);
                }
            }
        }
        TemplateChildNode::IfBranch(branch) => {
            for child in &branch.children {
                collect_child_bindings(child, bindings);
            }
        }
        TemplateChildNode::For(node) => {
            for child in &node.children {
                collect_child_bindings(child, bindings);
            }
        }
        _ => {}
    }
}

fn collect_element_bindings(element: &ElementNode<'_>, bindings: &mut NativePropBindings) {
    if is_native_tag(element.tag) {
        let renders_as_fragment = renders_as_fragment(element);
        for (index, prop) in element.props.iter().enumerate() {
            let PropNode::Directive(directive) = prop else {
                continue;
            };
            if let Some((range, mut binding)) = native_prop_binding(element, directive) {
                if renders_as_fragment
                    && !matches!(&binding.target, NativePropTarget::Property { name, .. } if name == "key")
                {
                    continue;
                }
                if overridden_by_later_attribute(&binding.target, element.props.get(index + 1..)) {
                    continue;
                }
                if let NativePropTarget::Spread { overridden, .. } = &mut binding.target {
                    for later in element.props.iter().skip(index + 1) {
                        match later {
                            PropNode::Attribute(attribute) => {
                                overridden.push(attribute.name.into())
                            }
                            PropNode::Directive(directive) if directive.name == "bind" => {
                                if let Some(ExpressionNode::Simple(argument)) = &directive.arg
                                    && argument.is_static
                                    && !binds_dom_property(directive)
                                {
                                    overridden.push(argument.content.into());
                                }
                            }
                            _ => {}
                        }
                    }
                }
                bindings.insert(range, binding);
            }
        }
    } else {
        for prop in &element.props {
            let PropNode::Directive(directive) = prop else {
                continue;
            };
            if directive.name == "bind"
                && let Some(ExpressionNode::Simple(argument)) = &directive.arg
                && argument.is_static
                && argument.content == "key"
                && let Some(expression) = &directive.exp
            {
                let location = expression.loc();
                bindings.insert(
                    (location.span.start, location.span.end),
                    NativePropBinding {
                        target: NativePropTarget::ComponentKey,
                        name_start: argument.loc.span.start,
                        name_end: argument.loc.span.end,
                    },
                );
            }
        }
    }
    for child in &element.children {
        collect_child_bindings(child, bindings);
    }
}

/// `vue-tsc` writes element props into one object literal in authored order,
/// so a plain `class` / `style` after `:class` / `:style` is the value
/// it checks (`<div :class="flag" class="row">` is clean). Other names
/// cannot repeat on an element.
fn overridden_by_later_attribute(
    target: &NativePropTarget,
    later: Option<&[PropNode<'_>]>,
) -> bool {
    let NativePropTarget::Property { name, .. } = target else {
        return false;
    };
    matches!(name.as_str(), "class" | "style")
        && later.unwrap_or_default().iter().any(
            |prop| matches!(prop, PropNode::Attribute(attribute) if attribute.name == name.as_str()),
        )
}

/// Whether this `<template>` stands for a fragment or a slot body rather than
/// for the DOM element of the same name.
///
/// A fragment-hosting `<template>` does not apply the HTML `<template>`
/// element's attributes, so bindings such as `:id` stay ordinary unchecked
/// expressions there. Vue's reserved `key` prop is different: recent
/// `vue-tsc` still checks it against `PropertyKey | undefined`, including the
/// nullable key shape Voicevox's `ToolBar.vue` exposes.
///
/// A bare `<template :id="1">` still renders the element and keeps its normal
/// element-prop check.
fn renders_as_fragment(element: &ElementNode<'_>) -> bool {
    element.tag == "template"
        && element.props.iter().any(|prop| match prop {
            PropNode::Directive(directive) => {
                matches!(directive.name, "for" | "if" | "else-if" | "else" | "slot")
            }
            PropNode::Attribute(_) => false,
        })
}

/// Every statically named `v-bind` on a native element is a checkable binding.
///
/// `vue-tsc` checks each one against the element's own prop type — `<a
/// :href="1">` is `TS2322` exactly like `<button :disabled="'yes'">` — so the
/// name is not filtered. An attribute the element type does not declare
/// (`:data-id`, `:aria-label`, a custom attribute) resolves through
/// `$NativeElementProp` to `unknown`, which accepts any value, so the
/// unchecked attributes stay unchecked without a name list to maintain.
///
/// A dynamic name (`:[key]="x"`) has no statically known prop to check against
/// and is skipped. Argument-less bindings check the spread operand instead.
fn native_prop_binding(
    element: &ElementNode<'_>,
    directive: &DirectiveNode<'_>,
) -> Option<((u32, u32), NativePropBinding)> {
    if directive.name != "bind" {
        return None;
    }
    let expression = directive.exp.as_ref()?;
    let expression_location = expression.loc();
    if directive.arg.is_none() {
        return Some((
            (expression_location.span.start, expression_location.span.end),
            NativePropBinding {
                target: NativePropTarget::Spread {
                    tag: element.tag.into(),
                    overridden: Vec::new(),
                },
                name_start: expression_location.span.start,
                name_end: expression_location.span.end,
            },
        ));
    }
    let ExpressionNode::Simple(argument) = directive.arg.as_ref()? else {
        return None;
    };
    if !argument.is_static {
        return None;
    }
    let target = if binds_dom_property(directive) {
        NativePropTarget::DomProperty {
            tag: element.tag.into(),
            namespace: element.ns,
            name: dom_property_key(directive, argument.content),
        }
    } else {
        NativePropTarget::Property {
            tag: element.tag.into(),
            name: argument.content.into(),
        }
    };
    Some((
        (expression_location.span.start, expression_location.span.end),
        NativePropBinding {
            target,
            name_start: argument.loc.span.start,
            name_end: argument.loc.span.end,
        },
    ))
}

pub(super) fn generate_native_prop_statement(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &TemplateExpression,
    native_prop: &NativePropBinding,
    (
        generated_expression,
        mapped_start,
        mapped_len,
        map_recovery_terminator,
        compact_read,
        share_dom_type,
        literal_target,
    ): (&str, usize, usize, bool, bool, bool, Option<u32>),
    template_offset: u32,
    indent: &str,
) {
    let name_src_start = (template_offset + native_prop.name_start) as usize;
    let name_src_end = (template_offset + native_prop.name_end) as usize;
    let value_src_start = (template_offset + expr.start) as usize;
    let value_src_end = (template_offset + expr.end) as usize;
    let gen_stmt_start = ts.len();

    let reused = literal_target.is_some_and(|id| id != expr.start);
    let check_id = literal_target.unwrap_or(expr.start);
    ts.push_str(indent);
    if !reused {
        ts.push_str(if literal_target.is_some() {
            "let "
        } else {
            "const "
        });
    }
    let check_name_start = ts.len();
    append!(*ts, "__vize_native_prop_check_{check_id}");
    let check_name_end = ts.len();
    let mut argument_anchor = None;
    if reused {
        ts.push_str(" = ");
    } else {
        match &native_prop.target {
            NativePropTarget::Property { tag, name } => {
                ts.push_str(": $NativeElementProp<$NativeElement<");
                push_ts_string_literal(ts, tag.as_str());
                ts.push_str(">, ");
                push_ts_string_literal(ts, name.as_str());
                ts.push_str("> = ");
            }
            NativePropTarget::DomProperty {
                tag,
                namespace,
                name,
            } => {
                dom_types::generate(ts, tag.as_str(), *namespace, name.as_str(), share_dom_type);
            }
            NativePropTarget::ComponentKey => {
                // Preserve optionality instead of indexing `key`, which adds
                // undefined even under exactOptionalPropertyTypes (#14226).
                ts.push_str(" = (undefined as unknown as (props: ");
                ts.push_str(crate::virtual_ts::generated_names::lib("Pick").as_str());
                ts.push_str("<$PublicComponentInputProps, \"key\">) => void)(");
                let start = ts.len();
                ts.push('{');
                argument_anchor = Some(start..ts.len());
                ts.push_str(" key: ");
            }
            NativePropTarget::Spread { tag, overridden } => {
                ts.push_str(": (");
                if !overridden.is_empty() {
                    ts.push_str(crate::virtual_ts::generated_names::lib("Omit").as_str());
                    ts.push('<');
                }
                ts.push_str("$NativeElement<");
                push_ts_string_literal(ts, tag.as_str());
                ts.push('>');
                if !overridden.is_empty() {
                    ts.push_str(", ");
                    for (index, name) in overridden.iter().enumerate() {
                        if index != 0 {
                            ts.push_str(" | ");
                        }
                        push_ts_string_literal(ts, name.as_str());
                    }
                    ts.push('>');
                }
                ts.push_str(" & ");
                ts.push_str(crate::virtual_ts::generated_names::lib("Record").as_str());
                ts.push_str("<string, unknown>) | null | undefined = ");
            }
        }
    }
    let is_spread = matches!(native_prop.target, NativePropTarget::Spread { .. });
    // Reproduce Vue's object spread: an `object`-typed or nullable bag has no
    // known fields to reject, while named fields retain their value types.
    // Assigning the operand directly would require an index signature even
    // from an otherwise valid opaque `object` bag.
    let spread_anchor = if is_spread {
        ts.push_str("{ ");
        let start = ts.len();
        ts.push_str("...");
        Some(start..ts.len())
    } else {
        None
    };
    let check_anchor_start = ts.len();
    ts.push('(');
    let check_anchor_end = ts.len();
    let value_gen_start = ts.len();
    ts.push_str(generated_expression);
    let value_full_end = ts.len();
    let value_gen_end = value_gen_start + mapped_start + mapped_len;
    if matches!(native_prop.target, NativePropTarget::ComponentKey) {
        ts.push_str(") });\n");
    } else if is_spread {
        ts.push_str(") };\n");
    } else {
        ts.push_str(");\n");
    }
    let terminator_start = value_full_end;
    let terminator_end = terminator_start + 2;
    let gen_stmt_end = if value_gen_end < value_full_end {
        value_gen_end
    } else {
        ts.len()
    };
    if !reused {
        let read_prefix = if compact_read { "" } else { "void " };
        append!(
            *ts,
            "{indent}{read_prefix}__vize_native_prop_check_{check_id}; // VBind\n"
        );
    }

    let mut sub_spans = vec![
        VizeSubSpan {
            gen_range: check_name_start..check_name_end,
            src_range: name_src_start..name_src_end,
        },
        VizeSubSpan {
            gen_range: value_gen_start..value_gen_end,
            src_range: value_src_start..value_src_end,
        },
        VizeSubSpan {
            // TypeScript anchors an assignment mismatch on this synthetic
            // wrapper. Keep it after the initializer because batch offset
            // mapping treats a sub-span end as inclusive; the shared
            // boundary must continue to prefer the authored expression.
            gen_range: check_anchor_start..check_anchor_end,
            src_range: name_src_start..name_src_end,
        },
    ];
    if let Some(gen_range) = argument_anchor {
        sub_spans.push(VizeSubSpan {
            gen_range,
            src_range: name_src_start..name_src_end,
        });
    }
    if let Some(gen_range) = spread_anchor {
        // TS2698 starts on the synthetic spread operator, not its operand.
        sub_spans.push(VizeSubSpan {
            gen_range,
            src_range: value_src_start..value_src_end,
        });
    }
    if map_recovery_terminator {
        sub_spans.push(VizeSubSpan {
            // TypeScript can recover an authored malformed expression at
            // the generated close-paren or semicolon. Keep that recovery
            // diagnostic on the closing attribute quote instead of
            // leaking an unmapped virtual-file location (#10188).
            gen_range: terminator_start..terminator_end,
            src_range: value_src_end..value_src_end.saturating_add(1),
        });
    }
    mappings.push(VizeMapping {
        gen_range: gen_stmt_start..gen_stmt_end,
        src_range: name_src_start..name_src_end,
        sub_spans,
    });
}

fn push_ts_string_literal(output: &mut impl crate::virtual_ts::TsText, value: &str) {
    output.push('"');
    for character in value.chars() {
        match character {
            '\\' => output.push_str("\\\\"),
            '"' => output.push_str("\\\""),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            _ => output.push(character),
        }
    }
    output.push('"');
}
