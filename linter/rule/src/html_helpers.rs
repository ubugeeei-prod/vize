//! Shared helper functions for HTML conformance rules.

use vize_ast::{ElementNode, ElementType, TemplateChildNode};

pub use crate::tag_policy::DEPRECATED_ELEMENTS;

pub use crate::attribute_policy::{deprecated_attr_suggestion, deprecated_attr_suggestion_by_tag};

/// Boolean HTML attributes that should not have explicit values
pub const BOOLEAN_ATTRIBUTES: &[&str] = &[
    "allowfullscreen",
    "async",
    "autofocus",
    "autoplay",
    "checked",
    "controls",
    "default",
    "defer",
    "disabled",
    "formnovalidate",
    "hidden",
    "inert",
    "ismap",
    "itemscope",
    "loop",
    "multiple",
    "muted",
    "nomodule",
    "novalidate",
    "open",
    "playsinline",
    "readonly",
    "required",
    "reversed",
    "selected",
];

/// Elements that expect palpable (visible) content per HTML spec
pub const PALPABLE_CONTENT_ELEMENTS: &[&str] = &[
    "p",
    "li",
    "dt",
    "dd",
    "th",
    "td",
    "figcaption",
    "summary",
    "legend",
    "caption",
    "label",
    "option",
];

/// Check if element has any visible (palpable) content
pub fn has_palpable_content(element: &ElementNode) -> bool {
    for child in &element.children {
        match child {
            TemplateChildNode::Text(text) if !text.content.trim().is_empty() => return true,
            TemplateChildNode::Interpolation(_) => return true,
            TemplateChildNode::Element(el) if el.tag_type == ElementType::Template => {
                if has_palpable_content(el) {
                    return true;
                }
            }
            TemplateChildNode::Element(_) => return true,
            _ => {}
        }
    }
    false
}

/// The HTML duration format without `P`, such as `4h 18m 3s`.
///
/// Each unit appears once, in any order and case. Only seconds take a fraction.
/// Whitespace can surround a number and its unit, but not split the number.
fn is_component_duration(s: &str) -> bool {
    let mut seen = Vec::new();
    let mut chars = s.trim_ascii().chars().peekable();
    while chars.peek().is_some() {
        let mut digits = 0;
        while chars.next_if(char::is_ascii_digit).is_some() {
            digits += 1;
        }
        let mut fraction = 0;
        let has_fraction = chars.next_if_eq(&'.').is_some();
        while has_fraction && chars.next_if(char::is_ascii_digit).is_some() {
            fraction += 1;
        }
        while chars.next_if(char::is_ascii_whitespace).is_some() {}
        let Some(unit) = chars.next().map(|unit| unit.to_ascii_lowercase()) else {
            return false;
        };
        if digits == 0
            || (has_fraction && (unit != 's' || !(1..=3).contains(&fraction)))
            || !matches!(unit, 'w' | 'd' | 'h' | 'm' | 's')
            || seen.contains(&unit)
        {
            return false;
        }
        seen.push(unit);
        while chars.next_if(char::is_ascii_whitespace).is_some() {}
    }
    !seen.is_empty()
}

/// Simple datetime format validation for `<time>` element.
/// Accepts common ISO 8601 subsets: dates, times, datetimes, durations.
pub fn is_valid_datetime(s: &str) -> bool {
    let s = s.trim();
    if s.is_empty() {
        return false;
    }

    // Duration: P1D, PT1H30M, P1Y2M3DT4H5M6S
    if let Some(rest) = s.strip_prefix('P') {
        return rest
            .chars()
            .all(|c| c.is_ascii_digit() || "YMWDTHS.".contains(c));
    }

    if is_component_duration(s) {
        return true;
    }

    // Must contain at least one digit
    if !s.chars().any(|c| c.is_ascii_digit()) {
        return false;
    }

    // Valid chars for datetime strings: digits, -, :, T, Z, +, ., W, space
    s.chars()
        .all(|c| c.is_ascii_digit() || "-:TtZz+. W".contains(c))
}
