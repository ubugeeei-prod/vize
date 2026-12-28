//! CSS `v-bind()` arguments checked in the root template scope.
//!
//! The SFC compiler reads every `v-bind()` argument off the component's render
//! context, the same context a template expression reads, so a name or member
//! the component does not declare is a type error there too. Each authored
//! occurrence is emitted as an ordinary expression statement mapped back to its
//! bytes inside `<style>`. A free name the template scope does not declare is
//! read off the public instance, the way an unknown template name is, so a
//! member a plugin declares resolves and a missing one reports once per use.
//!
//! Only `<script setup>` components are checked: other shapes resolve their
//! template names through instance rewrites this projection does not repeat.
//! An argument it cannot place exactly stays unchecked: one that does not
//! parse, one the instance-global rewrite would reshape, and one with an
//! unknown name where the template does not read unknown names off the public
//! instance (Vue 2, strict instance globals).

use std::borrow::Cow;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{GetSpan, SourceType};
use vize_carton::{FxHashSet, String, append};

use super::context::ScopeGenerationOptions;
use super::globals::{
    has_script_setup, is_declared_template_context_name, is_strict_template_context_candidate,
    resolves_on_authored_instance, script_top_level_binding_names,
};
use crate::virtual_ts::expressions::rewrite_reserved_template_binding;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::types::VizeMapping;

const INSTANCE: &str = "__vize_css_instance";

/// One argument ready to emit: its source, file offset and the byte offsets
/// (inside the argument) of the free names read off the public instance.
struct Planned<'a> {
    expression: Cow<'a, str>,
    start: u32,
    instance_reads: Vec<(usize, &'a str)>,
}

pub(super) fn emit_css_bind_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    summary: &vize_semantic::Croquis,
    template_binding_access: &TemplateBindingAccess,
    parses: Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    options: &ScopeGenerationOptions<'_, '_>,
) {
    crate::virtual_ts::css_bind_expressions::with_current(|expressions| {
        if !expressions.is_empty() {
            emit(
                ts,
                mappings,
                summary,
                template_binding_access,
                parses,
                options,
                expressions,
            );
        }
    });
}

fn emit(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    summary: &vize_semantic::Croquis,
    template_binding_access: &TemplateBindingAccess,
    parses: Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    options: &ScopeGenerationOptions<'_, '_>,
    expressions: &[crate::virtual_ts::css_bind_expressions::CssBindExpression],
) {
    if !has_script_setup(summary) {
        return;
    }
    let public_instance = !resolves_on_authored_instance(summary, options)
        && !options.legacy_vue2
        && !options.virtual_ts_options.strict_instance_globals;
    let script_names = match options.script_content {
        Some(script) => script_top_level_binding_names(parses, script),
        None => Some(FxHashSet::default()),
    };
    let known = |name: &str| {
        !is_strict_template_context_candidate(name)
            || template_binding_access.is_known(name)
            || crate::virtual_ts::script_facts::contains_binding(summary, name)
            || crate::virtual_ts::props::is_template_model_prop(summary, name)
            || is_declared_template_context_name(name, options.virtual_ts_options)
            || options.keyed_prop_bindings.contains(name)
            || script_names
                .as_ref()
                .is_some_and(|names| names.contains(name))
    };
    let mut planned = Vec::new();
    for css in expressions {
        let expression = css.expression.as_str();
        let Some(plan) = plan_expression(expression) else {
            continue;
        };
        if rewrite_reserved_template_binding(expression, template_binding_access).is_some() {
            continue;
        }
        let instance_reads: Vec<_> = plan
            .free
            .into_iter()
            .filter(|(_, name)| !known(name))
            .collect();
        if !instance_reads.is_empty() && (!public_instance || script_names.is_none()) {
            continue;
        }
        planned.push(Planned {
            expression: plan.emitted,
            start: css.start,
            instance_reads,
        });
    }
    if planned.is_empty() {
        return;
    }
    ts.push_str("  { // CSS v-bind() expressions\n");
    let mut declared: FxHashSet<&str> = FxHashSet::default();
    for plan in &planned {
        for &(_, name) in &plan.instance_reads {
            if declared.is_empty() {
                append!(
                    *ts,
                    "  type $CssBindInstance = {{ [__K in keyof __Ctx]: __Ctx[__K] }};\n  const {INSTANCE} = undefined as unknown as $CssBindInstance;\n  void {INSTANCE};\n"
                );
            }
            if declared.insert(name) {
                append!(
                    *ts,
                    "  let {name}!: \"{name}\" extends keyof $CssBindInstance ? $CssBindInstance[\"{name}\"] : any;\n"
                );
            }
        }
    }
    for plan in &planned {
        for &(offset, name) in &plan.instance_reads {
            append!(*ts, "  void ({INSTANCE}.");
            let generated = ts.len();
            append!(*ts, "{name});\n");
            let source = plan.start as usize + offset;
            mappings.push(VizeMapping {
                gen_range: generated..generated + name.len(),
                src_range: source..source + name.len(),
                sub_spans: Vec::new(),
            });
        }
        ts.push_str("  void (");
        let generated = ts.len();
        append!(*ts, "{}); // CSS v-bind\n", plan.expression);
        let source = plan.start as usize;
        mappings.push(VizeMapping {
            gen_range: generated..generated + plan.expression.len(),
            src_range: source..source + plan.expression.len(),
            sub_spans: Vec::new(),
        });
    }
    ts.push_str("  }\n");
}

