#![expect(clippy::string_slice, reason = "tests assert by panicking")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
/// Replace the attribute tail of a printed component props check, which
/// follows the component's props and Vue's public attrs, with a stable
/// placeholder. The tail lists the stub's native attributes, so a test that
/// pins only the props reads the same under every Vue stub.
pub(crate) fn normalize_component_check_props_tail(message: &str) -> std::string::String {
    const START: &str = " & VNodeProps & AllowedComponentProps & ComponentCustomProps & ";
    const STABLE_TAIL: &str =
        " & VNodeProps & AllowedComponentProps & ComponentCustomProps & <fallthrough attrs>";
    let mut output = std::string::String::with_capacity(message.len());
    let mut rest = message;
    while let Some(start) = rest.find(START) {
        output.push_str(&rest[..start]);
        let from_tail = &rest[start..];
        let Some(end) = from_tail.find("'.") else {
            output.push_str(from_tail);
            return output;
        };
        output.push_str(STABLE_TAIL);
        rest = &from_tail[end..];
    }
    output.push_str(rest);
    output
}
