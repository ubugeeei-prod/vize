//! Which legacy template callbacks a rule implements.

/// Legacy template callbacks a [`Rule`](super::Rule) implements.
///
/// The default keeps every callback for compatibility with external rules.
/// Built-in rules can narrow the set to avoid empty virtual calls.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RuleHooks(u8);

impl RuleHooks {
    /// No legacy template callbacks.
    pub const NONE: Self = Self(0);
    /// Template-root callback.
    pub const TEMPLATE: Self = Self(1 << 0);
    /// Element-entry callback.
    pub const ELEMENT: Self = Self(1 << 1);
    /// Element-exit callback.
    pub const EXIT: Self = Self(1 << 2);
    /// Directive callback.
    pub const DIRECTIVE: Self = Self(1 << 3);
    /// `v-for` callback.
    pub const FOR: Self = Self(1 << 4);
    /// `v-if` callback.
    pub const IF: Self = Self(1 << 5);
    /// Interpolation callback.
    pub const INTERPOLATION: Self = Self(1 << 6);
    /// Not a callback: keep the source range of each open `v-for` and `v-slot`
    /// for `LintContext::template_scope_of`.
    pub(crate) const SCOPES: Self = Self(1 << 7);
    /// Every legacy template callback.
    pub const ALL: Self = Self((1 << 7) - 1);

    /// Combine callback sets in a const expression.
    pub const fn union(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }

    /// The bit index of each callback in the set, lowest first.
    pub(crate) fn callback_bits(self) -> impl Iterator<Item = usize> {
        let mut bits = self.0 & Self::ALL.0;
        std::iter::from_fn(move || {
            let bit = (bits != 0).then(|| bits.trailing_zeros() as usize)?;
            bits &= bits - 1;
            Some(bit)
        })
    }

    pub(crate) const fn contains(self, hook: Self) -> bool {
        self.0 & hook.0 != 0
    }
}
