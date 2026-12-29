use oxc_allocator::Allocator;
use oxc_ast::ast::{BindingPattern, Expression, Statement, VariableDeclarationKind};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_carton::{FxHashSet, String, cstr};
use vize_semantic::{
    Croquis, ScopeData, ScopeKind, TemplateExpressionKind, script_parser::ScriptParses,
};

/// Only wrappers proven not to have authored writes may use the unwrapped
/// template shadow. Model writebacks have their own captured type check;
/// unrepresented pattern syntax or failed analysis keeps original bindings.
pub(super) fn read_only(summary: &Croquis, legacy: bool) -> FxHashSet<String> {
    if legacy {
        return FxHashSet::default();
    }
    use vize_semantic::reactivity::ReactiveKind;
    let mut candidates: FxHashSet<String> = summary
        .reactivity
        .sources()
        .iter()
        .filter(|source| summary.macros.props_object_local() != Some(source.name.as_str()))
        .filter(|source| {
            matches!(
                source.kind,
                ReactiveKind::Readonly | ReactiveKind::ShallowReadonly
            )
        })
        .map(|source| source.name.as_str().into())
        .collect();
    if candidates.is_empty() || has_unrepresented_pattern(summary) {
        return FxHashSet::default();
    }
    // Wrapped model targets do not use the bare-name captured writeback yet.
    // Keep the original binding rather than losing its assignment restriction.
    for entry in &summary.template_expressions {
        if entry.kind == TemplateExpressionKind::VModel {
            exclude_wrapped_model(entry.content.as_str(), &mut candidates);
        }
    }
    let mut expressions = FxHashSet::<String>::default();
    let mut visit = |source: &str| {
        // This expression may have multiple semantic carriers, but parse
        // only once; excluding a locally shadowed name is conservative.
        if expressions.insert(source.into()) {
            exclude_writes(source, &mut candidates);
        }
    };
    for entry in &summary.template_expressions {
        visit(entry.content.as_str());
        if let Some(guard) = &entry.vif_guard {
            visit(guard.as_str());
        }
    }
    for usage in vize_semantic::facts::component_usage_slice(summary) {
        if let Some(guard) = &usage.vif_guard {
            visit(guard.as_str());
        }
        for prop in &usage.props {
            if prop.is_dynamic
                && let Some(value) = &prop.value
            {
                visit(value.as_str());
            }
        }
        for event in &usage.events {
            if let Some(handler) = &event.handler {
                visit(handler.as_str());
            }
        }
        for spread in &usage.spread_props {
            visit(spread.expression.as_str());
        }
    }
    for scope in summary.scopes.iter() {
        match scope.data() {
            ScopeData::VFor(data) => {
                visit(data.source.as_str());
                if let Some(key) = &data.key_expression {
                    visit(key.as_str());
                }
            }
            ScopeData::EventHandler(data) => {
                if let Some(handler) = &data.handler_expression {
                    visit(handler.as_str());
                }
            }
            _ => {}
        }
    }
    // CSS arguments have a separate temporary lifetime, so do not retain
    // borrowed source text in the deduplication set here.
    crate::virtual_ts::css_bind_expressions::with_current(|expressions| {
        for expression in expressions {
            exclude_writes(expression.expression.as_str(), &mut candidates);
        }
    });
    candidates
}

fn has_unrepresented_pattern(summary: &Croquis) -> bool {
    summary.scopes.iter().any(|scope| match scope.data() {
        ScopeData::VFor(data) => {
            !read_only_binding(data.value_alias.as_str())
                || data
                    .key_alias
                    .as_ref()
                    .is_some_and(|alias| !read_only_binding(alias.as_str()))
                || data
                    .index_alias
                    .as_ref()
                    .is_some_and(|alias| !read_only_binding(alias.as_str()))
        }
        ScopeData::VSlot(data) => data
            .props_pattern
            .as_ref()
            .is_some_and(|pattern| !read_only_binding(pattern.as_str())),
        _ => matches!(scope.kind, ScopeKind::VMatch | ScopeKind::VWhen),
    })
}

