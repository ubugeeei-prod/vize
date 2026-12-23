//! Roles that the WAI-ARIA modules add to the core specification.

/// Whether `role` comes from the DPUB-ARIA or Graphics-ARIA module.
pub(super) fn is_module_role(role: &str) -> bool {
    DPUB_ARIA_ROLES.contains(&role) || GRAPHICS_ARIA_ROLES.contains(&role)
}

/// Digital publishing roles, including the deprecated ones.
/// https://www.w3.org/TR/dpub-aria/#role_definitions
const DPUB_ARIA_ROLES: &[&str] = &[
    "doc-abstract",
    "doc-acknowledgments",
    "doc-afterword",
    "doc-appendix",
    "doc-backlink",
    "doc-biblioentry",
    "doc-bibliography",
    "doc-biblioref",
    "doc-chapter",
    "doc-colophon",
    "doc-conclusion",
    "doc-cover",
    "doc-credit",
    "doc-credits",
    "doc-dedication",
    "doc-endnote",
    "doc-endnotes",
    "doc-epigraph",
    "doc-epilogue",
    "doc-errata",
    "doc-example",
    "doc-footnote",
    "doc-foreword",
    "doc-glossary",
    "doc-glossref",
    "doc-index",
    "doc-introduction",
    "doc-noteref",
    "doc-notice",
    "doc-pagebreak",
    "doc-pagefooter",
    "doc-pageheader",
    "doc-pagelist",
    "doc-part",
    "doc-preface",
    "doc-prologue",
    "doc-pullquote",
    "doc-qna",
    "doc-subtitle",
    "doc-tip",
    "doc-toc",
];

/// https://www.w3.org/TR/graphics-aria/#role_definitions
const GRAPHICS_ARIA_ROLES: &[&str] = &["graphics-document", "graphics-object", "graphics-symbol"];

#[cfg(test)]
mod tests {
    use super::super::AriaRole;
    use crate::linter::Linter;
    use crate::rule::RuleRegistry;

    #[test]
    fn only_the_unknown_role_is_reported() {
        let source = include_str!(
            "../../../../../../tests/_fixtures/differential/linter/aria-role-module-roles/Case.vue.txt"
        );
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(AriaRole::default()));
        let result = Linter::with_registry(registry).lint_sfc(source, "Case.vue");
        let reported: Vec<&str> = result
            .diagnostics
            .iter()
            .filter_map(|diagnostic| source.get(diagnostic.start as usize..diagnostic.end as usize))
            .collect();
        assert_eq!(reported, [r#"role="doc-unknown""#]);
    }

    #[test]
    fn module_roles_are_valid_roles() {
        for role in [
            "doc-noteref",
            "doc-footnote",
            "doc-pageheader",
            "graphics-document",
            "graphics-object",
            "graphics-symbol",
        ] {
            assert!(AriaRole::is_valid_role(role), "{role}");
        }
    }

    #[test]
    fn unknown_names_with_a_module_prefix_stay_invalid() {
        for role in ["doc-unknown", "doc-", "graphics-unknown"] {
            assert!(!AriaRole::is_valid_role(role), "{role}");
        }
    }
}
