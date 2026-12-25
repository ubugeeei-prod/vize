//! Decoded names retain their original authored spans and binding order.

use vize_ir_l1::container::{Vue, vue::DescriptorOptions};
use vize_ir_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_ir_l1::markup::SurfaceParseOptions;
use vize_ir_l2::framework::vue::{ReactiveSource, SetupAnalysis, SetupBindingKind, SetupObserver};
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_shared_lib::{
    Allocator, Span, String,
    config::{VueDialect, VueVersion},
    cstr,
};

fn observe(source: &str) -> Result<(String, u32, SetupAnalysis), String> {
    let arena = Allocator::default();
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let selected = descriptor
        .admitted()
        .map_err(|error| cstr!("descriptor: {error:?}"))?;
    let script = selected.setup().ok_or_else(|| cstr!("setup script"))?;
    let block = script.block();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).map_err(|error| cstr!("source: {error:?}"))?,
        ProgramOptions::module(script.lang()),
    );
    let original = syntax
        .admitted_program()
        .ok_or_else(|| cstr!("original Program"))?;
    let mut producer = L2IrProducer::new(&arena, descriptor.source())
        .map_err(|error| cstr!("producer: {error:?}"))?;
    let mut observer = SetupObserver::new();
    producer
        .program_observed(
            ProgramInput::checked(original, block, script.container_index())
                .map_err(|error| cstr!("input: {error:?}"))?,
            ProgramScope::Nested,
            &mut observer,
        )
        .map_err(|error| cstr!("walk: {error:?}"))?;
    let facts = observer
        .finish()
        .map_err(|error| cstr!("facts: {error:?}"))?;
    let content = block.source();
    Ok((content.into(), block.span().start, facts))
}

fn slice(source: &str, base: u32, span: Span) -> Option<String> {
    let start = usize::try_from(span.start.checked_sub(base)?).ok()?;
    let end = usize::try_from(span.end.checked_sub(base)?).ok()?;
    source.get(start..end).map(String::from)
}

#[test]
fn escaped_runtime_strings_keep_decoded_keys_in_authored_order_and_contract_gaps()
-> Result<(), String> {
    for argument in [
        r"['z', '\u0061', 'm', '\x62']",
        r"{ z: String, '\u0061': Number, m: Boolean, '\x62': { default: 1 } }",
    ] {
        let source = cstr!("<!-- 日本🌸 --><script setup>defineProps({argument})</script>");
        let (content, base, facts) = observe(&source)?;
        assert!(base > 0);
        let names = facts
            .runtime_prop_keys()
            .iter()
            .map(|span| (slice(&content, base, *span), facts.decoded_name(*span)))
            .collect::<Vec<_>>();
        assert_eq!(
            names,
            [
                (Some("z".into()), None),
                (Some(r"\u0061".into()), Some("a")),
                (Some("m".into()), None),
                (Some(r"\x62".into()), Some("b")),
            ]
        );
        assert!(facts.unclassified().is_empty());
        let props = facts
            .contract()
            .props
            .as_ref()
            .ok_or_else(|| cstr!("props contract"))?;
        assert!(
            !props.is_complete(),
            "authored-only contract cannot claim decoded-key admission"
        );
        assert_eq!(
            props
                .props
                .iter()
                .map(|prop| slice(&content, base, prop.name))
                .collect::<Vec<_>>(),
            [Some("z".into()), Some("m".into())]
        );
        assert_eq!(
            props
                .unexpanded
                .iter()
                .map(|span| slice(&content, base, *span))
                .collect::<Vec<_>>(),
            [Some(r"'\u0061'".into()), Some(r"'\x62'".into())]
        );
    }
    Ok(())
}

#[test]
fn escaped_destructure_strings_keep_original_defaults_and_local_identities() -> Result<(), String> {
    let source = r"<!-- 日本🌸 --><script setup lang='ts'>
const { 'mes\u0073age': \u006cocal = '雪🌸', '\u{65e5}': day, '': empty, ...rest } = defineProps<{ message?: string; 日?: string; '': string }>();
</script>";
    let (content, base, facts) = observe(source)?;
    let props = facts
        .props_destructure()
        .ok_or_else(|| cstr!("destructure"))?;
    let fields = props
        .fields
        .iter()
        .map(|field| {
            (
                slice(&content, base, field.key),
                facts.decoded_name(field.key),
                slice(&content, base, field.local),
                facts.decoded_name(field.local),
                field.default.and_then(|span| slice(&content, base, span)),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        fields,
        [
            (
                Some(r"mes\u0073age".into()),
                Some("message"),
                Some(r"\u006cocal".into()),
                Some("local"),
                Some("'雪🌸'".into())
            ),
            (
                Some(r"\u{65e5}".into()),
                Some("日"),
                Some("day".into()),
                None,
                None
            ),
            (Some("".into()), None, Some("empty".into()), None, None),
        ]
    );
    assert!(facts.unclassified().is_empty());
    assert_eq!(
        props.rest.and_then(|span| slice(&content, base, span)),
        Some("rest".into())
    );
    let contract = facts
        .contract()
        .props
        .as_ref()
        .ok_or_else(|| cstr!("props contract"))?;
    let message = contract
        .props
        .iter()
        .find(|prop| slice(&content, base, prop.name).as_deref() == Some("message"))
        .ok_or_else(|| cstr!("message prop"))?;
    assert_eq!(
        message.default.and_then(|span| slice(&content, base, span)),
        Some("'雪🌸'".into())
    );
    Ok(())
}

#[test]
fn lone_surrogate_runtime_keys_remain_unclassified_without_lossy_names() -> Result<(), String> {
    let (content, base, facts) =
        observe(r"<script setup>defineProps(['\uD800', '\uDC00'])</script>")?;
    assert!(facts.runtime_prop_keys().is_empty());
    assert_eq!(
        facts
            .unclassified()
            .iter()
            .map(|span| slice(&content, base, *span))
            .collect::<Vec<_>>(),
        [Some(r"'\uD800'".into()), Some(r"'\uDC00'".into())]
    );
    assert!(
        !facts
            .contract()
            .props
            .as_ref()
            .ok_or_else(|| cstr!("props contract"))?
            .is_complete()
    );
    Ok(())
}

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
    let (content, base, facts) = observe(source)?;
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
    let (content, base, facts) = observe(source)?;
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
