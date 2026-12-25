//! How a component's whole-props check reads in a printed diagnostic.
//!
//! The generated check passes a usage's props object to a parameter typed as
//! the child's props joined with Vue's public attrs and the attribute tail.
//! TypeScript prints that parameter in authored terms: the props first
//! (`{ readonly count: number; }`), then
//! `VNodeProps & AllowedComponentProps & ComponentCustomProps`. Consumers that
//! name a missing prop or classify an excess attribute recognize the check
//! from that printed shape.

/// Vue's public component attrs as TypeScript prints them in a checked props
/// type. Every closed check joins the child's props with exactly these three,
/// in this order, as vue-tsc does.
const VUE_PUBLIC_COMPONENT_ATTRS: &str =
    "VNodeProps & AllowedComponentProps & ComponentCustomProps";
/// The same attrs joined after the child's own props.
const JOINED_VUE_PUBLIC_COMPONENT_ATTRS: &str =
    " & VNodeProps & AllowedComponentProps & ComponentCustomProps";

/// Whether a printed type is a component's closed props check: the child's
/// own props (printed first, absent when it declares none), then Vue's public
/// attrs.
#[must_use]
pub fn names_component_props(type_text: &str) -> bool {
    type_text.starts_with(VUE_PUBLIC_COMPONENT_ATTRS)
        || type_text.contains(JOINED_VUE_PUBLIC_COMPONENT_ATTRS)
}

/// The prop a `TS2345` on a component's whole-props check reports missing.
///
/// The elaboration names the child's props as the type the prop is required
/// in, and the check's parameter prints those props first. When truncation
/// hides the tail, the props still lead the parameter; a parameter that
/// neither leads with them nor names Vue's public attrs is some other call.
#[must_use]
pub fn missing_component_prop(message: &str) -> Option<&str> {
    let (head, elaboration) = message.split_once('\n')?;
    let parameter = head
        .strip_prefix("Argument of type '")?
        .rsplit_once("' is not assignable to parameter of type '")?
        .1
        .strip_suffix("'.")?;
    let (property, rest) = elaboration
        .lines()
        .find_map(|line| line.trim_start().strip_prefix("Property '"))?
        .split_once("' is missing in type '")?;
    let required_in = rest
        .rsplit_once("' but required in type '")?
        .1
        .strip_suffix("'.")?;
    let names_props_first = parameter
        .strip_prefix(required_in)
        .is_some_and(|tail| tail.starts_with(" & "));
    (names_props_first || names_component_props(parameter)).then_some(property)
}

#[cfg(test)]
mod tests {
    use super::{missing_component_prop, names_component_props};

    #[test]
    fn the_checked_props_lead_vue_public_attrs() {
        assert!(names_component_props(
            "{ readonly title: string; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; }"
        ));
        assert!(names_component_props(
            "VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; }"
        ));
        assert!(!names_component_props(
            "MyVNodeProps & AllowedComponentProps & ComponentCustomProps"
        ));
        assert!(!names_component_props(
            "Partial<HTMLAttributes & ReservedProps>"
        ));
    }

    #[test]
    fn a_missing_prop_is_named_from_either_message_layout() {
        for message in [
            "Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>'.\nProperty 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.",
            "Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & ... 4 more ... & { ...; }'.\n  Property 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.",
            "Argument of type '{}' is not assignable to parameter of type '{ readonly count: number; } & Record<string, unknown>'.\nProperty 'count' is missing in type '{}' but required in type '{ readonly count: number; }'.",
        ] {
            assert_eq!(missing_component_prop(message), Some("count"), "{message}");
        }
    }

    #[test]
    fn other_calls_are_not_component_checks() {
        for message in [
            "Argument of type '{}' is not assignable to parameter of type 'Options'.\nProperty 'headers' is missing in type '{}' but required in type 'Options'.",
            "Property 'headers' is missing in type '{}' but required in type '{ headers: string[]; }'.",
            "Argument of type '{}' is not assignable to parameter of type '{ readonly headers: string[]; } & VNodeProps & AllowedComponentProps & ComponentCustomProps'. Type '{}' is missing the following properties: headers",
        ] {
            assert_eq!(missing_component_prop(message), None, "{message}");
        }
    }
}
