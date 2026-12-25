//! The scope a template compile composes its render map in.
//!
//! A composing compile's map pass hands its links here instead of
//! serializing a map, so the SFC assembly places them without decoding one.

use core::cell::Cell;

use vize_atelier_core::codegen::document::{
    ComposedPoints, Composing, EmitDocument, composed_points,
};

std::thread_local! {
    /// The links the composing compile's map pass handed over.
    static POINTS: Cell<Option<ComposedPoints>> = const { Cell::new(None) };
}

/// While alive, compiles on this thread compose their recorded maps into a
/// Vue file's, for the template `source`.
#[must_use = "a compile composes only while the scope is alive"]
pub(super) struct ComposedScope {
    _composing: Composing,
    previous: Option<ComposedPoints>,
}

impl ComposedScope {
    pub(super) fn begin(source: &str) -> Self {
        Self {
            previous: POINTS.with(Cell::take),
            _composing: Composing::begin(source, hand_over),
        }
    }

    /// The links the last map pass in this scope handed over.
    pub(super) fn take_points(&self) -> Option<ComposedPoints> {
        POINTS.with(Cell::take)
    }
}

impl Drop for ComposedScope {
    fn drop(&mut self) {
        POINTS.with(|points| points.set(self.previous.take()));
    }
}

/// The map pass of a composing compile: keep the links for the scope, and
/// report no map of its own.
fn hand_over(doc: &EmitDocument, source: &str) -> vize_shared_lib::String {
    let points = composed_points(doc, source);
    POINTS.with(|handed| handed.set(Some(points)));
    vize_shared_lib::String::default()
}
