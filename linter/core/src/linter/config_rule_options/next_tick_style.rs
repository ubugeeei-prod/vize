//! Apply the `vue/next-tick-style` option by replacing the registered rule.

use super::super::config::Linter;
use crate::rules::vue::{NextTickPreference, NextTickStyle};
use vize_shared_lib::config::NextTickStyleOption;

/// Options alone do not enable the rule: an unregistered rule stays out.
pub(super) fn apply(mut linter: Linter, style: NextTickStyleOption) -> Linter {
    if linter.registry.has_rule("vue/next-tick-style") {
        let style = match style {
            NextTickStyleOption::Promise => NextTickPreference::Promise,
            NextTickStyleOption::Callback => NextTickPreference::Callback,
        };
        linter.registry.replace(Box::new(NextTickStyle { style }));
    }
    linter
}
