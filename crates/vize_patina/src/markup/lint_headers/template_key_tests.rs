//! Exact lexical equivalence to the established directive projection.

use super::{is_bound_template_key, is_for_directive, is_v_pre};
use crate::markup::l2::surface::SurfaceDirective;
use vize_l1::framework::vue::directive::{DirectivePrefix, DirectiveSyntax, VueDirectives};

fn equivalent(name: &str) {
    let original_frozen =
        VueDirectives
            .decompose(name, 0)
            .ok()
            .flatten()
            .is_some_and(|directive| {
                directive.prefix == DirectivePrefix::Full && directive.name.slice(name) == "pre"
            });
    assert_eq!(is_v_pre(name), original_frozen, "frozen token {name:?}");
    let original_for =
        SurfaceDirective::parse(name).is_some_and(|directive| directive.name == "for");
    let original_key = SurfaceDirective::parse(name).is_some_and(|directive| {
        directive.name == "bind" && directive.arg_static && directive.arg == Some("key")
    });
    assert_eq!(is_for_directive(name), original_for, "for token {name:?}");
    assert_eq!(
        is_bound_template_key(name),
        original_key,
        "bound-key token {name:?}"
    );
}

#[test]
fn boolean_header_queries_match_complete_directive_projection() {
    for prefix in [
        "", "v-", "v-bind:", "v-bind.", "v-for", "v-for:", "v-for.", "v--", "v", " :", "v-Bind:",
        ":", ".", "@", "#", "v-on:", "v-slot:",
    ] {
        for body in [
            "", "key", "Key", "keys", "for", "bind", "pre", "[key]", "[key", "[x[y]]", "]key",
            ":key", "\0key", "雪", "😀",
        ] {
            for suffix in [
                "", ".", ".prop", ".foo", ":", ".:key", "..", "[x]", "]", ".foo[", " .prop", "\0",
                "..prop", "..key",
            ] {
                equivalent(&vize_l0::cstr!("{prefix}{body}{suffix}"));
            }
        }
    }
    // The reference admits malformed tails without turning a static argument
    // into a dynamic one. Do not add stricter syntax validation to these reads.
    for name in [
        "v-bind:key.foo:bar",
        "v-bind:key.[",
        "v-bind:key..",
        "v-bind:key.😀",
        "v-for.[",
        "v-for:[",
        "v-for:key.foo",
        ".key.prop",
        ".key..prop",
        "key",
        "key.foo",
        "v-bind.key",
        "v-bind:[key]",
        "v-bind:[key].prop",
        "v-for[foo]",
        "v-for😀",
        "v-for\0",
        ":key:other",
        "::key",
        ":key\0.foo",
    ] {
        equivalent(name);
    }
}
