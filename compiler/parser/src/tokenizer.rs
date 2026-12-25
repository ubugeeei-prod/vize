//! Compatibility path for the template tokenizer now owned by L1.
//!
//! Existing compiler callers keep their `vize_parser::tokenizer` imports
//! while the markup lexer and its event vocabulary live in `vize_ir_l1`.

pub use vize_ir_l1::markup::htmlish::lex::compat::*;
