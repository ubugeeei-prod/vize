//! Links only a map composed into a Vue file carries.
//!
//! The SFC assembly composes a template's render map into the component's,
//! and that map links more than a template's own: setup-binding reads at
//! their tags, and text an emitter writes without a location of its own (a
//! `v-for` alias, whose node has no span). A compile composes while a
//! [`Composing`] scope is open on its thread. Emitters look at that only
//! while their document records, so a compile without a map does what it
//! did, and a template compiled with its own map keeps that map.
//!
//! The entry points the emitters call are out of line and reached only
//! behind a recording document; they touch no code the emitters share, so
//! they are compiled apart from them. Everything else here is `#[inline]`
//! and compiled where a composing compile uses it. Code generation without a
//! map is therefore the code it was before composing existed.

use core::cell::Cell;

use vize_shared_lib::Span;

use super::EmitDocument;

/// A composed map's links: `(generated, authored)` byte offsets into the
/// render code and the template, in generated order.
pub type ComposedPoints = Vec<(usize, usize)>;

/// The map pass of a composing compile: it takes the finished document and
/// its template, hands the links on to whoever composes them, and returns
/// the map the compile reports (none to speak of: the links went ahead).
pub type Composer = fn(&EmitDocument, &str) -> vize_shared_lib::String;

/// The template a composing compile maps: its address and length, and the
/// pass its map takes instead of being serialized.
type Scope = (usize, usize, Composer);

std::thread_local! {
    /// The scope of the composing compile on this thread.
    static COMPOSING: Cell<Option<Scope>> = const { Cell::new(None) };
}

/// While alive, compiles on this thread compose their recorded maps into a
/// Vue file's, for the template `source`: the map pass hands the finished
/// document to `compose` (which can take [`composed_points`] of it) instead
/// of serializing a map, so the SFC assembly places the links without
/// decoding one.
///
/// [`composed_points`]: super::composed_points
#[must_use = "a compile composes only while the scope is alive"]
pub struct Composing {
    previous: Option<Scope>,
}

impl Composing {
    #[inline]
    pub fn begin(source: &str, compose: Composer) -> Self {
        let scope = (source.as_ptr() as usize, source.len(), compose);
        Self {
            previous: COMPOSING.with(|composing| composing.replace(Some(scope))),
        }
    }
}

impl Drop for Composing {
    #[inline]
    fn drop(&mut self) {
        COMPOSING.with(|composing| composing.set(self.previous));
    }
}

/// Whether a compile on this thread composes its recorded map.
#[inline]
pub fn composing() -> bool {
    matches!(COMPOSING.try_with(Cell::get), Ok(Some(_)))
}

/// Where `authored` starts in the template a composing compile maps, when
/// it is a slice of it.
#[inline]
pub fn composed_offset(authored: &str) -> Option<u32> {
    let (base, len, _) = COMPOSING.try_with(Cell::get).ok().flatten()?;
    let start = (authored.as_ptr() as usize).checked_sub(base)?;
    let inside = !authored.is_empty() && start + authored.len() <= len;
    inside.then(|| u32::try_from(start).ok()).flatten()
}

/// Where `authored` starts in `source_text`, when it is a slice of it: the
/// same bytes at the same addresses. A node holds such a slice until a
/// transform rewrites its text into an arena copy, which is not one.
#[inline]
pub fn authored_offset(authored: &str, source_text: &str) -> Option<u32> {
    let start = (authored.as_ptr() as usize).checked_sub(source_text.as_ptr() as usize)?;
    let inside = !authored.is_empty() && start + authored.len() <= source_text.len();
    inside.then(|| u32::try_from(start).ok()).flatten()
}

/// The map of `doc`, a document that records: serialized, or, in a composing
/// compile, what its [`Composing`] scope's map pass returns.
#[cold]
#[inline(never)]
pub fn recorded_map(doc: &EmitDocument, filename: &str, source: &str) -> vize_shared_lib::String {
    match COMPOSING.try_with(Cell::get) {
        Ok(Some((_, _, compose))) => compose(doc, source),
        _ => doc.source_map(filename, source),
    }
}

/// In a composed map, anchor the read of the binding `component` at its
/// authored tag name: a resolved asset is anchored where it is resolved, but
/// a binding is read in place.
#[cold]
#[inline(never)]
pub fn anchor_composed_binding(doc: &mut EmitDocument, component: &str) {
    if let Some(tag) = composed_offset(component) {
        doc.anchor(tag);
    }
}

/// Append `code`, written from the node text `authored`, to `doc`. Written
/// unchanged from a slice of `source_text`, it maps to where that slice was
/// authored.
#[inline]
pub fn push_authored(doc: &mut EmitDocument, code: &str, authored: &str, source_text: &str) {
    if let Some(source) = authored_offset(authored, source_text).filter(|_| code == authored) {
        doc.anchor(source);
    }
    doc.push_str(code);
}

/// Anchor the byte `doc` will write at `generated`, an offset it has not
/// reached yet, at the authored byte `source`.
#[inline]
pub fn anchor_ahead(doc: &mut EmitDocument, generated: u32, source: u32) {
    doc.record(
        Span::new(generated, generated),
        Span::new(source, source),
        None,
    );
}

/// [`composing`], out of line, for emitters in other crates.
#[cold]
#[inline(never)]
pub fn composes() -> bool {
    matches!(COMPOSING.try_with(Cell::get), Ok(Some(_)))
}

/// In a composed map, anchor the byte `doc` writes next at the authored byte
/// `source`.
#[cold]
#[inline(never)]
pub fn anchor_if_composing(doc: &mut EmitDocument, source: u32) {
    if let Ok(Some(_)) = COMPOSING.try_with(Cell::get) {
        doc.anchor(source);
    }
}

/// In a composed map, link `read`, a fragment holding just a component's
/// setup binding read, to the authored byte `tag`, as
/// [`EmitDocument::mapped`] would have.
#[cold]
#[inline(never)]
pub fn anchor_binding_read(read: &mut EmitDocument, tag: u32) {
    if let Ok(Some(_)) = COMPOSING.try_with(Cell::get) {
        let len = read.len() as u32;
        read.record(Span::new(0, len), Span::new(tag, tag), None);
    }
}

/// In a composed map, anchor each `v-for` alias about to be written, from the
/// document's cursor, at the alias the loop `binding` authored: an alias
/// spelled as authored maps to its own bytes, a rewritten one to nothing.
#[cold]
#[inline(never)]
pub fn anchor_composed_aliases(
    doc: &mut EmitDocument,
    binding: &vize_ir_l2::op::ForBinding<'_>,
    authored: [Option<&str>; 3],
    aliases: &[Option<vize_shared_lib::String>; 3],
) {
    if !matches!(COMPOSING.try_with(Cell::get), Ok(Some(_))) {
        return;
    }
    let spans = [
        Some(binding.value.span()),
        binding.key.as_ref().map(|alias| alias.span()),
        binding.index.as_ref().map(|alias| alias.span()),
    ];
    let mut at = doc.len() as u32;
    for ((alias, authored), span) in aliases.iter().zip(authored).zip(spans) {
        let Some(alias) = alias else {
            continue;
        };
        if let Some(span) = span.filter(|_| authored == Some(alias.as_str())) {
            anchor_ahead(doc, at, span.start);
        }
        // `, ` separates the aliases.
        at += alias.len() as u32 + 2;
    }
}
