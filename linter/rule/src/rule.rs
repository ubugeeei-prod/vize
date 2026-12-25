//! The trait of a template rule and its metadata.

mod hooks;

pub use hooks::RuleHooks;

use crate::context::LintContext;
use crate::diagnostic::Severity;
use crate::markup::MarkupRule;
use vize_ast::{DirectiveNode, ElementNode, ForNode, IfNode, InterpolationNode, RootNode};

/// Rule category for organization
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuleCategory {
    /// Essential rules (vue/essential) - prevent errors
    Essential,
    /// Strongly recommended rules (vue/strongly-recommended)
    StronglyRecommended,
    /// Recommended rules (vue/recommended)
    Recommended,
    /// Vapor mode specific rules
    Vapor,
    /// Musea (Art file / Storybook) specific rules
    Musea,
    /// Accessibility (a11y) rules
    Accessibility,
    /// HTML conformance rules
    HtmlConformance,
    /// Type-aware rules (require semantic analysis)
    TypeAware,
    /// Vue ecosystem integration rules (Nuxt, Vue Router, Pinia, vue-i18n, Void, and test utilities).
    Ecosystem,
}

/// Rule metadata
pub struct RuleMeta {
    /// Rule name (e.g., "vue/require-v-for-key")
    pub name: &'static str,
    /// Human-readable description
    pub description: &'static str,
    /// Rule category
    pub category: RuleCategory,
    /// Whether rule is auto-fixable
    pub fixable: bool,
    /// Default severity
    pub default_severity: Severity,
}

/// Rule trait for implementing lint rules
///
/// Rules implement visitor-like methods that are called during AST traversal.
/// Each method receives a mutable reference to LintContext for reporting diagnostics.
pub trait Rule: Send + Sync {
    /// Get rule metadata
    fn meta(&self) -> &'static RuleMeta;

    /// Legacy template callbacks implemented by this rule.
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ALL
    }

    /// Borrow this actual configured instance's ordinary-SFC script callback.
    /// Names alone confer no capability. The existing shared parse supplies
    /// the Program; unprovided instances keep their original dispatch.
    fn as_sfc_script_rule(&self) -> Option<&dyn crate::script_rule::ScriptRule> {
        None
    }

    /// Borrow this configured instance's standalone-module AST callback.
    /// The module entry supplies its shared parse without claiming SFC ownership.
    fn as_module_script_rule(&self, _source: &str) -> Option<&dyn crate::script_rule::ScriptRule> {
        None
    }

    /// Project this rule onto the zero-copy markup IR, when it has a
    /// cross-backend [`MarkupRule`] implementation.
    ///
    /// Rules that also implement [`MarkupRule`] override this to return
    /// `Some(self)`, which lets the JSX/TSX lint path drive them directly over
    /// the borrow-based [`MarkupDocument`](crate::markup::MarkupDocument)
    /// projected from the OXC AST — no synthetic template reconstruction. Rules
    /// that return `None` (the default) have no JSX-capable entry point and are
    /// handled by the fallback lowering path instead.
    ///
    /// The returned reference borrows `self`, so the projection costs nothing.
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        None
    }

    /// This actual registered instance's native bare-template callback.
    /// A metadata name does not confer this capability. Unprovided enabled
    /// instances refuse the opt-in native route, including custom namesakes.
    fn as_native_template_rule(&self) -> Option<&dyn crate::native::template::NativeTemplateRule> {
        None
    }

    /// This configured instance's original template-only SFC capability.
    /// Bare-template or setup capabilities do not confer this distinct owner.
    fn as_native_sfc_template_rule(
        &self,
    ) -> Option<&dyn crate::native::sfc::NativeSfcTemplateRule> {
        None
    }

    /// Whether this (markup-capable) rule's JSX/TSX equivalent only materializes
    /// after lowering, so it must run over the **lowered** markup IR rather than
    /// the OXC projection.
    ///
    /// Most migrated rules are element/attribute/binding-shaped and run on the
    /// zero-cost OXC projection directly. A few are structural: `v-for`'s JSX
    /// form is `items.map(…)`, a JS *expression* with no markup until lowering
    /// turns it into a `ForNode`/list scope. Such a rule returns `true` so the
    /// JSX path drives its [`MarkupRule`] hooks over the lowered relief AST (via
    /// the same markup visitor, so reporting stays unified and single), instead
    /// of the OXC AST where the list shape is absent.
    ///
    /// Ignored unless [`Self::as_markup_rule`] is `Some`. No effect on Vue
    /// templates, where the directive shape is present pre-lowering.
    fn jsx_needs_lowering(&self) -> bool {
        false
    }

    /// Run on the full SFC source before template extraction.
    fn run_on_sfc<'a>(&self, _ctx: &mut LintContext<'a>) {}

    /// Run on template root node (called once per template)
    fn run_on_template<'a>(&self, _ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {}

    /// Called when entering an element node
    fn enter_element<'a>(&self, _ctx: &mut LintContext<'a>, _element: &ElementNode<'a>) {}

    /// Called when exiting an element node
    fn exit_element<'a>(&self, _ctx: &mut LintContext<'a>, _element: &ElementNode<'a>) {}

    /// Called for each directive on an element
    fn check_directive<'a>(
        &self,
        _ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        _directive: &DirectiveNode<'a>,
    ) {
    }

    /// Called for v-for nodes
    fn check_for<'a>(&self, _ctx: &mut LintContext<'a>, _for_node: &ForNode<'a>) {}

    /// Called for v-if nodes
    fn check_if<'a>(&self, _ctx: &mut LintContext<'a>, _if_node: &IfNode<'a>) {}

    /// Called for interpolation nodes {{ expr }}
    fn check_interpolation<'a>(
        &self,
        _ctx: &mut LintContext<'a>,
        _interpolation: &InterpolationNode<'a>,
    ) {
    }

    /// The spacing check of `vue/no-multi-spaces`, when this instance is that
    /// rule. TSRX regions run it over their own expression view.
    #[doc(hidden)]
    fn as_tsrx_spacing_rule(&self) -> Option<TsrxSpacing> {
        None
    }
}

/// Options of the spacing check that TSRX regions run.
#[doc(hidden)]
#[derive(Clone, Copy)]
pub struct TsrxSpacing {
    /// Whether property values keep their spacing.
    pub ignore_properties: bool,
}

/// Where a family of rules adds the rules that a preset turns on.
pub trait RuleSink {
    /// Add `rule` after every rule added before it.
    fn register(&mut self, rule: Box<dyn Rule>);
    /// Put `rule` in the place of the added rule of the same name.
    fn replace(&mut self, rule: Box<dyn Rule>);
    /// Whether a rule of this name was added.
    fn has_rule(&self, name: &str) -> bool;
    /// Record that an added rule reads the end of an element.
    fn mark_has_exit_element_rules(&mut self);
}
