use super::{finish, policies};
use vize_ast::{ExpressionNode, PropNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_shared_lib::Allocator;

#[test]
fn supplied_relief_tag_argument_modifiers_and_span_own_public_rule_matching() {
    let source = "<div :legacy.capture=\"handler\"></div>";
    let arena = Allocator::new();
    let (mut root, errors) = vize_parser::Parser::new(&arena, source).parse();
    assert!(errors.is_empty());
    let TemplateChildNode::Element(element) = &mut root.children[0] else {
        panic!("element")
    };
    element.tag = "button";
    let PropNode::Directive(directive) = &mut element.props[0] else {
        panic!("directive")
    };
    directive.name = "on";
    let Some(ExpressionNode::Simple(argument)) = &mut directive.arg else {
        panic!("argument")
    };
    argument.content = "click";
    directive.modifiers[0].content = "stop";
    let (actual, original) = policies(
        r#"{"vue/no-restricted-v-on":[{
        "argument":"click","modifiers":["stop"],"element":"button","message":"Supplied node"
    }]}"#,
    );
    for dynamic in [false, true] {
        let TemplateChildNode::Element(element) = &mut root.children[0] else {
            panic!("element")
        };
        let PropNode::Directive(directive) = &mut element.props[0] else {
            panic!("directive")
        };
        let Some(ExpressionNode::Simple(argument)) = &mut directive.arg else {
            panic!("argument")
        };
        argument.is_static = !dynamic;
        let mut observed = Vec::new();
        for rule in [&actual, &original] {
            let mut ctx = LintContext::new(&arena, source, "Supplied.vue");
            rule.run_on_template(&mut ctx, &root);
            observed.push(finish(ctx, "Supplied.vue"));
        }
        assert_eq!(format!("{:?}", observed[0]), format!("{:?}", observed[1]));
        assert_eq!(observed[0].warning_count, usize::from(!dynamic));
    }
}
