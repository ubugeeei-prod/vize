//! Compact callback boundaries and flags; the inline prefix has 104 slots.

use super::{MarkupRules, MarkupTraversal, RankedMarkupRule};

pub(super) type CallbackSlices<'b, 'r> = [&'b [&'r RankedMarkupRule<'r>]; 2];

#[cfg(target_pointer_width = "64")]
pub(super) type CallbackOffset = u32;
#[cfg(target_pointer_width = "32")]
pub(super) type CallbackOffset = u16;

#[inline]
pub(super) fn wide_ends(ends: [usize; 5]) -> Option<Box<[usize; 5]>> {
    let [_, _, _, _, largest] = ends;
    CallbackOffset::try_from(largest)
        .is_err()
        .then(|| Box::new(ends))
}

/// Seven low bits hold the used inline prefix; three further bits hold flags.
/// Keeping these together leaves room for optional wide boundary ownership
/// without growing the callback plan on native or WebAssembly targets.
pub(super) struct CallbackState(u16);

impl CallbackState {
    const PREFIX_MASK: u16 = 0x7f;
    const HAS_BINDINGS: u16 = 1 << 7;
    const ORIGINAL_ELEMENT: u16 = 1 << 8;
    const ORIGINAL_LISTENER: u16 = 1 << 9;

    pub(super) fn new(
        prefix_len: usize,
        has_bindings: bool,
        original_element: bool,
        original_listener: bool,
    ) -> Self {
        Self(
            prefix_len as u16
                | (u16::from(has_bindings) * Self::HAS_BINDINGS)
                | (u16::from(original_element) * Self::ORIGINAL_ELEMENT)
                | (u16::from(original_listener) * Self::ORIGINAL_LISTENER),
        )
    }

    #[inline]
    pub(super) fn prefix_len(&self) -> usize {
        (self.0 & Self::PREFIX_MASK) as usize
    }

    #[inline]
    pub(super) fn has_bindings(&self) -> bool {
        self.0 & Self::HAS_BINDINGS != 0
    }

    #[inline]
    pub(super) fn requires_original_element_syntax(&self) -> bool {
        self.0 & Self::ORIGINAL_ELEMENT != 0
    }

    #[inline]
    pub(super) fn requires_original_listener_syntax(&self) -> bool {
        self.0 & Self::ORIGINAL_LISTENER != 0
    }
}

/// Each rule contributes to its categories through one traversal match.
#[derive(Default)]
pub(super) struct CallbackCounts {
    elements: usize,
    attributes: usize,
    text: usize,
    interpolations: usize,
    directives: usize,
    conditionals: usize,
    has_bindings: bool,
}

impl CallbackCounts {
    #[inline]
    pub(super) fn add(&mut self, traversal: MarkupTraversal) {
        use MarkupTraversal::{
            AttributesAndLists, Batch, BatchWithConditionals, Bindings, Directives, Document,
            Elements, ElementsAndDirectives, ElementsAndInterpolations, ElementsAndText, Full,
        };
        match traversal {
            Full | BatchWithConditionals | Batch => {
                self.elements += 1;
                self.attributes += 1;
                self.text += 1;
                self.interpolations += 1;
                self.directives += 1;
                self.conditionals += usize::from(traversal != Batch);
                self.has_bindings |= traversal == Full;
            }
            Elements | Bindings => {
                self.elements += 1;
                self.has_bindings |= traversal == Bindings;
            }
            ElementsAndText => {
                self.elements += 1;
                self.text += 1;
            }
            ElementsAndInterpolations => {
                self.elements += 1;
                self.interpolations += 1;
            }
            ElementsAndDirectives => {
                self.elements += 1;
                self.directives += 1;
            }
            Directives => self.directives += 1,
            AttributesAndLists => self.attributes += 1,
            Document => {}
        }
    }

    #[inline]
    pub(super) fn finish(self) -> ([usize; 5], usize, bool) {
        let elements = self.elements;
        let attributes = elements + self.attributes;
        let text = attributes + self.text;
        let interpolations = text + self.interpolations;
        let directives = interpolations + self.directives;
        (
            [elements, attributes, text, interpolations, directives],
            directives + self.conditionals,
            self.has_bindings,
        )
    }
}

impl<'r> MarkupRules<'r> {
    #[inline]
    fn push_callback(&mut self, cursor: &mut usize, entry: &'r RankedMarkupRule<'r>) {
        self.set_callback(*cursor, entry);
        *cursor += 1;
    }

    /// Fill disjoint ranges in source order, including duplicate rules/ranks.
    #[inline]
    pub(super) fn populate_callbacks(&mut self, ends: [usize; 5]) {
        use MarkupTraversal::{
            AttributesAndLists, Batch, BatchWithConditionals, Bindings, Directives, Document,
            Elements, ElementsAndDirectives, ElementsAndInterpolations, ElementsAndText, Full,
        };
        let [
            mut attributes,
            mut text,
            mut interpolations,
            mut directives,
            mut conditionals,
        ] = ends;
        let mut elements = 0;
        for entry in self.rules {
            match entry.traversal {
                Full | BatchWithConditionals | Batch => {
                    self.push_callback(&mut elements, entry);
                    self.push_callback(&mut attributes, entry);
                    self.push_callback(&mut text, entry);
                    self.push_callback(&mut interpolations, entry);
                    self.push_callback(&mut directives, entry);
                    if entry.traversal != Batch {
                        self.push_callback(&mut conditionals, entry);
                    }
                }
                Elements | Bindings => self.push_callback(&mut elements, entry),
                ElementsAndText => {
                    self.push_callback(&mut elements, entry);
                    self.push_callback(&mut text, entry);
                }
                ElementsAndInterpolations => {
                    self.push_callback(&mut elements, entry);
                    self.push_callback(&mut interpolations, entry);
                }
                ElementsAndDirectives => {
                    self.push_callback(&mut elements, entry);
                    self.push_callback(&mut directives, entry);
                }
                Directives => self.push_callback(&mut directives, entry),
                AttributesAndLists => self.push_callback(&mut attributes, entry),
                Document => {}
            }
        }
    }
}
