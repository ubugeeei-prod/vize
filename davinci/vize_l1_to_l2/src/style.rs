//! Native lowering from original stylesheet dialects to neutral expanded rules.

mod preprocessor;
mod syntax;

pub use preprocessor::{
    LiteralStyleClasses, LiteralStyleLowering, LiteralStyleRefusal,
    lower_literal_preprocessor_products, lower_literal_preprocessor_style,
};
pub use vize_l2::style::EndScopedRuleProgram as LiteralStyleProgram;
