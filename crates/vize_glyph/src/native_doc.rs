//! Arena-backed document vocabulary and iterative layout printer.
//!
//! These primitives consume documents only. The experimental alternate
//! template and SFC formatter was retired because its output differed from
//! the default formatter's pinned byte contract. Template migration proceeds
//! through the default formatter's L1 surface consumers instead.

mod document;
mod printer;

pub use document::{Doc, Line};
pub use printer::{LineEnding, PrintOptions, print};