fn read_only_binding(source: &str) -> bool {
    plain_binding(source) || crate::virtual_ts::helpers::read_only_pattern(source)
}

fn plain_binding(source: &str) -> bool {
    let mut chars = source.trim().chars();
    chars
        .next()
        .is_some_and(|ch| ch.is_ascii_alphabetic() || matches!(ch, '_' | '$'))
        && chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$'))
}

/// Only actual const declarations are eligible for a readonly projection.
/// SetupReactiveConst can also describe authored let/var bindings initialized
/// by a reactive API, whose lexical control flow must remain unchanged.
pub(super) fn const_shadows(
    parses: Option<&ScriptParses<'_>>,
    script: Option<&str>,
    candidates: &FxHashSet<String>,
) -> FxHashSet<String> {
    let Some(script) = script.filter(|_| !candidates.is_empty()) else {
        return FxHashSet::default();
    };
    super::deferred_bindings::with_setup_parse(parses, script, |parsed| {
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return FxHashSet::default();
        }
        parsed
            .program
            .body
            .iter()
            .filter_map(|statement| {
                let Statement::VariableDeclaration(declaration) = statement else {
                    return None;
                };
                (declaration.kind == VariableDeclarationKind::Const).then_some(declaration)
            })
            .flat_map(|declaration| &declaration.declarations)
            .filter_map(|declarator| {
                let BindingPattern::BindingIdentifier(identifier) = &declarator.id else {
                    return None;
                };
                candidates
                    .contains(identifier.name.as_str())
                    .then(|| identifier.name.as_str().into())
            })
            .collect()
    })
}

fn exclude_wrapped_model(source: &str, candidates: &mut FxHashSet<String>) {
    if candidates.is_empty() {
        return;
    }
    let (stripped, _) = vize_semantic::drawer::strip_js_comments_with_offsets(source);
    let allocator = Allocator::default();
    let Ok(expression) = Parser::new(&allocator, &stripped, SourceType::ts()).parse_expression()
    else {
        // The regular write witness separately handles failed expressions.
        return;
    };
    if let Expression::Identifier(identifier) = expression.get_inner_expression()
        && stripped.trim() != identifier.name.as_str()
    {
        candidates.remove(identifier.name.as_str());
    }
}

