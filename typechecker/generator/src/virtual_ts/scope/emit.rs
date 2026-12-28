//! Shared text-emission helpers for v-for loops and v-slot prop types.

use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use oxc_syntax::identifier::is_identifier_part;
use vize_carton::append;
use vize_carton::cstr;
use vize_semantic::{Scope, ScopeData};
use vize_shared_lib::ts;

use crate::virtual_ts::expressions::{
    map_rewritten_template_binding, rewrite_reserved_template_binding,
};
use crate::virtual_ts::types::VizeMapping;

mod slot_parameter;
pub(super) use slot_parameter::{slot_parameter, split_slot_pattern_annotation};

#[derive(Clone, Copy)]
pub(super) struct SlotParameterPart<'a> {
    pub(super) text: &'a str,
    pub(super) start: usize,
}

#[derive(Clone, Copy)]
pub(super) struct SlotParameter<'a> {
    pub(super) pattern: SlotParameterPart<'a>,
    pub(super) annotation: Option<SlotParameterPart<'a>>,
    pub(super) default: Option<SlotParameterPart<'a>>,
}

#[derive(Clone, Copy)]
pub(super) struct SlotParameterGeneratedParts {
    pub(super) function_start: usize,
    pub(super) pattern_start: usize,
    pub(super) annotation_start: Option<usize>,
    pub(super) payload_index_start: Option<usize>,
    pub(super) default_start: Option<usize>,
}

/// Emit a slot scope with the accepted annotation (or inferred slot payload).
pub(super) fn emit_slot_function_open(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    function_name: &str,
    props_pattern: &str,
    props_type: &str,
    capture: bool,
    (annotation_start, body): (
        Option<usize>,
        impl FnOnce(&mut crate::virtual_ts::TextBuf, SlotParameterGeneratedParts),
    ),
) {
    let declaration = if capture {
        cstr!("var {function_name} = function")
    } else {
        cstr!("void function {function_name}")
    };
    let parameter = slot_parameter(props_pattern);
    let pattern = parameter.pattern.text;
    let function_start = ts.len();
    let pattern_start = function_start + indent.len() + declaration.len() + 1;
    let emitted_annotation_start = pattern_start + pattern.len() + 2;
    let generated_parts = SlotParameterGeneratedParts {
        function_start,
        pattern_start,
        annotation_start,
        payload_index_start: annotation_start
            .and_then(|_| props_type.strip_suffix("[0]"))
            .map(|prefix| emitted_annotation_start + prefix.len() + 1),
        default_start: parameter
            .default
            .map(|_| emitted_annotation_start + props_type.len() + 3),
    };
    let params = parameter.default.map_or_else(
        || cstr!("{pattern}: {props_type}"),
        |default| cstr!("{pattern}: {props_type} = {}", default.text),
    );
    append!(*ts, "{indent}{declaration}({params})");
    // The `{` and `};` are one tight group, so the closer cannot drift.
    ts! { &mut *ts =>
        #(" ") {
            #("\n")
            #{ body(__ts, generated_parts); }
            #indent
        }
        #(";\n")
    }
}

/// Infer the scope parameter through Vue's constrained annotated-slot call.
/// A rejected annotation leaves the declared slot signature as the inferred
/// constraint, while an accepted annotation remains the actual parameter type.
/// Map the callback start separately from the annotation's authored bytes;
/// the replay has no diagnostic ownership for either.
pub(super) fn emit_slot_annotation_parameter(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    binding: &str,
    slot_member_type: &str,
    annotation: &str,
    diagnostic: Option<(&mut Vec<VizeMapping>, usize)>,
) -> usize {
    append!(
        *ts,
        "{indent}const {binding} = (undefined as unknown as <__S, __D extends __S>(slot: __S, decl: __D) => __D extends (...args: infer __P) => any ? __P : any[])(undefined as unknown as ({slot_member_type}), "
    );
    if let Some((diagnostics, expression_start)) = diagnostic {
        diagnostics.push(VizeMapping {
            gen_range: ts.len()..ts.len() + 1,
            src_range: expression_start..expression_start + 1,
            sub_spans: Vec::new(),
        });
    }
    // A callback parameter named _ shadows a script binding in an
    // authored type query such as `props: typeof _`. Use an underscore
    // run longer than any in the annotation, even for untracked globals.
    ts.push_str("(_");
    let longest = annotation_underscore_run(annotation);
    for _ in 0..longest {
        ts.push('_');
    }
    ts.push_str(": ");
    let annotation_start = ts.len();
    append!(*ts, "{annotation}) => [] as any);\n");
    annotation_start
}

