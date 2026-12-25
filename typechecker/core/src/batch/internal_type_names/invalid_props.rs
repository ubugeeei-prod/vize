//! A component input check that fails names the props, not its marker.
//!
//! Vize checks a component's input (TSX attributes, constructor arguments)
//! for required props it lacks and keys that are no props, through a guard
//! that requires one private property listing both. TypeScript then reports
//! the guard itself:
//!
//! ```text
//! Property '__vizeInvalidComponentProps' is missing in type '{ alpha: number; }' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: "beta"; readonly extra: "alpha"; }; }'.
//! ```
//!
//! That step is reworded to what the guard found, in the props' own names:
//! "Type '{ alpha: number; }' is missing required prop 'beta'; 'alpha' is not
//! a prop." Only a step whose lists TypeScript printed in full (`never` or a
//! union of string literals) is reworded; the diagnostic's code and range stay
//! TypeScript's own.

use vize_carton::String;

const MISSING_PREFIX: &str = "Property '__vizeInvalidComponentProps' is missing in type '";
const REQUIRED_IN: &str =
    "' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: ";
const EXTRA: &str = "; readonly extra: ";
const GUARD_END: &str = "; }; }'.";
const GUARD_MEMBER: &str = "__vizeInvalidComponentProps";

/// `message` with every failed component input guard step reworded to the
/// props it names.
pub(super) fn present_invalid_component_props(message: String) -> String {
    if !message.contains(GUARD_MEMBER) {
        return message;
    }
    let mut presented = String::with_capacity(message.len());
    let mut changed = false;
    for (index, line) in message.split('\n').enumerate() {
        if index > 0 {
            presented.push('\n');
        }
        let step = line.trim_start();
        let indent = line.get(..line.len() - step.len()).unwrap_or_default();
        presented.push_str(indent);
        if let Some(reworded) = reword(step) {
            changed = true;
            presented.push_str(&reworded);
        } else {
            presented.push_str(step);
        }
    }
    if changed { presented } else { message }
}

fn reword(step: &str) -> Option<String> {
    let rest = step.strip_prefix(MISSING_PREFIX)?;
    let (input, rest) = rest.rsplit_once(REQUIRED_IN)?;
    let (missing, extra) = rest.strip_suffix(GUARD_END)?.split_once(EXTRA)?;
    let missing = literal_keys(missing)?;
    let extra = literal_keys(extra)?;
    let mut sentence = String::from("Type '");
    sentence.push_str(input);
    sentence.push('\'');
    match (missing.is_empty(), extra.is_empty()) {
        (true, true) => return None,
        (false, true) => {
            push_missing(&mut sentence, &missing);
        }
        (true, false) => {
            sentence.push_str(" sets ");
            push_list(&mut sentence, &extra);
            sentence.push_str(if extra.len() == 1 {
                ", which is not a prop"
            } else {
                ", which are not props"
            });
        }
        (false, false) => {
            push_missing(&mut sentence, &missing);
            sentence.push_str("; ");
            push_list(&mut sentence, &extra);
            sentence.push_str(if extra.len() == 1 {
                " is not a prop"
            } else {
                " are not props"
            });
        }
    }
    sentence.push('.');
    Some(sentence)
}

fn push_missing(sentence: &mut String, missing: &[&str]) {
    sentence.push_str(if missing.len() == 1 {
        " is missing required prop "
    } else {
        " is missing required props "
    });
    push_list(sentence, missing);
}

/// `'a'`, `'a' and 'b'`, `'a', 'b' and 'c'`.
fn push_list(sentence: &mut String, keys: &[&str]) {
    for (index, key) in keys.iter().enumerate() {
        if index > 0 {
            sentence.push_str(if index + 1 == keys.len() {
                " and "
            } else {
                ", "
            });
        }
        sentence.push('\'');
        sentence.push_str(key);
        sentence.push('\'');
    }
}

/// The keys of a printed `never` or `"a" | "b"`; `None` for anything else,
/// such as a list TypeScript shortened.
fn literal_keys(printed: &str) -> Option<Vec<&str>> {
    if printed == "never" {
        return Some(Vec::new());
    }
    printed
        .split(" | ")
        .map(|member| {
            let key = member.strip_prefix('"')?.strip_suffix('"')?;
            (!key.contains(['"', '\\'])).then_some(key)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::present_invalid_component_props;
    use vize_carton::String;

    fn present(message: &str) -> String {
        present_invalid_component_props(String::from(message))
    }

    #[test]
    fn missing_and_extra_props_are_named() {
        assert_eq!(
            present(
                "Type 'A' is not assignable to type 'B'.\n  Property '__vizeInvalidComponentProps' is missing in type '{ alpha: number; beta: number; }' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: \"beta\"; readonly extra: \"alpha\"; }; }'."
            ),
            "Type 'A' is not assignable to type 'B'.\n  Type '{ alpha: number; beta: number; }' is missing required prop 'beta'; 'alpha' is not a prop."
        );
    }

    #[test]
    fn missing_props_alone_are_listed() {
        assert_eq!(
            present(
                "Property '__vizeInvalidComponentProps' is missing in type '{}' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: \"a\" | \"b\" | \"c\"; readonly extra: never; }; }'."
            ),
            "Type '{}' is missing required props 'a', 'b' and 'c'."
        );
    }

    #[test]
    fn extra_keys_alone_are_listed() {
        assert_eq!(
            present(
                "Property '__vizeInvalidComponentProps' is missing in type '{ x: number; y: number; }' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: never; readonly extra: \"x\" | \"y\"; }; }'."
            ),
            "Type '{ x: number; y: number; }' sets 'x' and 'y', which are not props."
        );
    }

    #[test]
    fn shortened_or_other_lists_are_kept() {
        for message in [
            "Property '__vizeInvalidComponentProps' is missing in type '{}' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: \"a\" | ... 4 more ... | \"f\"; readonly extra: never; }; }'.",
            "Property '__vizeInvalidComponentProps' is missing in type '{}' but required in type '{ readonly __vizeInvalidComponentProps: { readonly missing: never; readonly extra: never; }; }'.",
            "Property 'x' is missing in type '{}' but required in type '{ x: 1; }'.",
        ] {
            assert_eq!(present(message), message);
        }
    }
}
