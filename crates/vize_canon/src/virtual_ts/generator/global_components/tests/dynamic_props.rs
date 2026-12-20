//! #8003's real namespace props must retain their component constructor.

use super::generate;

const CHOICE: &str = "import { defineComponent } from 'vue'; const Choice = defineComponent({ props: { count: { type: Number, required: true } } });";

#[test]
fn dynamic_namespace_props_resolve_the_exact_value_in_both_registry_modes() {
    for (declarations, expression, reference) in [
        (
            "const registry = { Choice };",
            "registry.Choice",
            "registry.Choice",
        ),
        (
            "const Registry = { Choice: 'button' }; const registry = { Choice };",
            "registry.Choice",
            "registry.Choice",
        ),
        (
            "const registry = { nested: { Choice } };",
            "registry.nested.Choice",
            "registry.nested.Choice",
        ),
        (
            "const Registry = { Choice };",
            r"Regis\u0074ry.Choice",
            "Registry.Choice",
        ),
        (
            "const { alt } = defineProps<{ as: { Choice: typeof Choice }; alt?: string }>();",
            "as.Choice",
            "_as.Choice",
        ),
    ] {
        let script = vize_carton::cstr!("{CHOICE} {declarations}");
        let template = vize_carton::cstr!("<component :is=\"{expression}\" count=\"wrong\" />");
        for checked in [true, false] {
            let output = generate(&script, &template, checked);
            let captured = matches!(expression, "registry.Choice" | "registry.nested.Choice");
            let constructor = if captured {
                "__vize_dynamic_is_0"
            } else {
                reference
            };
            assert!(
                output
                    .code
                    .contains(vize_carton::cstr!(" = typeof {constructor} extends ").as_str()),
                "{template}\n{}",
                output.code
            );
            if captured {
                let initializers = output
                    .code
                    .lines()
                    .filter_map(|line| line.strip_prefix("  const __vize_dynamic_is_0 = "))
                    .collect::<Vec<_>>();
                let expected_initializer = vize_carton::cstr!("({expression});");
                assert_eq!(initializers, vec![expected_initializer.as_str()]);
            }
            assert!(output.code.contains("\"count\": \"wrong\""));
            assert!(!output.code.contains("typeof registry_Choice extends "));
            let value = 100 + template.find("wrong").expect("authored wrong value");
            let value_span = output
                .mapping
                .spans()
                .iter()
                .flat_map(|mapping| &mapping.sub_spans)
                .find(|span| span.src_range == (value..value + 5))
                .expect("exact authored wrong value mapping");
            assert_eq!(
                output.code.get(value_span.gen_range.clone()),
                Some("\"wrong\"")
            );
            let name = 100 + template.find("count=").expect("authored count name");
            let name_span = output
                .mapping
                .spans()
                .iter()
                .flat_map(|mapping| &mapping.sub_spans)
                .find(|span| span.src_range == (name..name + 5))
                .expect("exact authored count diagnostic anchor");
            assert!(
                output
                    .code
                    .get(name_span.gen_range.clone())
                    .is_some_and(|text| text.starts_with("__vize_prop_check_"))
            );
            assert!(!output.code.contains("__vize_global_component_"));
        }
    }
}

#[test]
fn ordinary_namespaced_tags_keep_their_markup_reference() {
    let script = vize_carton::cstr!("{CHOICE} const Registry = {{ Choice }};");
    let template = "<Registry.Choice count=\"wrong\" />";
    let output = generate(&script, template, true);
    assert!(
        output
            .code
            .contains("type __Registry_Choice_Props_0 = typeof Registry.Choice extends ")
    );
    assert!(!output.code.contains("__vize_global_component_"));
    assert!(!output.code.contains("typeof Registry_Choice"));
}