/// The raw spelling catches ordinary references at no parse cost. An escaped
/// identifier can spell underscores without any underscore bytes; inspect
/// normalized AST references when escapes occur, including type-query roots.
fn annotation_underscore_run(annotation: &str) -> usize {
    let mut longest = annotation
        .as_bytes()
        .split(|byte| *byte != b'_')
        .map(<[u8]>::len)
        .max()
        .unwrap_or(0);
    if annotation.contains('\\') {
        use oxc_ast::ast::IdentifierReference;
        use oxc_ast_visit::Visit;

        struct UnderscoreReferences(usize);
        impl<'a> Visit<'a> for UnderscoreReferences {
            fn visit_identifier_reference(&mut self, reference: &IdentifierReference<'a>) {
                let name = reference.name.as_str();
                if name.bytes().all(|byte| byte == b'_') {
                    self.0 = self.0.max(name.len());
                }
            }
        }

        let source = cstr!("type __VizeSlotAnnotation = {annotation};");
        let allocator = oxc_allocator::Allocator::default();
        let parsed =
            oxc_parser::Parser::new(&allocator, &source, oxc_span::SourceType::ts()).parse();
        let mut references = UnderscoreReferences(longest);
        references.visit_program(&parsed.program);
        longest = references.0;
    }
    longest
}

pub(super) fn append_v_for_comment(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    label: &str,
    alias: &str,
    source: &str,
) {
    // The comment is one line. A line break in the alias or the source would
    // otherwise become code and stop the semantic pass (#12932).
    append!(*ts, "\n{indent}// {label}: ");
    push_comment_text(ts, alias);
    append!(*ts, " in ");
    push_comment_text(ts, source);
    ts.push('\n');
}

fn push_comment_text(ts: &mut crate::virtual_ts::TextBuf, text: &str) {
    for c in text.chars() {
        if c == '\n' || c == '\r' {
            ts.push(' ');
        } else {
            ts.push(c);
        }
    }
}

/// Emit the opening of a v-for scope as
/// a source capture followed by `for (const [value, key, index] of source) {`.
///
/// The `__vForList` helper types the destructured tuple from the
/// source kind: arrays/iterables/numbers/strings keep a numeric `key`, while an
/// object source yields `value: T[keyof T]` and `key: keyof T` (matching
/// vue-tsc) instead of the old array-only `(source).forEach` assumption that
/// mis-typed objects and raised spurious TS2339/TS2537. The source expression is
/// rewritten through the template-prop bridge so a source such as `messages`
/// resolves to `__props.messages`; all other authored syntax stays verbatim.
/// Mappings written while the loop header is emitted. Callers that keep a
/// diagnostics copy pass the whole [`super::context::ScopeMappings`].
pub(super) trait AsMappings {
    fn as_mappings(&mut self) -> &mut Vec<VizeMapping>;
}

impl AsMappings for Vec<VizeMapping> {
    fn as_mappings(&mut self) -> &mut Vec<VizeMapping> {
        self
    }
}

impl AsMappings for super::context::ScopeMappings<'_> {
    fn as_mappings(&mut self) -> &mut Vec<VizeMapping> {
        self.navigation
    }
}

