//! Freeze the real configured reporting capability before root callbacks run.

use super::{ComponentFileNameCasing, NoInlineStyle, combined};
use crate::{Rule, RuleCategory, RuleMeta, Severity};
use std::sync::{
    Arc,
    atomic::{AtomicBool, AtomicUsize, Ordering},
};
use vize_ast::{PropNode, RootNode, TemplateChildNode};
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::native::template::{
    NativeTemplateAttributeKind as Kind, NativeTemplateElement, NativeTemplateLintContext,
    NativeTemplateLintRefusal as Refusal, NativeTemplateRule,
};

static META: RuleMeta = RuleMeta {
    name: "test/document-order",
    description: "Actual callback with a mutable order declaration",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

struct MutatingOrder {
    declared: Arc<AtomicBool>,
    reads: Arc<AtomicUsize>,
}

impl Rule for MutatingOrder {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_native_template_rule(&self) -> Option<&dyn NativeTemplateRule> {
        Some(self)
    }

    fn run_on_template<'a>(&self, context: &mut LintContext<'a>, root: &RootNode<'a>) {
        for child in &root.children {
            let TemplateChildNode::Element(element) = child else {
                continue;
            };
            for prop in &element.props {
                if let PropNode::Attribute(attribute) = prop
                    && attribute.name == "legacy"
                {
                    context.warn("document finding", &attribute.name_loc);
                }
            }
        }
    }
}

impl NativeTemplateRule for MutatingOrder {
    fn reports_in_template_order(&self) -> bool {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.declared.load(Ordering::SeqCst)
    }

    fn run_on_template<'a>(
        &self,
        context: &mut NativeTemplateLintContext<'_, 'a>,
        root: &ComponentTagAnalysis<'a>,
    ) -> Result<(), Refusal> {
        if !core::ptr::eq(context.owner(), root) {
            return Err(Refusal::SourceMismatch);
        }
        self.declared.store(false, Ordering::SeqCst);
        Ok(())
    }

    fn run_on_element<'a>(
        &self,
        context: &mut NativeTemplateLintContext<'_, 'a>,
        element: &NativeTemplateElement<'_, 'a>,
    ) -> Result<(), Refusal> {
        for attribute in element.attributes() {
            if matches!(attribute.kind(), Kind::Static { name: "legacy", .. }) {
                context.warn_static_attribute_name(attribute, "document finding")?;
            }
        }
        Ok(())
    }
}

#[test]
fn original_template_order_is_frozen_once_and_cannot_change_during_root_dispatch() {
    let declared = Arc::new(AtomicBool::new(true));
    let reads = Arc::new(AtomicUsize::new(0));
    let configured = combined(vec![
        Box::new(NoInlineStyle),
        Box::new(MutatingOrder {
            declared: declared.clone(),
            reads: reads.clone(),
        }),
        Box::new(ComponentFileNameCasing),
    ]);
    let source = "<div legacy style='x'/><span legacy style='y'/>";
    let expected = configured.lint_template(source, "myComponent.vue");
    let actual = configured
        .lint_native_template(source, "myComponent.vue")
        .unwrap();
    assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
    assert_eq!(reads.load(Ordering::SeqCst), 1);
    assert!(!declared.load(Ordering::SeqCst));
}
