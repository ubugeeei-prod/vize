use vize_semantic::Croquis;

/// readonly() may preserve a ref rather than produce an ordinary reactive
/// object. Let the Vue 3 unwrap helper inspect its actual type.
pub(super) fn matches(summary: &Croquis, name: &str) -> bool {
    use vize_semantic::reactivity::ReactiveKind;
    // defineProps/withDefaults register their object with the same readonly
    // fact, but their dedicated template props projection owns that binding.
    if summary.macros.props_object_local() == Some(name) {
        return false;
    }
    summary.reactivity.lookup(name).is_some_and(|source| {
        matches!(
            source.kind,
            ReactiveKind::Readonly | ReactiveKind::ShallowReadonly
        )
    })
}
