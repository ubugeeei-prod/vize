//! Elaborations into a component's generated members, reported against the
//! component type that holds them.
//!
//! A component's instance and component value are named after its file
//! (`ChildInstance`, `AppComponent`), but each is an intersection that also
//! carries Vize's private markers (`__vizeRawProps`, `__vizeComponentMarker`).
//! When an assignment to the named type fails, TypeScript elaborates one more
//! step into the failing member and prints that member's literal shape:
//!
//! ```text
//! Type 'Element' is not assignable to type 'ChildInstance'.
//! Type 'Element' is missing the following properties from type '{ $props: Props; readonly __vizeRawProps?: …; … }': $props, $emit, $slots
//! ```
//!
//! The member belongs to the named type, so what it lacks the named type
//! lacks too: the step is reported against the named type instead
//! ("… from type 'ChildInstance': $props, $emit, $slots"), and a plain
//! not-assignable step that then repeats the line above is dropped. Only a
//! step whose source type is the same as the step above it, and whose target
//! prints a private `__vize` member, is reworded.

use vize_carton::String;

const TYPE: &str = "Type '";
const NOT_ASSIGNABLE: &str = "' is not assignable to type '";
const MISSING_PROPERTIES: &str = "' is missing the following properties from type '";
const PRIVATE_MEMBER: &str = "__vize";

/// `message` with every elaboration step into a generated member reported
/// against the named type of the step above it.
pub(super) fn present_generated_constituents(message: String) -> String {
    if !message.contains(PRIVATE_MEMBER) {
        return message;
    }
    let mut presented = String::with_capacity(message.len());
    let mut above: Option<(&str, &str)> = None;
    let mut changed = false;
    for line in message.split('\n') {
        let step = line.trim_start();
        let indent = line.get(..line.len() - step.len()).unwrap_or_default();
        let assignment = not_assignable(step);
        let reworded = above.and_then(|(source, _)| reword(step, source));
        match reworded {
            Some(Reworded::Repeats) => {
                changed = true;
                continue;
            }
            Some(Reworded::Missing(list)) => {
                changed = true;
                push_line(&mut presented, indent);
                if let Some((source, named)) = above {
                    presented.push_str(TYPE);
                    presented.push_str(source);
                    presented.push_str(MISSING_PROPERTIES);
                    presented.push_str(named);
                    presented.push_str(list);
                }
            }
            None => {
                push_line(&mut presented, indent);
                presented.push_str(step);
            }
        }
        above = assignment.filter(|(_, target)| !target.contains(PRIVATE_MEMBER));
    }
    if changed { presented } else { message }
}

enum Reworded<'a> {
    /// The step says again what the step above it says.
    Repeats,
    /// The missing-properties step, from `'` after its target type.
    Missing(&'a str),
}

fn reword<'a>(step: &'a str, source: &str) -> Option<Reworded<'a>> {
    if let Some((from, target)) = not_assignable(step) {
        return (from == source && target.contains(PRIVATE_MEMBER)).then_some(Reworded::Repeats);
    }
    let rest = step.strip_prefix(TYPE)?;
    let (from, rest) = rest.split_once(MISSING_PROPERTIES)?;
    let list_start = rest.rfind("': ")?;
    let target = rest.get(..list_start)?;
    (from == source && target.contains(PRIVATE_MEMBER))
        .then(|| rest.get(list_start..))
        .flatten()
        .map(Reworded::Missing)
}

/// The source and target types of a `Type 'A' is not assignable to type 'B'.`
/// step.
fn not_assignable(step: &str) -> Option<(&str, &str)> {
    let rest = step.strip_prefix(TYPE)?.strip_suffix("'.")?;
    rest.split_once(NOT_ASSIGNABLE)
}

fn push_line(presented: &mut String, indent: &str) {
    if !presented.is_empty() {
        presented.push('\n');
    }
    presented.push_str(indent);
}

#[cfg(test)]
mod tests {
    use super::present_generated_constituents;
    use vize_carton::String;

    fn present(message: &str) -> String {
        present_generated_constituents(String::from(message))
    }

    #[test]
    fn missing_members_of_a_generated_member_are_missing_on_the_named_type() {
        assert_eq!(
            present(
                "Type 'Element' is not assignable to type 'ChildInstance'.\nType 'Element' is missing the following properties from type '{ $props: Props; readonly __vizeRawProps?: Props | undefined; $emit: (event: string, ...args: any[]) => void; }': $props, $emit"
            ),
            "Type 'Element' is not assignable to type 'ChildInstance'.\nType 'Element' is missing the following properties from type 'ChildInstance': $props, $emit"
        );
    }

    #[test]
    fn a_repeated_step_into_a_generated_member_is_dropped() {
        assert_eq!(
            present(
                "Type 'string' is not assignable to type 'AppComponent'.\n  Type 'string' is not assignable to type '{ readonly __vizeComponentMarker: true; }'."
            ),
            "Type 'string' is not assignable to type 'AppComponent'."
        );
    }

    #[test]
    fn indentation_of_editor_chains_is_kept() {
        assert_eq!(
            present(
                "No overload matches this call.\n  Type '{}' is not assignable to type 'CounterInstance'.\n    Type '{}' is missing the following properties from type '{ $props: Props; readonly __vizeRawProps?: Props | undefined; }': $props"
            ),
            "No overload matches this call.\n  Type '{}' is not assignable to type 'CounterInstance'.\n    Type '{}' is missing the following properties from type 'CounterInstance': $props"
        );
    }

    #[test]
    fn steps_without_a_named_type_above_them_are_kept() {
        for message in [
            "Type '{}' is missing the following properties from type '{ readonly __vizeRawProps?: Props; $props: Props; }': $props",
            "Type 'A' is not assignable to type 'ChildInstance'.\nType 'B' is missing the following properties from type '{ readonly __vizeRawProps?: Props; $props: Props; }': $props",
            "Type 'A' is not assignable to type '{ readonly __vizeMarker: true; }'.\nType 'A' is not assignable to type '{ readonly __vizeMarker: true; }'.",
            "Property '__vizeInvalidComponentProps' is missing in type '{ a: number; }' but required in type '{ readonly __vizeInvalidComponentProps: \"a\"; }'.",
        ] {
            assert_eq!(present(message), message);
        }
    }
}