#[test]
fn expression_roots_keep_import_external_and_type_only_authority() {
    use crate::virtual_ts::component_reference::resolved_exact_component_binding_reference;
    let mut analyzer = vize_croquis::Analyzer::with_options(vize_croquis::AnalyzerOptions::full());
    analyzer.analyze_script_setup("import * as registry from './choices'; const Registry = {};");
    let summary = analyzer.finish();
    let options = crate::virtual_ts::VirtualTsOptions {
        external_template_bindings: vec!["external".into(), "registry".into()].into(),
        ..Default::default()
    };
    let mut type_only = vize_carton::FxHashSet::default();
    let resolve = |name: &str, type_only: &vize_carton::FxHashSet<vize_carton::CompactString>| {
        resolved_exact_component_binding_reference(&summary, &options, type_only, name)
    };
    assert_eq!(resolve("registry", &type_only).as_deref(), Some("registry"));
    assert_eq!(resolve("external", &type_only).as_deref(), Some("external"));
    assert_eq!(resolve("External", &type_only), None);
    type_only.insert(vize_carton::CompactString::new("registry"));
    assert_eq!(resolve("registry", &type_only), None);
    type_only.insert(vize_carton::CompactString::new("external"));
    assert_eq!(resolve("external", &type_only), None);

    let mut analyzer = vize_croquis::Analyzer::with_options(vize_croquis::AnalyzerOptions::full());
    analyzer.analyze_script_setup("const Registry = {};");
    assert_eq!(
        resolved_exact_component_binding_reference(
            &analyzer.finish(),
            &crate::virtual_ts::VirtualTsOptions::default(),
            &vize_carton::FxHashSet::default(),
            "registry",
        ),
        None,
        "an uppercase sibling cannot supply the authored expression root",
    );
}

#[test]
fn declined_plain_and_unadmitted_roots_and_legacy_keep_complete_output() {
    use crate::virtual_ts::{
        VirtualTsGenerationOptions, VirtualTsOptions, generate_virtual_ts_with_offsets_and_checks,
    };
    for (legacy_vue2, expression) in [
        (false, "selected"),
        (false, r"regis\u0074ry.Choice"),
        (false, "(registry).Choice"),
        (true, "selected"),
        (true, "registry.Choice"),
    ] {
        let script = vize_carton::cstr!(
            "{CHOICE} const selected = Choice; const Selected = 'button'; const registry = {{ Choice }};"
        );
        let template = vize_carton::cstr!("<component :is=\"{expression}\" count=\"wrong\" />");
        let allocator = vize_carton::Allocator::new();
        let (mut root, errors) = vize_armature::parse_with_options(
            &allocator,
            &template,
            vize_relief::options::ParserOptions {
                is_native_tag: Some(vize_carton::is_native_tag),
                ..Default::default()
            },
        );
        assert!(errors.is_empty(), "{errors:?}");
        let mut analyzer =
            vize_croquis::Analyzer::with_options(vize_croquis::AnalyzerOptions::full());
        analyzer.analyze_script_setup(&script);
        analyzer.analyze_template(&root);
        let summary = analyzer.finish();
        if matches!(expression, r"regis\u0074ry.Choice" | "(registry).Choice") {
            assert!(vize_croquis::facts::component_usage_list(&summary).is_empty());
        }
        let emit = |root: &vize_relief::RootNode<'_>| {
            generate_virtual_ts_with_offsets_and_checks(
                &summary,
                Some(&script),
                Some(root),
                0,
                100,
                &VirtualTsOptions::default(),
                VirtualTsGenerationOptions {
                    legacy_vue2,
                    ..Default::default()
                },
            )
        };
        let fresh = emit(&root);
        let Some(vize_relief::TemplateChildNode::Element(element)) = root.children.first_mut()
        else {
            panic!("actual component element");
        };
        let expression_node = element
            .props
            .iter_mut()
            .find_map(|prop| match prop {
                vize_relief::PropNode::Directive(directive) => directive.exp.as_mut(),
                _ => None,
            })
            .expect("actual bound is");
        let vize_relief::ExpressionNode::Simple(expression_node) = expression_node else {
            panic!("actual named bound-is expression");
        };
        assert!(expression_node.js_ast.take().is_some());
        let declined = emit(&root);
        assert_eq!(fresh.code, declined.code, "{template}");
        // Only the fresh AST proves the authored expression owns the binding,
        // so only it drops the generated read anchored on the literal tag.
        let tag = 100 + template.find("component").expect("authored tag");
        let tag_anchor = |row: &&crate::virtual_ts::VizeMapping| {
            row.src_range == (tag..tag + "component".len())
                && fresh.code.get(row.gen_range.clone()) == Some(expression)
        };
        assert!(!fresh.mapping.spans().iter().any(|row| tag_anchor(&row)));
        let declined_without_anchor: Vec<_> = declined
            .mapping
            .spans()
            .iter()
            .filter(|row| !tag_anchor(row))
            .cloned()
            .collect();
        if (legacy_vue2, expression) == (false, "selected") {
            assert_eq!(
                declined_without_anchor.len() + 1,
                declined.mapping.spans().len(),
                "{template}",
            );
        }
        assert_eq!(
            fresh.mapping.spans(),
            declined_without_anchor.as_slice(),
            "{template}"
        );
        assert_eq!(
            fresh.mapping.semantic_links(),
            declined.mapping.semantic_links(),
            "{template}"
        );
        assert_eq!(
            fresh.mapping.prop_default_key_links(),
            declined.mapping.prop_default_key_links(),
            "{template}"
        );
        assert!(!fresh.code.contains("typeof registry.Choice extends "));
        if expression == "selected" {
            assert!(fresh.code.contains("typeof Selected extends "));
        }
    }
}

