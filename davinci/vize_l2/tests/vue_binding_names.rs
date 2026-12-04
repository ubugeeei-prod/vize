//! Decoded names retain their original authored spans and binding order.

mod support {
    pub mod vue_setup;
}

use support::vue_setup::{observe, slice};
use vize_l0::{String, cstr};
use vize_l2::framework::vue::{ReactiveSource, SetupBindingKind};

#[test]
fn original_parser_names_survive_nonzero_script_offsets_and_nested_patterns() -> Result<(), String>
{
    let source = r"<!-- 日本🌸 --><script setup lang='ts'>
import { ref as \u0072 } from 'vue';
const \u0063ount = r(0);
const { outer: [\u0069tem], ...\u0072est } = value;
function \u0068elper() {}
class \u004dodel {}
enum \u0045num { A }
const \u{65E5}\u{672C} = 1;
const plain = 2;
</script>";
    let (content, base, facts) = observe(source).ok_or_else(|| cstr!("original script"))?;
    let facts = facts.map_err(|error| cstr!("facts: {error:?}"))?;
    let actual = facts
        .bindings()
        .iter()
        .map(|binding| {
            Ok((
                slice(&content, base, binding.name).ok_or_else(|| cstr!("authored span"))?,
                facts.decoded_name(binding.name).map(String::from),
                binding.kind,
                binding.source,
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    use SetupBindingKind::{LiteralConst, SetupConst, SetupMaybeRef, SetupRef};
    let expected = [
        (r"\u0072", Some("r"), SetupConst, None),
        (
            r"\u0063ount",
            Some("count"),
            SetupRef,
            Some(ReactiveSource::Ref),
        ),
        (r"\u0069tem", Some("item"), SetupMaybeRef, None),
        (r"\u0072est", Some("rest"), SetupConst, None),
        (r"\u0068elper", Some("helper"), SetupConst, None),
        (r"\u004dodel", Some("Model"), SetupConst, None),
        (r"\u0045num", Some("Enum"), LiteralConst, None),
        (r"\u{65E5}\u{672C}", Some("日本"), LiteralConst, None),
        ("plain", None, LiteralConst, None),
    ]
    .map(|(raw, name, kind, reactive)| (String::from(raw), name.map(String::from), kind, reactive));
    assert_eq!(actual, expected);
    Ok(())
}

#[test]
fn escaped_prop_shorthand_alias_and_rest_keep_complete_decoded_names() -> Result<(), String> {
    let source = r"<!-- 🌸 --><script setup>
const { \u0063ount, \u0069tem: \u006cocal, ...\u0072est } = defineProps({ \u0063ount: Number, \u0069tem: String });
</script>";
    let (content, base, facts) = observe(source).ok_or_else(|| cstr!("original script"))?;
    let facts = facts.map_err(|error| cstr!("facts: {error:?}"))?;
    let identity = |span| {
        facts
            .decoded_name(span)
            .map(String::from)
            .or_else(|| slice(&content, base, span))
    };
    let props = facts
        .props_destructure()
        .ok_or_else(|| cstr!("props destructure"))?;
    assert_eq!(
        props
            .fields
            .iter()
            .map(|field| Some((identity(field.key)?, identity(field.local)?)))
            .collect::<Option<Vec<_>>>(),
        Some(vec![
            (String::from("count"), String::from("count")),
            (String::from("item"), String::from("local"))
        ])
    );
    assert_eq!(props.rest.and_then(identity), Some(String::from("rest")));
    assert_eq!(
        facts
            .runtime_prop_keys()
            .iter()
            .copied()
            .map(identity)
            .collect::<Option<Vec<_>>>(),
        Some(vec![String::from("count"), String::from("item")])
    );
    Ok(())
}
