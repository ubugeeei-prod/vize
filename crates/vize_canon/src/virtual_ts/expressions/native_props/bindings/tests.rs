//! The import follows the final retained authored ranges, not discovery alone.

use super::*;
use vize_croquis::{Analyzer, AnalyzerOptions};
use vize_relief::SimpleExpressionNode;

fn key_expression<'node, 'source>(
    child: &'node mut TemplateChildNode<'source>,
) -> &'node mut SimpleExpressionNode<'source> {
    let TemplateChildNode::Element(element) = child else {
        panic!("fixture child must be an element");
    };
    for prop in &mut element.props {
        let PropNode::Directive(directive) = prop else {
            continue;
        };
        if directive.name == "bind"
            && matches!(&directive.arg,
                Some(ExpressionNode::Simple(argument))
                    if argument.is_static && argument.content == "key")
        {
            let Some(ExpressionNode::Simple(expression)) = &mut directive.exp else {
                panic!("fixture key must have a simple authored expression");
            };
            return expression;
        }
    }
    panic!("fixture element must bind key");
}

// Return the owning collection after the parser arena and analysis have gone
// away. Retained target names must keep their existing owned lifetime.
fn collect(template: &str, replace_first_range: bool) -> (NativePropBindings, bool) {
    let allocator = vize_carton::Allocator::new();
    let (mut root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(
        "import Child from './Child.vue'; const target = {}; const key = 'key';",
    );
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    if replace_first_range {
        let first_span = key_expression(&mut root.children[0]).loc.span;
        key_expression(&mut root.children[1]).loc.span = first_span;
    }
    collect_native_prop_bindings(Some(&root), &summary, true)
}

#[test]
fn native_and_ordinary_component_keys_need_no_vnode_import() {
    let (bindings, needs_import) = collect(r#"<div :key="key"/><Child :key="key"/>"#, false);
    assert_eq!(bindings.len(), 2);
    assert!(!needs_import);
    assert!(
        bindings
            .values()
            .all(|binding| binding.dynamic_key_target().is_none())
    );
}

#[test]
fn retained_dynamic_key_keeps_its_import_and_owned_target_names() {
    let (bindings, needs_import) = collect(
        r#"<component :is="target" :key="key"/><Child :key="key"/>"#,
        false,
    );
    assert!(needs_import);
    assert_eq!(bindings.len(), 2);
    let targets: Vec<_> = bindings
        .values()
        .filter_map(NativePropBinding::dynamic_key_target)
        .collect();
    assert_eq!(targets.len(), 1);
    assert!(!targets[0].0.is_empty());
    assert_eq!(targets[0].1, "__vize$KeyVNode");
}

#[test]
fn replacing_the_only_dynamic_key_range_removes_its_import_demand() {
    let (bindings, needs_import) = collect(
        r#"<component :is="target" :key="key"/><Child :key="key"/>"#,
        true,
    );
    assert_eq!(bindings.len(), 1);
    assert!(!needs_import);
    assert!(matches!(
        bindings.values().next().unwrap().target,
        NativePropTarget::ComponentKey {
            dynamic_target: None
        }
    ));
}

#[test]
fn a_dynamic_key_replacing_an_ordinary_range_keeps_import_demand() {
    let (bindings, needs_import) = collect(
        r#"<Child :key="key"/><component :is="target" :key="key"/>"#,
        true,
    );
    assert_eq!(bindings.len(), 1);
    assert!(needs_import);
    assert!(
        bindings
            .values()
            .next()
            .unwrap()
            .dynamic_key_target()
            .is_some()
    );
}

#[test]
fn absent_or_disabled_templates_keep_collection_and_demand_empty() {
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, r#"<component :is="target" :key="key"/>"#);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    for (root, enabled) in [(Some(&root), false), (None, true)] {
        let (bindings, needs_import) = collect_native_prop_bindings(root, &summary, enabled);
        assert!(bindings.is_empty());
        assert!(!needs_import);
    }
}
