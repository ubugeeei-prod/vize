//! Callback category membership and pointer-width-sized compact offsets.

use crate::markup::MarkupTraversal;

#[cfg(target_pointer_width = "64")]
pub(super) type CallbackOffset = u32;
#[cfg(target_pointer_width = "32")]
pub(super) type CallbackOffset = u16;

#[derive(Clone, Copy)]
pub(super) enum CallbackBucket {
    Elements,
    Attributes,
    Text,
    Interpolations,
    Directives,
    Conditionals,
}

impl CallbackBucket {
    pub(super) fn keeps(self, traversal: MarkupTraversal) -> bool {
        match self {
            Self::Elements => traversal.enters_elements() || traversal.enters_bindings(),
            Self::Attributes => traversal.keeps_attributes_and_lists(),
            Self::Text => traversal.keeps_text_and_exits(),
            Self::Interpolations => traversal.enters_interpolations(),
            Self::Directives => traversal.enters_directives(),
            Self::Conditionals => traversal.enters_conditionals(),
        }
    }
}
