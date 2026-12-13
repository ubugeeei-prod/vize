//! Tailwind CSS class-list rules for templates.
//!
//! Oxlint hands JavaScript plugins only the `<script>` of a `.vue` file, so
//! Tailwind plugins never see `class="..."` in a template. These rules read
//! every class list a template writes (see [`class_lists`]) and keep the exact
//! position of each class. Whitespace, duplicates and line wrapping need no
//! Tailwind install; the other rules ask the project's own Tailwind v4 design
//! system (see [`design_system`]). Line wrapping and the design-system rules
//! check only files with a Tailwind CSS entry (`linter.tailwind.entry`). All
//! of them are opt-in: no preset enables them.

mod candidate;
mod class_lists;
mod design_system;
mod document;
mod enforce_canonical_classes;
mod enforce_consistent_class_order;
mod enforce_consistent_line_wrapping;
mod no_conflicting_classes;
mod no_deprecated_classes;
mod no_duplicate_classes;
mod no_restricted_classes;
mod no_unknown_classes;
mod no_unnecessary_whitespace;
mod settings;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod test_support;

use crate::rule::{Rule, RuleRegistry};
use settings::TailwindConfig;
use vize_l0::config::TailwindRuleOptions;

pub use enforce_canonical_classes::TailwindEnforceCanonicalClasses;
pub use enforce_consistent_class_order::TailwindEnforceConsistentClassOrder;
pub use enforce_consistent_line_wrapping::TailwindEnforceConsistentLineWrapping;
pub use no_conflicting_classes::TailwindNoConflictingClasses;
pub use no_deprecated_classes::TailwindNoDeprecatedClasses;
pub use no_duplicate_classes::TailwindNoDuplicateClasses;
pub use no_restricted_classes::TailwindNoRestrictedClasses;
pub use no_unknown_classes::TailwindNoUnknownClasses;
pub use no_unnecessary_whitespace::TailwindNoUnnecessaryWhitespace;

/// Register the Tailwind rules for explicit opt-in.
pub(crate) fn register_opt_in(registry: &mut RuleRegistry) {
    let rules: [Box<dyn Rule>; 9] = [
        Box::new(TailwindNoRestrictedClasses::default()),
        Box::new(TailwindNoUnnecessaryWhitespace::default()),
        Box::new(TailwindNoDuplicateClasses::default()),
        Box::new(TailwindNoUnknownClasses::default()),
        Box::new(TailwindNoConflictingClasses::default()),
        Box::new(TailwindNoDeprecatedClasses::default()),
        Box::new(TailwindEnforceCanonicalClasses::default()),
        Box::new(TailwindEnforceConsistentClassOrder::default()),
        Box::new(TailwindEnforceConsistentLineWrapping::default()),
    ];
    for rule in rules {
        if !registry.has_rule(rule.meta().name) {
            registry.register(rule);
        }
    }
}

/// Configure the registered Tailwind rules with `linter.tailwind` and their
/// rule options. Options never enable a rule.
pub(crate) fn configure(registry: &mut RuleRegistry, options: &TailwindRuleOptions) {
    if options.is_empty() {
        return;
    }
    let settings = options.settings.clone().unwrap_or_default();
    let config = TailwindConfig::new(&settings);
    let ignore = options
        .no_unknown_classes
        .as_ref()
        .map_or(&[][..], |options| options.ignore.as_slice());
    let wrapping = options.line_wrapping.unwrap_or_default();
    let rules: [Box<dyn Rule>; 8] = [
        Box::new(TailwindNoUnnecessaryWhitespace::new(
            settings.callees.clone(),
            true,
        )),
        Box::new(TailwindNoDuplicateClasses::new(settings.callees.clone())),
        Box::new(TailwindNoUnknownClasses::configured(config.clone(), ignore)),
        Box::new(TailwindNoConflictingClasses::configured(config.clone())),
        Box::new(TailwindNoDeprecatedClasses::configured(config.clone())),
        Box::new(TailwindEnforceCanonicalClasses::configured(config.clone())),
        Box::new(TailwindEnforceConsistentClassOrder::configured(
            config.clone(),
        )),
        Box::new(TailwindEnforceConsistentLineWrapping::configured(
            config,
            wrapping.print_width.or(options.formatter_print_width),
            wrapping.classes_per_line,
        )),
    ];
    for rule in rules {
        if registry.has_rule(rule.meta().name) {
            registry.replace(rule);
        }
    }
}

/// Class restrictions preserve the stable public TailwindRuleOptions layout.
pub(crate) fn configure_restrictions(
    registry: &mut RuleRegistry,
    options: &vize_l0::config::ConfigLintRuleOptions,
) {
    let Some(restrictions) = options.tailwind_restricted_classes() else {
        return;
    };
    if registry.has_rule("ecosystem/tailwind-no-restricted-classes") {
        registry.replace(Box::new(TailwindNoRestrictedClasses::configured(
            options
                .tailwind()
                .settings
                .as_ref()
                .and_then(|settings| settings.callees.clone()),
            restrictions,
        )));
    }
}

/// Apply the same offsets and directive ownership to both module rules.
fn check_module_lists(
    source: &str,
    offset: usize,
    context: crate::rules::script::ModuleScriptContext<'_>,
    result: &mut crate::rules::script::ScriptLintResult,
    rule: &'static str,
    check: impl FnOnce(&mut crate::context::LintContext<'_>),
) {
    let allocator = vize_l0::Allocator::default();
    let mut ctx = crate::context::LintContext::new(&allocator, source, context.filename);
    ctx.current_rule = rule;
    ctx.set_help_level(context.help_level);
    // The module owner applies directives once after all script producers
    // join, including unused-directive tracking and --no-inline-config.
    ctx.set_no_inline_config(true);
    check(&mut ctx);
    for mut diagnostic in ctx.diagnostics {
        diagnostic.start += offset as u32;
        diagnostic.end += offset as u32;
        result.add_diagnostic(diagnostic);
    }
}