fn exclude_writes(source: &str, candidates: &mut FxHashSet<String>) {
    if candidates.is_empty()
        || !candidates.iter().any(|name| source.contains(name.as_str()))
            && !source.contains("\\u")
            && !source.contains("eval")
    {
        return;
    }
    let allocator = Allocator::default();
    let expression = cstr!("({source}\n)");
    let parsed = Parser::new(&allocator, &expression, SourceType::tsx()).parse();
    let body;
    let parsed = if parsed.panicked || !parsed.diagnostics.is_empty() {
        body = cstr!("(() => {{\n{source}\n}})");
        Parser::new(&allocator, &body, SourceType::tsx()).parse()
    } else {
        parsed
    };
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        candidates.clear();
        return;
    }
    let built = SemanticBuilder::new()
        .with_check_syntax_error(true)
        .with_build_nodes(true)
        .build(&parsed.program);
    let scoping = built.semantic.scoping();
    if !built.diagnostics.is_empty()
        || scoping
            .scope_descendants_from_root()
            .any(|scope| scoping.scope_flags(scope).contains_direct_eval())
    {
        candidates.clear();
        return;
    }
    for id in scoping.root_unresolved_references_ids().flatten() {
        let reference = scoping.get_reference(id);
        if reference.flags().is_write() {
            candidates.remove(built.semantic.reference_name(reference));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{FxHashSet, exclude_writes};

    #[test]
    fn effectful_template_patterns_keep_original_binding() {
        use vize_semantic::{Analyzer, AnalyzerOptions};
        let script = "import { readonly, ref } from 'vue'; const ro = readonly(ref(0));";
        for template in [
            r#"<div v-for="({ [ro++]: item }) in [{x:1}]">{{item}}</div>"#,
            r#"<div v-for="({item = \u0072o++}) in [{}]">{{item}}</div>"#,
            r#"<Child v-slot="{ [ro++]: item }">{{item}}</Child>"#,
            r#"<Child v-slot="{item = \u0072o++}">{{item}}</Child>"#,
        ] {
            let allocator = vize_carton::Allocator::new();
            let (root, _) = vize_parser::parse(&allocator, template);
            let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
            analyzer.analyze_script_setup(script);
            analyzer.analyze_template(&root);
            let summary = analyzer.finish();
            assert_eq!(
                super::read_only(&summary, false),
                FxHashSet::default(),
                "{template}"
            );
        }
    }

    #[test]
    fn static_destructuring_patterns_allow_readonly_projection() {
        use vize_semantic::{Analyzer, AnalyzerOptions};
        let script = "import { readonly, ref } from 'vue'; const ro = readonly(ref(0));";
        for template in [
            r#"<div v-for="{ id } in [{id:1}]">{{id}}</div>"#,
            r#"<div v-for="{ id: a, nested: { b }, ...rest } in [{id:1,nested:{b:2}}]">{{a}}{{b}}{{rest}}</div>"#,
            r#"<div v-for="[a,b] in [[1,2]]">{{a}}{{b}}</div>"#,
            r#"<Child v-slot="{ id }">{{id}}</Child>"#,
            r#"<Child v-slot="{ id: a, nested: { b }, ...rest }">{{a}}{{b}}{{rest}}</Child>"#,
            r#"<Child v-slot="[a, b]">{{a}}{{b}}</Child>"#,
        ] {
            let allocator = vize_carton::Allocator::new();
            let (root, _) = vize_parser::parse(&allocator, template);
            let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
            analyzer.analyze_script_setup(script);
            analyzer.analyze_template(&root);
            let summary = analyzer.finish();
            let expected: FxHashSet<_> = ["ro".into()].into_iter().collect();
            assert_eq!(super::read_only(&summary, false), expected, "{template}");
        }
    }

    #[test]
    fn anonymous_statement_probe_keeps_same_named_authored_write() {
        let mut candidates: FxHashSet<_> = ["__vize_write_probe".into()].into_iter().collect();
        exclude_writes("if (true) __vize_write_probe++", &mut candidates);
        assert_eq!(candidates, FxHashSet::default());
    }

    #[test]
    fn wrapped_model_binding_retains_original_type_but_bare_capture_remains() {
        for (source, retained) in [
            ("ro!", false),
            ("(ro)", false),
            ("((ro!))", false),
            ("ro as number", false),
            ("ro /* tail */", true),
            ("ro.value", true),
            ("state.ro", true),
            ("ro", true),
        ] {
            let mut candidates: FxHashSet<_> = ["ro".into()].into_iter().collect();
            super::exclude_wrapped_model(source, &mut candidates);
            let expected: FxHashSet<_> = if retained {
                ["ro".into()].into_iter().collect()
            } else {
                FxHashSet::default()
            };
            assert_eq!(candidates, expected, "{source}");
        }
    }

    #[test]
    fn conservative_write_witness_handles_functions_and_bindings() {
        let cases = [
            ("ro++", true),
            ("() => ro++", true),
            ("if ($event.shiftKey) return; ro++", true),
            ("([other, ro] = [1,2])", true),
            ("({ ro } = { ro: 2 })", true),
            ("ro = ", true),
            ("ro.toFixed()", false),
            ("ro.value++", false),
            ("() => { let ro = 0; ro++ }", false),
            ("(ro) => ro++", false),
            ("other.ro++", false),
            ("'ro++'", false),
        ];
        for (source, expected) in cases {
            let mut candidates: FxHashSet<_> = ["ro".into()].into_iter().collect();
            exclude_writes(source, &mut candidates);
            assert_eq!(candidates.is_empty(), expected, "{source}");
        }
    }
}
