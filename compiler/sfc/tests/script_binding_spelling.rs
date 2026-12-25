//! The parser's identifier identity must reach the public compiler metadata.

use std::collections::BTreeMap;
use vize_compiler_sfc::{BindingType, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_shared_lib::{String, cstr};

type Packet = (
    bool,
    BTreeMap<String, BindingType>,
    BTreeMap<String, String>,
);

fn compile(source: &str, ssr: bool, vapor: bool) -> Result<Packet, String> {
    let descriptor =
        parse_sfc(source, SfcParseOptions::default()).map_err(|error| cstr!("parse: {error:?}"))?;
    let mut options = SfcCompileOptions::default();
    options.template.ssr = ssr;
    options.vapor = vapor;
    options.template.vapor = vapor;
    let result = compile_sfc(&descriptor, options).map_err(|error| cstr!("compile: {error:?}"))?;
    if !result.errors.is_empty() || !result.warnings.is_empty() {
        return Err(cstr!(
            "diagnostics: {:?} {:?}",
            result.errors,
            result.warnings
        ));
    }
    let bindings = result.bindings.ok_or_else(|| cstr!("missing bindings"))?;
    Ok((
        bindings.is_script_setup,
        bindings
            .bindings
            .into_iter()
            .map(|(key, kind)| (key.as_str().into(), kind))
            .collect(),
        bindings
            .props_aliases
            .into_iter()
            .map(|(key, value)| (key.as_str().into(), value.as_str().into()))
            .collect(),
    ))
}

#[test]
fn escaped_setup_declarations_and_imports_keep_decoded_binding_identities() -> Result<(), String> {
    let source = r"<script setup>
import { ref as \u0072 } from 'vue';
import \u0043hild from './Child.vue';
import { value as \u0066oreign } from './store';
const \u0063ount = r(0);
let \u006dutable = 1;
const { \u0069tem, ...\u0072est } = foreign;
function \u0068elper() {}
class \u004dodel {}
const \u{65E5}\u{672C} = 2;
</script><template><Child>{{ count }} {{ 日本 }}</Child></template>";
    use BindingType::{LiteralConst, SetupConst, SetupLet, SetupMaybeRef, SetupRef};
    let expected = (
        true,
        BTreeMap::from([
            (String::from("r"), SetupConst),
            (String::from("Child"), SetupConst),
            (String::from("foreign"), SetupMaybeRef),
            (String::from("count"), SetupRef),
            (String::from("mutable"), SetupLet),
            (String::from("item"), SetupMaybeRef),
            (String::from("rest"), SetupConst),
            (String::from("helper"), SetupConst),
            (String::from("Model"), SetupConst),
            (String::from("日本"), LiteralConst),
        ]),
        BTreeMap::new(),
    );
    for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
        assert_eq!(compile(source, ssr, vapor)?, expected);
    }
    Ok(())
}

#[test]
fn escaped_ordinary_bindings_reach_the_paired_setup_template() -> Result<(), String> {
    let source = r"<script lang='ts'>
import { ref as \u0072 } from 'vue';
export const \u0063ount = r(0);
export function \u0068elper() {}
export class \u004dodel {}
export enum \u0045num { A }
const { \u0069tem, ...\u0072est } = {};
</script><script setup lang='ts'>const local=1;</script>
<template>{{ count }} {{ item }} {{ local }}</template>";
    use BindingType::{LiteralConst, SetupConst, SetupMaybeRef, SetupRef};
    let expected = (
        true,
        BTreeMap::from([
            (String::from("r"), SetupConst),
            (String::from("count"), SetupRef),
            (String::from("helper"), SetupConst),
            (String::from("Model"), SetupConst),
            (String::from("Enum"), LiteralConst),
            (String::from("item"), SetupMaybeRef),
            (String::from("rest"), SetupConst),
            (String::from("local"), SetupConst),
        ]),
        BTreeMap::new(),
    );
    for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
        assert_eq!(compile(source, ssr, vapor)?, expected);
    }
    Ok(())
}

#[test]
fn escaped_runtime_prop_keys_and_destructure_aliases_use_the_same_identity() -> Result<(), String> {
    let source = r"<script setup>
const { \u0063ount: \u006cocal, ...\u0072est } = defineProps({ \u0063ount: Number });
</script><template>{{ local }} {{ rest }}</template>";
    let expected = (
        true,
        BTreeMap::from([
            (String::from("count"), BindingType::Props),
            (String::from("local"), BindingType::PropsAliased),
            (String::from("rest"), BindingType::SetupReactiveConst),
        ]),
        BTreeMap::from([(String::from("local"), String::from("count"))]),
    );
    for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
        assert_eq!(compile(source, ssr, vapor)?, expected);
    }
    Ok(())
}
