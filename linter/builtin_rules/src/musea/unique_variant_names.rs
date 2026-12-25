//! musea/unique-variant-names
//!
//! Require unique variant names within an art file.

use vize_shared_lib::FxHashSet;

use super::{MuseaLintResult, MuseaRule, MuseaRuleMeta};
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};

static META: MuseaRuleMeta = MuseaRuleMeta {
    name: "musea/unique-variant-names",
    description: "Require unique variant names",
    default_severity: Severity::Error,
};

/// Require unique variant names
pub struct UniqueVariantNames;

impl MuseaRule for UniqueVariantNames {
    fn meta(&self) -> &'static MuseaRuleMeta {
        &META
    }

    fn check(&self, source: &str, result: &mut MuseaLintResult) {
        let mut seen_names: FxHashSet<&str> = FxHashSet::default();
        let mut search_start = 0;

        while let Some(variant_pos) = source
            .get(search_start..)
            .and_then(|rest| rest.find("<variant"))
        {
            let abs_pos = search_start + variant_pos;
            let remaining = source.get(abs_pos..).unwrap_or_default();

            let Some(tag_end) = remaining.find('>') else {
                break;
            };

            let variant_tag = remaining.get(..tag_end).unwrap_or_default();

            // Extract name attribute value
            if let Some(name) = extract_name_attr(variant_tag) {
                if seen_names.contains(name) {
                    result.add_diagnostic(
                        LintDiagnostic::error(
                            META.name,
                            "Duplicate variant name",
                            abs_pos as u32,
                            (abs_pos + tag_end) as u32,
                        )
                        .with_help("Use a unique name for each variant"),
                    );
                } else {
                    seen_names.insert(name);
                }
            }

            search_start = abs_pos + tag_end;
        }
    }
}

/// Extract the value of the name attribute from a tag
fn extract_name_attr(tag: &str) -> Option<&str> {
    // Find name=" or name='
    let name_pos = tag.find("name=")?;
    let after_eq = tag.get(name_pos + 5..).unwrap_or_default();
    let trimmed = after_eq.trim_start();

    if trimmed.is_empty() {
        return None;
    }

    let quote = trimmed.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }

    let after_quote = trimmed.get(1..).unwrap_or_default();
    let end_quote = after_quote.find(quote)?;

    after_quote.get(..end_quote)
}

#[cfg(test)]
mod tests {
    use super::{MuseaLintResult, MuseaRule, UniqueVariantNames, extract_name_attr};

    #[test]
    fn test_unique_names() {
        let source = r#"<variant name="a"></variant><variant name="b"></variant>"#;
        let rule = UniqueVariantNames;
        let mut result = MuseaLintResult::default();
        rule.check(source, &mut result);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_duplicate_names() {
        let source = r#"<variant name="same"></variant><variant name="same"></variant>"#;
        let rule = UniqueVariantNames;
        let mut result = MuseaLintResult::default();
        rule.check(source, &mut result);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_extract_name() {
        assert_eq!(extract_name_attr(r#"<variant name="test""#), Some("test"));
        assert_eq!(extract_name_attr(r#"<variant name='test'"#), Some("test"));
        assert_eq!(extract_name_attr(r#"<variant "#), None);
    }
}
