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
use vize_ast::{DirectiveNode, Namespace};
use vize_carton::{CompactString, FxHashMap, append};
use vize_semantic::TemplateExpression;

mod bindings;
mod dom_types;

pub(crate) use bindings::collect_native_prop_bindings;

pub(crate) type NativePropBindings = FxHashMap<(u32, u32), NativePropBinding>;

pub(crate) struct NativePropBinding {
    target: NativePropTarget,
    name_start: u32,
    name_end: u32,
}

/// The value a dynamic `<component>` renders, as the template scope binds it.
#[derive(Clone)]
pub(crate) struct DynamicComponentKey {
    reference: CompactString,
    /// An authored binding the template rewrites like any other read, rather
    /// than the inference-only alias declared for the `:is` expression.
    authored: bool,
}

impl NativePropBinding {
    /// The authored binding a dynamic `<component>` key is typed through.
    pub(super) fn authored_component_reference(&self) -> Option<&str> {
        match &self.target {
            NativePropTarget::ComponentKey {
                dynamic: Some(dynamic),
            } if dynamic.authored => Some(dynamic.reference.as_str()),
            _ => None,
        }
    }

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
    /// Vue's reserved `key` on a component, typed through the `:is` value of
    /// a dynamic `<component>`.
    ComponentKey {
        dynamic: Option<DynamicComponentKey>,
    },
    Spread {
        tag: CompactString,
        overridden: Vec<CompactString>,
        /// A later `:[name]` may override any key, so only the operand's
        /// object shape is checked.
        any_key_overridden: bool,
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

pub(super) struct NativePropStatement<'a> {
    pub(super) generated_expression: &'a str,
    pub(super) mapped_start: usize,
    pub(super) mapped_len: usize,
    pub(super) map_recovery_terminator: bool,
    pub(super) compact_read: bool,
    pub(super) share_dom_type: bool,
    pub(super) literal_target: Option<u32>,
    pub(super) component_reference: Option<&'a str>,
    pub(super) comments_elided: bool,
}

pub(super) fn generate_native_prop_statement(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &TemplateExpression,
    native_prop: &NativePropBinding,
    NativePropStatement {
        generated_expression,
        mapped_start,
        mapped_len,
        map_recovery_terminator,
        compact_read,
        share_dom_type,
        literal_target,
        component_reference,
        comments_elided,
    }: NativePropStatement<'_>,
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
    let mut key_anchor = None;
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
            NativePropTarget::ComponentKey { dynamic } => {
                // Preserve optionality instead of indexing `key`, which adds
                // undefined even under exactOptionalPropertyTypes.
                let pick = crate::virtual_ts::generated_names::lib("Pick");
                if let Some(dynamic) = dynamic {
                    // `vue-tsc` constructs the `:is` value to find its props,
                    // so only a constructor (each member of a union) declares
                    // Vue's `key`; a tag name or a `VNode` accepts any key.
                    ts.push_str(
                        " = (undefined as unknown as <__C>(component: __C) => (props: __C extends new (...args: any) => any ? ",
                    );
                    ts.push_str(pick.as_str());
                    ts.push_str(
                        "<$PublicComponentInputProps, \"key\"> : { key?: unknown }) => void)(",
                    );
                    ts.push_str(component_reference.unwrap_or(dynamic.reference.as_str()));
                    ts.push_str(")(");
                } else {
                    ts.push_str(" = (undefined as unknown as (props: ");
                    ts.push_str(pick.as_str());
                    ts.push_str("<$PublicComponentInputProps, \"key\">) => void)(");
                }
                let start = ts.len();
                ts.push('{');
                argument_anchor = Some(start..ts.len());
                ts.push(' ');
                // TypeScript reports the mismatch on the property name, which
                // `vue-tsc` maps to the start of the authored `key`. The span
                // keeps the colon so it never reads as a copied prop name the
                // editor could rename: the reserved key has no declaration.
                let key_start = ts.len();
                ts.push_str("key:");
                key_anchor = Some(key_start..ts.len());
                ts.push(' ');
            }
            NativePropTarget::Spread {
                tag,
                overridden,
                any_key_overridden,
            } => {
                ts.push_str(": (");
                if !*any_key_overridden {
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
                }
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
    if matches!(native_prop.target, NativePropTarget::ComponentKey { .. }) {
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
    if comments_elided {
        // The precise fragments win point diagnostics, but the complete
        // value remains available for type-aware lint probes.
        sub_spans.splice(
            1..1,
            super::comment_spans::stripped_comment_sub_spans(
                expr.content.as_str(),
                value_src_start,
                generated_expression,
                value_gen_start,
                true,
            ),
        );
    }
    for gen_range in argument_anchor.into_iter().chain(key_anchor) {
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
