//! Links only a map composed into a Vue file carries.
//!
//! The SFC assembly composes a template's render map into the component's,
//! and that map links more than a template's own: setup-binding reads at
//! their tags, and text an emitter writes without a location of its own (a
//! `v-for` alias, whose node has no span). A compile composes while a
//! [`Composing`] scope is open on its thread. Emitters look at that only
//! while their document records, so a compile without a map does what it
//! did, and a template compiled with its own map keeps that map.

use core::cell::Cell;

use vize_l0::Span;

use super::EmitDocument;

/// A composed map's links: `(generated, authored)` byte offsets into the
/// render code and the template, in generated order.
pub type ComposedPoints = Vec<(usize, usize)>;

std::thread_local! {
    /// The address and length of the template a composing compile maps.
    static COMPOSING: Cell<Option<(usize, usize)>> = const { Cell::new(None) };
    /// The links the composing compile's map pass handed over.
    static COMPOSED: Cell<Option<ComposedPoints>> = const { Cell::new(None) };
}

/// While alive, compiles on this thread compose their recorded maps into a
/// Vue file's, for the template `source`. A composing compile hands its map's
/// links to the scope ([`Composing::take_points`]) instead of serializing a
/// map, so the SFC assembly places them without decoding one.
#[must_use = "a compile composes only while the scope is alive"]
pub struct Composing {
    previous: Option<(usize, usize)>,
    previous_points: Option<ComposedPoints>,
}

impl Composing {
    pub fn begin(source: &str) -> Self {
        let span = (source.as_ptr() as usize, source.len());
        Self {
            previous: COMPOSING.with(|composing| composing.replace(Some(span))),
            previous_points: COMPOSED.with(Cell::take),
        }
    }

    /// The links the last map pass in this scope handed over.
    pub fn take_points(&self) -> Option<ComposedPoints> {
        COMPOSED.with(Cell::take)
    }
}

impl Drop for Composing {
    fn drop(&mut self) {
        COMPOSING.with(|composing| composing.set(self.previous));
        COMPOSED.with(|composed| composed.set(self.previous_points.take()));
    }
}

/// Hand a composing compile's map links to its [`Composing`] scope.
#[cold]
#[inline(never)]
pub fn hand_over(points: ComposedPoints) {
    COMPOSED.with(|composed| composed.set(Some(points)));
}

/// Whether a compile on this thread composes its recorded map.
#[cold]
#[inline(never)]
pub fn composing() -> bool {
    COMPOSING.with(Cell::get).is_some()
}

/// Where `authored` starts in the template a composing compile maps, when
/// it is a slice of it.
#[cold]
#[inline(never)]
pub fn composed_offset(authored: &str) -> Option<u32> {
    let (base, len) = COMPOSING.with(Cell::get)?;
    let start = (authored.as_ptr() as usize).checked_sub(base)?;
    let inside = !authored.is_empty() && start + authored.len() <= len;
    inside.then(|| u32::try_from(start).ok()).flatten()
}

/// Where `authored` starts in `source_text`, when it is a slice of it: the
/// same bytes at the same addresses. A node holds such a slice until a
/// transform rewrites its text into an arena copy, which is not one.
pub fn authored_offset(authored: &str, source_text: &str) -> Option<u32> {
    let start = (authored.as_ptr() as usize).checked_sub(source_text.as_ptr() as usize)?;
    let inside = !authored.is_empty() && start + authored.len() <= source_text.len();
    inside.then(|| u32::try_from(start).ok()).flatten()
}

impl EmitDocument {
    /// Append `code`, written from the node text `authored`. Written
    /// unchanged from a slice of `source_text`, it maps to where that slice
    /// was authored.
    #[inline]
    pub fn push_authored(&mut self, code: &str, authored: &str, source_text: &str) {
        if self.recording {
            self.anchor_authored(code, authored, source_text);
        }
        self.text.push_str(code);
    }

    #[cold]
    #[inline(never)]
    fn anchor_authored(&mut self, code: &str, authored: &str, source_text: &str) {
        if let Some(source) = authored_offset(authored, source_text).filter(|_| code == authored) {
            self.anchor(source);
        }
    }

    /// Anchor the byte that will be written at `generated`, an offset this
    /// document has not reached yet, at the authored byte `source`.
    #[cold]
    #[inline(never)]
    pub fn anchor_ahead(&mut self, generated: u32, source: u32) {
        self.record(
            Span::new(generated, generated),
            Span::new(source, source),
            None,
        );
    }
}
