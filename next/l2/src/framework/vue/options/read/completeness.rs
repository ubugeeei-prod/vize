//! Compiler-only evidence carried in private arena IDs, without another arena.

use super::{Group, Object};
use core::fmt;
use oxc_ast::ast::{ObjectProperty, PropertyKey, PropertyKind};

/// Actual arena slots only. Native observations always keep all flag bits clear.
#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(transparent)]
pub(in crate::framework::vue::options) struct ObjectId(usize);

// A Vec allocation fits in isize::MAX bytes; Object is non-ZST and at least8
// bytes, so its actual slots fit below these four high bits on32/64-bit hosts.
const _: () = assert!(core::mem::size_of::<Object<'static>>() >= 8);
const SHIFT: u32 = usize::BITS - 4;
const INDEX: usize = usize::MAX >> 4;

impl ObjectId {
    pub(in crate::framework::vue::options) const UNOBSERVED_KEYS: usize = 1 << SHIFT;

    pub(in crate::framework::vue::options) fn new<const TRACK: bool>(
        slot: usize,
        evidence: usize,
    ) -> Self {
        Self(if TRACK { slot | evidence } else { slot })
    }

    pub(in crate::framework::vue::options) fn index<const TRACK: bool>(self) -> usize {
        if TRACK { self.0 & INDEX } else { self.0 }
    }

    pub(in crate::framework::vue::options) fn with_unobserved_keys(self) -> Self {
        Self(self.0 | Self::UNOBSERVED_KEYS)
    }

    pub(in crate::framework::vue::options) fn unobserved_keys(self) -> bool {
        self.0 & Self::UNOBSERVED_KEYS != 0
    }

    pub(in crate::framework::vue::options) fn selection_flag(group: Group) -> usize {
        match group {
            Group::Data => 2 << SHIFT,
            Group::AsyncData => 4 << SHIFT,
            Group::Setup => 8 << SHIFT,
            _ => Self::UNOBSERVED_KEYS,
        }
    }

    pub(in crate::framework::vue::options) fn selection_unproven(self, group: Group) -> bool {
        self.0 & Self::selection_flag(group) != 0
    }
}

impl fmt::Debug for ObjectId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        (self.0 & INDEX).fmt(formatter)
    }
}

/// Only this exact property form sets the prototype instead of an own key.
pub(super) fn prototype_setter(property: &ObjectProperty<'_>) -> bool {
    property.kind == PropertyKind::Init
        && !property.computed
        && !property.method
        && !property.shorthand
        && match &property.key {
            PropertyKey::StaticIdentifier(id) => id.name == "__proto__",
            PropertyKey::StringLiteral(literal) => literal.value == "__proto__",
            _ => false,
        }
}

#[cfg(test)]
mod tests {
    use super::super::Target;
    use super::*;
    use crate::framework::vue::{OptionsBindingObserver, OptionsObserver};
    use alloc::vec::Vec;
    use core::mem::{align_of, size_of};

    enum OriginalTarget<'a> {
        Object(usize),
        Binding(&'a str),
    }

    #[test]
    fn packed_ids_keep_native_storage_and_debug_representation() {
        assert_eq!(size_of::<ObjectId>(), size_of::<usize>());
        assert_eq!(align_of::<ObjectId>(), align_of::<usize>());
        assert_eq!(size_of::<Option<ObjectId>>(), size_of::<Option<usize>>());
        assert_eq!(
            size_of::<Target<'static>>(),
            size_of::<OriginalTarget<'static>>()
        );
        assert_eq!(
            align_of::<Target<'static>>(),
            align_of::<OriginalTarget<'static>>()
        );
        assert_eq!(
            size_of::<Object<'static>>(),
            size_of::<vize_shared_lib::Span>() + 2 * size_of::<Vec<usize>>()
        );
        assert_eq!(
            size_of::<OptionsBindingObserver<'static>>(),
            size_of::<OptionsObserver<'static>>()
        );
        assert_eq!(
            align_of::<OptionsBindingObserver<'static>>(),
            align_of::<OptionsObserver<'static>>()
        );
        let mut objects = Vec::new();
        objects.push(Object {
            span: vize_shared_lib::Span::new(0, 0),
            keys: Vec::new(),
            options: Vec::new(),
        });
        let slot = objects.len() - 1;
        let flags = ObjectId::UNOBSERVED_KEYS
            | ObjectId::selection_flag(Group::Data)
            | ObjectId::selection_flag(Group::AsyncData)
            | ObjectId::selection_flag(Group::Setup);
        let native = ObjectId::new::<false>(slot, flags);
        let tracked = ObjectId::new::<true>(slot, flags);
        assert_eq!(native.index::<false>(), slot);
        assert_eq!(tracked.index::<true>(), slot);
        assert!(!native.unobserved_keys());
        assert!(tracked.unobserved_keys());
        assert_eq!(alloc::format!("{native:?}"), alloc::format!("{slot:?}"));
        assert_eq!(alloc::format!("{tracked:?}"), alloc::format!("{slot:?}"));
        for target in [
            OriginalTarget::Object(slot),
            OriginalTarget::Binding("name"),
        ] {
            match target {
                OriginalTarget::Object(index) => assert_eq!(index, slot),
                OriginalTarget::Binding(name) => assert_eq!(name, "name"),
            }
        }
    }
}