#[expect(
    clippy::too_many_arguments,
    clippy::redundant_closure_call,
    reason = "independent emitter inputs and a ts! interpolation writer"
)]
pub(super) fn emit_v_for_loop_open<M>(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut M,
    template_offset: u32,
    source_offset: Option<u32>,
    // A replay of a loop the template pass already maps leaves its aliases
    // unmapped, so their diagnostics are reported once.
    map_aliases: bool,
    indent: &str,
    scope: &Scope,
    template_binding_access: &TemplateBindingAccess,
    capture: bool,
    body: impl FnOnce(&mut crate::virtual_ts::TextBuf, &mut M),
) where
    M: AsMappings,
{
    // The scope is authoritative for both the loop shape and the alias
    // declaration offsets, so the v-for data is read from it directly.
    let ScopeData::VFor(data) = scope.data() else {
        body(ts, mappings);
        return;
    };
    // Loop bindings are in the TDZ while a for-of RHS is evaluated. Vue
    // evaluates the source in the parent scope, so capture it before entering
    // the loop. A block also isolates repeated projections of this scope.
    // The block braces and the `for` braces are each one `ts!`.
    let scope_id = scope.id.as_u32();
    ts! { &mut *ts =>
        #indent
        {
            #("\n")
            #{
                if capture {
                    append!(*__ts, "{indent}var __vize_slot_scope_{scope_id} = (() => {{\n");
                }
                (move |ts: &mut crate::virtual_ts::TextBuf| {
                    let source_name = cstr!("__vize_v_for_source_{scope_id}");
                    append!(*ts, "{indent}const {source_name} = __vForList(");
                    let source_gen_start = ts.len();
                    // A loop source runs before that loop's own aliases are introduced.
                    let parent_access =
                        template_binding_access.for_scope(scope.parent().unwrap_or(scope.id));
                    let template_binding_access = &parent_access;
                    let rewritten_source = rewrite_reserved_template_binding(
                        data.source.as_str(),
                        template_binding_access,
                    );
                    let source_text = rewritten_source
                        .as_ref()
                        .map_or(data.source.as_str(), |source| source.as_str());
                    let isolated_source =
                        crate::virtual_ts::expressions::isolate_incomplete_expression(source_text);
                    ts.push_str(isolated_source.as_str());
                    let (mapped_start, mapped_len) = isolated_source.mapped_bounds();
                    let source_gen_end = source_gen_start + mapped_start + mapped_len;
                    if let Some(source_offset) = source_offset {
                        // A replay of this loop repairs the same source again.
                        if map_aliases && isolated_source.is_owned() {
                            crate::virtual_ts::repaired_values::record(
                                source_offset,
                                source_offset + data.source.len() as u32,
                            );
                        }
                        let source_start = (template_offset + source_offset) as usize;
                        mappings.as_mappings().push(VizeMapping {
                            gen_range: source_gen_start..source_gen_end,
                            src_range: source_start..(source_start + data.source.len()),
                            sub_spans: Vec::new(),
                        });
                        map_rewritten_template_binding(
                            ts,
                            mappings.as_mappings(),
                            source_gen_start,
                            source_start,
                            data.source.as_str(),
                            template_binding_access,
                        );
                    }
                    ts.push_str(");\n");
                    append!(*ts, "{indent}for (const [");
                    // The alias pattern is emitted verbatim, so each binding identifier sits at
                    // the same relative offset in the generated pattern as in the authored one.
                    // Mapping it to the binding's declaration offset makes hover, definition
                    // and references answer at the `v-for="it in …"` declaration itself, not
                    // only at use sites (#3894).
                    let pattern_gen_start = ts.len();
                    ts.push_str(data.value_alias.as_str());
                    for name in data.value_bindings.iter().filter(|_| map_aliases) {
                        if let Some(relative) =
                            pattern_identifier_offset(data.value_alias.as_str(), name)
                        {
                            map_alias(
                                mappings.as_mappings(),
                                scope,
                                template_offset,
                                name,
                                pattern_gen_start + relative,
                            );
                        }
                    }
                    if let Some(key) = data.key_alias.as_deref() {
                        ts.push_str(", ");
                        if map_aliases {
                            map_alias(mappings.as_mappings(), scope, template_offset, key, ts.len());
                        }
                        ts.push_str(key);
                    } else if data.index_alias.is_some() {
                        // Keep the index in the third tuple slot even when no key alias is bound.
                        ts.push_str(", _key");
                    }
                    if let Some(index) = data.index_alias.as_deref() {
                        ts.push_str(", ");
                        if map_aliases {
                            map_alias(mappings.as_mappings(), scope, template_offset, index, ts.len());
                        }
                        ts.push_str(index);
                    }
                    append!(*ts, "] of {source_name})");
                    ts! { &mut *ts =>
                        #(" ") {
                            #("\n")
                            #{ body(__ts, mappings); }
                            #indent
                        }
                        #("\n")
                    }
                })(__ts);
                if capture {
                    append!(*__ts, "{indent}return [];\n{indent}}})();\n");
                }
            }
            #indent
        }
        #("\n")
    }
}

