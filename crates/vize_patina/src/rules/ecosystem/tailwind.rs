//! Tailwind CSS class-list rules for templates.
//!
//! Oxlint hands JavaScript plugins only the `<script>` of a `.vue` file, so
//! Tailwind plugins never see `class="..."` in a template. These rules read
//! every class list a template writes (see [`class_lists`]) and keep the exact
//! position of each class. They need no Tailwind install and are opt-in:
//! no preset enables them.

mod class_lists;
mod no_duplicate_classes;
mod no_unnecessary_whitespace;

use crate::rule::RuleRegistry;

pub use no_duplicate_classes::TailwindNoDuplicateClasses;
pub use no_unnecessary_whitespace::TailwindNoUnnecessaryWhitespace;

/// Register the Tailwind rules for explicit opt-in.
pub(crate) fn register_opt_in(registry: &mut RuleRegistry) {
    if !registry.has_rule(no_unnecessary_whitespace::META.name) {
        registry.register(Box::new(TailwindNoUnnecessaryWhitespace::default()));
    }
    if !registry.has_rule(no_duplicate_classes::META.name) {
        registry.register(Box::new(TailwindNoDuplicateClasses::default()));
    }
}
