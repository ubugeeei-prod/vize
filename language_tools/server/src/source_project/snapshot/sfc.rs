//! The original SFC producer borrows one immutable host source for its full scope.

use super::SourceSnapshot;
use vize_ir_l1::container::vue::DescriptorOptions;
use vize_ir_l1_to_l2::native_file::{NativeSfcObservation, lower_sfc_native};
use vize_shared_lib::Allocator;

impl SourceSnapshot {
    /// Observe this snapshot's original descriptor, script Programs and template
    /// through the real SFC producer. Only `observation.admitted()` can supply
    /// its restricted completed File; recovery observations remain observations.
    ///
    /// The callback retains the observation, arena and original source together.
    /// It may return owned results, but cannot retain a borrowed producer owner.
    /// This does not grant host freshness, cancellation or project/profile
    /// publication: the caller keeps its existing query and publication guards.
    pub(in crate::source_project) fn with_sfc_observation<R>(
        &self,
        options: DescriptorOptions,
        #[cfg(feature = "experimental-lexical-arrow-queries")] lexical_initializers: bool,
        read: impl for<'a> FnOnce(&NativeSfcObservation<'a>) -> R,
    ) -> R {
        let arena = Allocator::default();
        #[cfg(feature = "experimental-lexical-arrow-queries")]
        let lower_sfc_native = if lexical_initializers {
            vize_ir_l1_to_l2::native_file::lower_sfc_with_lexical_initializers
        } else {
            lower_sfc_native
        };
        let observation = lower_sfc_native(&arena, self.source(), options);
        read(&observation)
        // The actual observation drops before its arena. The caller retains
        // this immutable snapshot until its mailbox/query scope has ended.
    }
}
