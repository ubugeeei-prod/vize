//! Native lowering from original stylesheet dialects to neutral expanded rules.

pub mod preprocess_inputs;

#[cfg(feature = "literal-preprocessor-rules")]
mod preprocessor;
#[cfg(feature = "literal-preprocessor-rules")]
mod syntax;

#[cfg(feature = "literal-preprocessor-rules")]
pub use preprocessor::{
    LiteralStyleClasses, LiteralStyleLowering, LiteralStyleRefusal,
    lower_literal_preprocessor_products, lower_literal_preprocessor_style,
};
#[cfg(feature = "literal-preprocessor-rules")]
pub use vize_l2::style::EndScopedRuleProgram as LiteralStyleProgram;
