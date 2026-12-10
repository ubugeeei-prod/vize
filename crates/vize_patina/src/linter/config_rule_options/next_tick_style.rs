//! Apply the `vue/next-tick-style` option by replacing the registered rule.

use super::super::config::Linter;
use crate::rules::vue::{NextTickCallbackStyle, NextTickStyle};
use vize_l0::config::NextTickStyleOption;

/// Options alone do not enable the rule: an unregistered rule stays out.
pub(super) fn apply(mut linter: Linter, style: NextTickStyleOption) -> Linter {
    if linter.registry.has_rule("vue/next-tick-style") {
        linter.registry.replace(match style {
            NextTickStyleOption::Promise => Box::new(NextTickStyle),
            NextTickStyleOption::Callback => Box::new(NextTickCallbackStyle),
        });
    }
    linter
}