pub(super) fn pattern_identifier_offset(pattern: &str, name: &str) -> Option<usize> {
    pattern
        .match_indices(name)
        .find(|(at, _)| is_declaration_token(pattern, *at, name.len()))
        .map(|(at, _)| at)
}

/// Whether the `[at, at + len)` slice of `text` is a binding declaration.
///
/// It must not be part of a longer identifier — bounded by ECMAScript's
/// `IdentifierPart`, so `it` matches neither inside `éit` the way a byte-wise
/// ASCII test would nor inside `a\u{301}it` or `it\u{200C}tail`, which a
/// `char::is_alphanumeric` test would miss — and must not be the property of a
/// member access (`{ kind = other.it, it }`), which references another binding
/// instead of declaring this one. A rest element (`[first, ...rest]`) is a
/// declaration and stays eligible.
fn is_declaration_token(text: &str, at: usize, len: usize) -> bool {
    let (Some(leading), Some(trailing)) = (text.get(..at), text.get(at + len..)) else {
        return false;
    };
    let before = leading.chars().next_back();
    let after = trailing.chars().next();
    if before.is_some_and(is_identifier_part) || after.is_some_and(is_identifier_part) {
        return false;
    }
    before != Some('.') || leading.ends_with("..")
}

/// Map one emitted alias identifier back to its authored declaration span.
fn map_alias(
    mappings: &mut Vec<VizeMapping>,
    scope: &Scope,
    template_offset: u32,
    name: &str,
    gen_start: usize,
) {
    let Some(binding) = scope.get_binding(name) else {
        return;
    };
    // Offset zero is the drawer's "never recorded" default; a real alias can
    // never start the template.
    if binding.declaration_offset == 0 {
        return;
    }
    let src_start = (template_offset + binding.declaration_offset) as usize;
    mappings.push(VizeMapping {
        gen_range: gen_start..(gen_start + name.len()),
        src_range: src_start..(src_start + name.len()),
        sub_spans: Vec::new(),
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn pattern_identifier_offsets_respect_word_boundaries() {
        assert_eq!(super::pattern_identifier_offset("it", "it"), Some(0));
        assert_eq!(
            super::pattern_identifier_offset("{ id, name }", "name"),
            Some(6)
        );
        // `item` must not match the `it` prefix.
        assert_eq!(super::pattern_identifier_offset("item", "it"), None);
        // A different binding's default value does not shadow the position.
        assert_eq!(
            super::pattern_identifier_offset("{ kind = fallback, it }", "it"),
            Some(19)
        );
        // A default value referencing a member named like the binding is a
        // reference, not the declaration.
        assert_eq!(
            super::pattern_identifier_offset("{ kind = other.it, it }", "it"),
            Some(19)
        );
        // A non-ASCII identifier that ends with the binding name is a
        // different identifier.
        // `é` is two bytes, so the declared `it` starts at byte 8.
        assert_eq!(
            super::pattern_identifier_offset("{ éit, it }", "it"),
            Some(8)
        );
        // A combining mark and a zero-width joiner continue an identifier too,
        // so neither host identifier yields the binding position.
        assert_eq!(
            super::pattern_identifier_offset("{ a\u{301}it, it }", "it"),
            Some(9)
        );
        assert_eq!(
            super::pattern_identifier_offset("{ it\u{200c}tail, it }", "it"),
            Some(13)
        );
        // A rest element declares its binding.
        assert_eq!(
            super::pattern_identifier_offset("[first, ...it]", "it"),
            Some(11)
        );
    }

    #[test]
    fn multi_line_v_for_alias_stays_inside_the_scope_comment() {
        let alias = "{\n      bar,\n      baz,\n    }";
        let source = "items\r\n";
        let mut ts = crate::virtual_ts::TextBuf::default();
        super::append_v_for_comment(&mut ts, "  ", "v-for scope", alias, source);
        let flat = |text: &str| text.replace(['\n', '\r'], " ");
        let expected = format!("\n  // v-for scope: {} in {}\n", flat(alias), flat(source));
        assert_eq!(ts.as_str(), expected);
        assert_eq!(
            ts.as_str().lines().filter(|line| !line.is_empty()).count(),
            1
        );
    }
}
