//! A single current contract field succeeds the complete retained explain pages.
pub(super) fn standalone_tailwind_conflict_domain(pages: &str) -> vize_shared_lib::String {
    const HEADING: &str = "=== ecosystem/tailwind-no-conflicting-classes\n";
    const BEFORE: &str = "whole classes of template class lists checked against the Tailwind v4 design system that the project's CSS entry loads through @tailwindcss/node; files without a loadable entry and classes other CSS defines are outside";
    const AFTER: &str = "whole classes written together in template class lists or configured helper values in standalone JavaScript/TypeScript modules, checked against the project's Tailwind v4 CSS entry; independent values, escaped or interpolated partial classes, files without a loadable entry and classes other CSS defines are outside";
    assert_eq!(pages.matches(HEADING).count(), 1);
    let (prefix, rest) = pages.split_once(HEADING).unwrap();
    let (section, suffix) = rest.split_once("\n=== ").unwrap();
    assert_eq!(section.matches(BEFORE).count(), 1);
    assert_eq!(section.matches(AFTER).count(), 0);
    vize_shared_lib::cstr!(
        "{prefix}{HEADING}{}\n=== {suffix}",
        section.replacen(BEFORE, AFTER, 1)
    )
}
