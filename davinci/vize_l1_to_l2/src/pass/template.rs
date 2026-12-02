//! Parse an original selected template below L2, then consume its owner once.
//! Product query wrappers choose their analysis provider above L2 and retain
//! the immutable frozen owner. No payload is accepted as canonical evidence.

mod original;
pub use original::{FrozenTemplate, ParsedTemplate};
