//! Compact callback boundaries and flags; the inline prefix has 104 slots.

use super::RankedMarkupRule;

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
