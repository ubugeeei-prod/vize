//! The valid role to suggest for an invalid one.

use super::VALID_ARIA_ROLES;

/// Names that are not a spelling mistake of the role they stand for.
const COMMON_MISTAKES: &[(&str, &str)] = &[
    ("aside", "complementary"),
    ("date", "textbox"),
    ("datepicker", "textbox"),
    ("dropdown", "listbox"),
    ("footer", "contentinfo"),
    ("header", "banner"),
    ("input", "textbox"),
    ("item", "listitem"),
    ("modal", "dialog"),
    ("nav", "navigation"),
    ("popup", "dialog"),
    ("text", "textbox"),
    ("titlebar", "heading"),
];

/// Find the closest valid role, or `None` when no role is close.
///
/// `invalid` is in lower case.
pub(super) fn find_similar(invalid: &str) -> Option<&'static str> {
    if let Some((_, role)) = COMMON_MISTAKES.iter().find(|(name, _)| *name == invalid) {
        return Some(role);
    }
    let length = invalid.chars().count();
    let allowed = match length {
        0..=2 => return None,
        3..=5 => 1,
        _ => 2,
    };
    VALID_ARIA_ROLES
        .iter()
        // Role names are ASCII. A larger difference in length needs more edits.
        .filter(|role| role.len().abs_diff(length) <= allowed)
        .map(|role| (edit_distance(invalid, role), *role))
        .filter(|(distance, _)| *distance <= allowed)
        .min_by_key(|(distance, _)| *distance)
        .map(|(_, role)| role)
}

/// The number of inserted, deleted and replaced characters (Levenshtein).
fn edit_distance(left: &str, right: &str) -> usize {
    let mut row: Vec<usize> = (0..=right.chars().count()).collect();
    for (index, left_char) in left.chars().enumerate() {
        let mut diagonal = index;
        let mut previous = index + 1;
        for (cell, right_char) in row.iter_mut().skip(1).zip(right.chars()) {
            let replaced = diagonal + usize::from(left_char != right_char);
            diagonal = *cell;
            previous = replaced.min(diagonal + 1).min(previous + 1);
            *cell = previous;
        }
    }
    row.last().copied().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::find_similar;

    #[test]
    fn suggests_the_closest_role_or_none() {
        for (invalid, expected) in [
            ("buton", Some("button")),
            ("toolip", Some("tooltip")),
            ("navigaton", Some("navigation")),
            ("cehckbox", Some("checkbox")),
            ("lisbox", Some("listbox")),
            ("tap", Some("tab")),
            ("modal", Some("dialog")),
            ("nav", Some("navigation")),
            ("header", Some("banner")),
            ("footer", Some("contentinfo")),
            ("aside", Some("complementary")),
            ("foo", None),
            ("card", None),
            ("tåbé", None),
            ("navigation-of-the-whole-site", None),
            ("x", None),
        ] {
            assert_eq!(find_similar(invalid), expected, "{invalid}");
        }
    }
}
