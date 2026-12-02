//! The parts of a Tailwind class: its variants, the `!` and the utility.

/// `hover:md:!flex-grow` is variants `hover:md:`, important, utility `flex-grow`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Candidate<'a> {
    /// The variants with their trailing `:`, or empty.
    pub(super) variants: &'a str,
    pub(super) utility: &'a str,
    pub(super) important: bool,
}

impl<'a> Candidate<'a> {
    pub(super) fn parse(class: &'a str) -> Self {
        let mut depth = 0usize;
        let mut split = 0;
        for (index, byte) in class.bytes().enumerate() {
            match byte {
                b'[' | b'(' => depth += 1,
                b']' | b')' => depth = depth.saturating_sub(1),
                b':' if depth == 0 => split = index + 1,
                _ => {}
            }
        }
        let (variants, rest) = class.split_at_checked(split).unwrap_or(("", class));
        let leading = rest.strip_prefix('!');
        let trailing = leading.unwrap_or(rest).strip_suffix('!');
        Self {
            variants,
            utility: trailing.or(leading).unwrap_or(rest),
            important: leading.is_some() || trailing.is_some(),
        }
    }

    /// Whether the utility carries an arbitrary value or property.
    pub(super) fn is_arbitrary(&self) -> bool {
        self.utility.contains(['[', '('])
    }
}

#[cfg(test)]
mod tests {
    use super::Candidate;

    #[test]
    fn splits_variants_and_importance_outside_brackets() {
        assert_eq!(
            Candidate::parse("hover:md:!flex-grow"),
            Candidate {
                variants: "hover:md:",
                utility: "flex-grow",
                important: true,
            }
        );
        assert_eq!(
            Candidate::parse("[&:hover]:bg-[url(a:b)]!"),
            Candidate {
                variants: "[&:hover]:",
                utility: "bg-[url(a:b)]",
                important: true,
            }
        );
        assert!(!Candidate::parse("p-4").important);
        assert!(Candidate::parse("p-[16px]").is_arbitrary());
    }
}