#[test]
fn named_navigation_preserves_authored_expression_diagnostic_authority() {
    let guard = "  // @ts-ignore Navigation-only reference; the authored v-bind statement owns diagnostics.\n";
    for (script, expression, named) in [
        (
            "const registry = { button: 'button' };",
            "registry.button",
            true,
        ),
        (
            "const registry = { button: 'button' };",
            "registry.missing",
            true,
        ),
        (
            "const registry = { button: 1 };",
            "registry.button.toUpperCase()",
            false,
        ),
    ] {
        let template = vize_carton::cstr!("😀\r\n<component :is=\"{expression}\" />");
        for checked in [true, false] {
            let output = generate(script, &template, checked);
            let statement = vize_carton::cstr!("void ({expression});");
            let statement_start = output.code.find(statement.as_str()).expect("authored is");
            let preceding_line = output
                .code
                .get(..statement_start)
                .expect("statement prefix");
            assert!(
                !preceding_line
                    .trim_end()
                    .rsplit('\n')
                    .next()
                    .expect("preceding generated line")
                    .contains("@ts-ignore"),
                "the authored expression must remain checked",
            );
            let authored_start = 100 + template.find(expression).expect("authored expression");
            let expression_row = output
                .mapping
                .spans()
                .iter()
                .find(|row| row.src_range == (authored_start..authored_start + expression.len()))
                .expect("complete original expression mapping");
            assert_eq!(
                output.code.get(expression_row.gen_range.clone()),
                Some(expression)
            );
            if named {
                let navigation = vize_carton::cstr!("{guard}  void {expression};\n");
                assert!(output.code.contains(navigation.as_str()));
                let reference_start = output.code.find(navigation.as_str()).expect("navigation")
                    + guard.len()
                    + "  void ".len();
                let safe = expression.replace('.', "_");
                let fallback = vize_carton::cstr!("  const {safe}: any = undefined as any;");
                if let Some(fallback_start) = output.code.find(fallback.as_str()) {
                    assert!(reference_start < fallback_start);
                    assert!(
                        output
                            .code
                            .get(fallback_start..)
                            .expect("late fallback")
                            .contains(vize_carton::cstr!("  void {safe};").as_str())
                    );
                }
                // The authored expression owns the binding, so the generated
                // read must not anchor on the literal wrapper tag.
                assert!(
                    output.mapping.spans().iter().all(|row| {
                        row.gen_range != (reference_start..reference_start + expression.len())
                    }),
                    "navigation must not map the literal component tag",
                );
            } else {
                assert!(!output.code.contains(guard));
            }
        }
    }
}
