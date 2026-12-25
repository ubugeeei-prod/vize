//! Hoisted imports must classify declarations at every source position.

use std::collections::BTreeMap;
use vize_compiler_sfc::{BindingType, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_shared_lib::{String, cstr};

type Packet = (
    bool,
    BTreeMap<String, BindingType>,
    BTreeMap<String, String>,
);

fn packet(source: &str, ssr: bool, vapor: bool) -> Result<Packet, String> {
    let descriptor =
        parse_sfc(source, SfcParseOptions::default()).map_err(|e| cstr!("parse: {e:?}"))?;
    let mut options = SfcCompileOptions::default();
    options.template.ssr = ssr;
    options.template.vapor = vapor;
    options.vapor = vapor;
    let result = compile_sfc(&descriptor, options).map_err(|e| cstr!("compile: {e:?}"))?;
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    let bindings = result
        .bindings
        .ok_or_else(|| cstr!("missing binding packet"))?;
    Ok((
        bindings.is_script_setup,
        bindings
            .bindings
            .into_iter()
            .map(|(key, value)| (key.as_str().into(), value))
            .collect(),
        bindings
            .props_aliases
            .into_iter()
            .map(|(key, value)| (key.as_str().into(), value.as_str().into()))
            .collect(),
    ))
}

#[test]
fn setup_reactivity_imports_are_hoisted_at_every_public_backend() -> Result<(), String> {
    let imports = "import { ref as r, reactive as state } from 'vue';";
    let first = "const count = r(0);";
    let last = "const model = state({value:1});";
    let expected = (
        true,
        BTreeMap::from([
            (String::from("r"), BindingType::SetupConst),
            (String::from("state"), BindingType::SetupConst),
            (String::from("count"), BindingType::SetupRef),
            (String::from("model"), BindingType::SetupReactiveConst),
        ]),
        BTreeMap::new(),
    );
    for body in [
        format!("{imports}{first}{last}"),
        format!("{first}{imports}{last}"),
        format!("{first}{last}{imports}"),
    ] {
        let source = format!(
            "<!-- 日本🌸 --><script setup>{body}</script><template>{{{{ count }}}} {{{{ model.value }}}}</template>"
        );
        for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
            assert_eq!(packet(&source, ssr, vapor)?, expected, "{body}");
        }
    }
    Ok(())
}

#[test]
fn ordinary_runtime_imports_are_hoisted_for_a_paired_setup() -> Result<(), String> {
    let imports = "import { ref as r, reactive as state } from 'vue';";
    let declarations = "export const count = r(0); export const model = state({value:1});";
    let expected = (
        true,
        BTreeMap::from([
            (String::from("r"), BindingType::SetupConst),
            (String::from("state"), BindingType::SetupConst),
            (String::from("count"), BindingType::SetupRef),
            (String::from("model"), BindingType::SetupReactiveConst),
            (String::from("local"), BindingType::SetupConst),
        ]),
        BTreeMap::new(),
    );
    for body in [
        format!("{imports}{declarations}"),
        format!("{declarations}{imports}"),
    ] {
        let source = format!(
            "<script lang='ts'>{body}</script><script setup lang='ts'>const local=1;</script><template>{{{{ count }}}} {{{{ model.value }}}} {{{{ local }}}}</template>"
        );
        for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
            assert_eq!(packet(&source, ssr, vapor)?, expected, "{body}");
        }
    }
    Ok(())
}
