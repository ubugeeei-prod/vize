//! Directive-name analysis: the semantic split L1 deliberately leaves to
//! the lowering (P2-7 keeps names as one raw token).
//!
//! The grammar is Vue's authored spelling: `v-name:arg.mod1.mod2`,
//! shorthands `:` / `.` (v-bind), `@` (v-on), `#` (v-slot), and dynamic
//! arguments `[expr]`. Dots inside a dynamic argument's brackets never
//! split modifiers. The split is total — any name that does not parse as
//! a directive is a static attribute.

include!("../dialect/vue/lower/directive.rs");
