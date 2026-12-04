use crate::cases::Registry;
use vize_patina::ir::ByteRange;
use vize_patina::markup::{MarkupContext, MarkupElement, MarkupRule, MarkupTraversal};
use vize_patina::{
    LintContext, Linter, Rule, RuleCategory, RuleHooks, RuleMeta, RuleRegistry, Severity,
};
use vize_relief::ElementNode;

pub const IR: &str = "test/observer-ir";
pub const LOWERED: &str = "test/observer-lowered";
pub const LEGACY: &str = "test/observer-legacy";

static IR_META: RuleMeta = RuleMeta {
    name: IR,
    description: "observer native IR",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};
static LOWERED_META: RuleMeta = RuleMeta {
    name: LOWERED,
    description: "observer lowered markup",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};
static LEGACY_META: RuleMeta = RuleMeta {
    name: LEGACY,
    description: "observer legacy visitor",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};

struct Native {
    lowered: bool,
}

fn report(ctx: &mut LintContext<'_>, start: u32, tag: &str) {
    assert_eq!(
        tag, "img",
        "observer positive fixtures must have only img elements"
    );
    ctx.warn_at("observer image", ByteRange::new(start, start + 4));
}

impl Native {
    fn metadata(&self) -> &'static RuleMeta {
        if self.lowered {
            &LOWERED_META
        } else {
            &IR_META
        }
    }
}

impl MarkupRule for Native {
    fn name(&self) -> &'static str {
        self.metadata().name
    }
    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }
    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        report(ctx.lint(), element.range().start, element.tag());
    }
}

impl Rule for Native {
    fn meta(&self) -> &'static RuleMeta {
        self.metadata()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }
    fn jsx_needs_lowering(&self) -> bool {
        self.lowered
    }
    fn enter_element<'a>(&self, _: &mut LintContext<'a>, _: &ElementNode<'a>) {
        panic!("the actual native instance must never fall back to its legacy hook");
    }
}

struct Legacy;
impl Rule for Legacy {
    fn meta(&self) -> &'static RuleMeta {
        &LEGACY_META
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        report(ctx, element.loc.span.start, element.tag);
    }
}

pub fn linter(registry: Registry) -> Linter {
    match registry {
        Registry::Default => Linter::new(),
        Registry::Mixed => {
            let mut registry = RuleRegistry::new();
            registry.register(Box::new(Native { lowered: false }));
            registry.register(Box::new(Native { lowered: true }));
            registry.register(Box::new(Legacy));
            Linter::with_registry(registry)
        }
    }
}
