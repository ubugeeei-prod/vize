//! Tailwind CSS class-list rules for templates.
//!
//! Oxlint hands JavaScript plugins only the `<script>` of a `.vue` file, so
//! Tailwind plugins never see `class="..."` in a template. These rules read
//! every class list a template writes (see [`class_lists`]) and keep the exact
//! position of each class. Whitespace and duplicates need no Tailwind
//! install; the other rules ask the project's own Tailwind v4 design system
//! (see [`design_system`]). All of them are opt-in: no preset enables them.

mod class_lists;
mod design_system;
mod document;
mod no_conflicting_classes;
mod no_duplicate_classes;
mod no_unknown_classes;
mod no_unnecessary_whitespace;
mod settings;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod test_support;

use crate::rule::RuleRegistry;
use settings::TailwindConfig;
use vize_l0::config::TailwindRuleOptions;

pub use no_conflicting_classes::TailwindNoConflictingClasses;
pub use no_duplicate_classes::TailwindNoDuplicateClasses;
pub use no_unknown_classes::TailwindNoUnknownClasses;
pub use no_unnecessary_whitespace::TailwindNoUnnecessaryWhitespace;

/// Register the Tailwind rules for explicit opt-in.
pub(crate) fn register_opt_in(registry: &mut RuleRegistry) {
    if !registry.has_rule(no_unnecessary_whitespace::META.name) {
        registry.register(Box::new(TailwindNoUnnecessaryWhitespace::default()));
    }
    if !registry.has_rule(no_duplicate_classes::META.name) {
        registry.register(Box::new(TailwindNoDuplicateClasses::default()));
    }
    if !registry.has_rule(no_unknown_classes::META.name) {
        registry.register(Box::new(TailwindNoUnknownClasses::default()));
    }
    if !registry.has_rule(no_conflicting_classes::META.name) {
        registry.register(Box::new(TailwindNoConflictingClasses::default()));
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
    if registry.has_rule(no_unnecessary_whitespace::META.name) {
        registry.replace(Box::new(TailwindNoUnnecessaryWhitespace::new(
            settings.callees.clone(),
            true,
        )));
    }
    if registry.has_rule(no_duplicate_classes::META.name) {
        registry.replace(Box::new(TailwindNoDuplicateClasses::new(
            settings.callees.clone(),
        )));
    }
    if registry.has_rule(no_unknown_classes::META.name) {
        let ignore = options
            .no_unknown_classes
            .as_ref()
            .map_or(&[][..], |options| options.ignore.as_slice());
        registry.replace(Box::new(TailwindNoUnknownClasses::configured(
            config.clone(),
            ignore,
        )));
    }
    if registry.has_rule(no_conflicting_classes::META.name) {
        registry.replace(Box::new(TailwindNoConflictingClasses::configured(config)));
    }
}
