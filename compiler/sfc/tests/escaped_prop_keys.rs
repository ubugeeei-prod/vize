//! Static prop strings use the original parser's value at public compiler boundaries.

use std::collections::BTreeMap;
use vize_compiler_sfc::{BindingType, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

#[test]
fn escaped_string_props_and_destructure_aliases_reach_every_template_backend() {
    let mut refusals = Vec::new();
    for (body, expected, aliases) in [
        (
            r"const { 'mes\u0073age': local } = defineProps({ message: String });",
            BTreeMap::from([
                ("message", BindingType::Props),
                ("local", BindingType::PropsAliased),
            ]),
            BTreeMap::from([("local", "message")]),
        ),
        (
            r"defineProps(['mes\u0073age']);",
            BTreeMap::from([("message", BindingType::Props)]),
            BTreeMap::new(),
        ),
        (
            r"const { ['mes\u0073age']: local } = defineProps({ message: String });",
            BTreeMap::from([
                ("message", BindingType::Props),
                ("local", BindingType::PropsAliased),
            ]),
            BTreeMap::from([("local", "message")]),
        ),
        (
            r"defineProps({ 'mes\u0073age': String });",
            BTreeMap::from([("message", BindingType::Props)]),
            BTreeMap::new(),
        ),
    ] {
        let source = format!(
            "<!-- 日本🌸 --><script setup>{body}</script><template><p>{{{{ $props.message }}}}</p></template>"
        );
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).unwrap();
        for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
            let mut options = SfcCompileOptions::default();
            options.template.ssr = ssr;
            options.vapor = vapor;
            options.template.vapor = vapor;
            let result = match compile_sfc(&descriptor, options) {
                Ok(result) => result,
                Err(error) => {
                    refusals.push(format!("ssr={ssr} vapor={vapor} {body}: {error:?}"));
                    continue;
                }
            };
            assert!(result.errors.is_empty(), "{body}: {:?}", result.errors);
            assert!(result.warnings.is_empty(), "{body}: {:?}", result.warnings);
            let metadata = result.bindings.unwrap();
            assert!(metadata.is_script_setup);
            let bindings: BTreeMap<_, _> = metadata
                .bindings
                .iter()
                .map(|(name, kind)| (name.as_str(), *kind))
                .collect();
            let actual_aliases: BTreeMap<_, _> = metadata
                .props_aliases
                .iter()
                .map(|(name, key)| (name.as_str(), key.as_str()))
                .collect();
            assert_eq!(bindings, expected, "{body}");
            assert_eq!(actual_aliases, aliases, "{body}");
        }
    }
    assert!(refusals.is_empty(), "{}", refusals.join("\n"));
}