struct ExpressionPlan<'a> {
    free: Vec<(usize, &'a str)>,
    emitted: Cow<'a, str>,
}

/// The free names and emitted text of one exactly parsed CSS argument.
/// Leave line-comment arguments unchecked, as before.
fn plan_expression(expression: &str) -> Option<ExpressionPlan<'_>> {
    if expression.trim().is_empty() || expression.contains("//") {
        return None;
    }
    let allocator = Allocator::default();
    let mut wrapped = String::with_capacity(expression.len() + 4);
    append!(wrapped, "({expression}\n);");
    let parsed = Parser::new(&allocator, wrapped.as_str(), SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() || parsed.program.body.len() != 1 {
        return None;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    let scoping = semantic.scoping();
    let mut names: Vec<(usize, &str)> = scoping
        .root_unresolved_references_ids()
        .flatten()
        .filter_map(|id| {
            let reference = scoping.get_reference(id);
            if reference.is_type() {
                return None;
            }
            let span = semantic.nodes().get_node(reference.node_id()).span();
            let start = (span.start as usize).checked_sub(1)?;
            let name = expression.get(start..(span.end as usize).checked_sub(1)?)?;
            Some((start, name))
        })
        .collect();
    names.sort_unstable_by_key(|(offset, _)| *offset);
    // CSS comments do not opt into TypeScript diagnostic suppression. Neutralize
    // directive marker bytes only inside parser-proven comments, preserving
    // the authored byte and UTF-16 widths, line structure and literal values.
    let mut emitted = Cow::Borrowed(expression);
    for comment in &parsed.program.comments {
        let start = (comment.span.start as usize).checked_sub(1)?;
        let end = (comment.span.end as usize).checked_sub(1)?;
        let text = expression.get(start..end)?;
        if text.contains('@') {
            emitted
                .to_mut()
                .replace_range(start..end, &text.replace('@', " "));
        }
    }
    Some(ExpressionPlan {
        free: names,
        emitted,
    })
}

#[cfg(test)]
mod tests {
    use super::plan_expression;

    fn free_names(expression: &str) -> Option<Vec<(usize, &str)>> {
        Some(plan_expression(expression)?.free)
    }

    #[test]
    fn free_names_skip_members_locals_and_unparsable_arguments() {
        assert_eq!(
            free_names("theme.nope + size").unwrap(),
            [(0, "theme"), (13, "size")]
        );
        assert_eq!(free_names("list.map((x) => x.id)").unwrap(), [(0, "list")]);
        assert!(free_names("a +").is_none());
        assert!(free_names("a; b").is_none());
        assert_eq!(free_names("a /* note */").unwrap(), [(0, "a")]);
        assert!(free_names("a /* unterminated").is_none());
        assert!(free_names("a // line").is_none());
    }

    #[test]
    fn block_comments_preserve_width_and_literal_markers() {
        let input = "/* 雪 @ts-ignore */ theme.missing + '/* @ts-ignore */'";
        let plan = plan_expression(input).unwrap();
        assert_eq!(plan.free, [(input.find("theme").unwrap(), "theme")]);
        assert_eq!(
            plan.emitted,
            "/* 雪  ts-ignore */ theme.missing + '/* @ts-ignore */'"
        );
        assert_eq!(input.len(), plan.emitted.len());
        assert_eq!(
            input.encode_utf16().count(),
            plan.emitted.encode_utf16().count()
        );
    }
}
