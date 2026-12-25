//! Decoded names and hoisted imports must compose at the public compiler boundary.

use std::collections::BTreeMap;
use vize_compiler_sfc::{BindingType, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
use vize_shared_lib::{String, cstr};

#[test]
fn escaped_api_alias_and_module_names_are_hoisted_for_every_backend() -> Result<(), String> {
    let import = r"import { 'r\u0065f' as \u0072 } from 'v\u0075e';";
    let declaration = r"const \u0063ount = r('雪🌸');";
    let expected = (
        true,
        BTreeMap::from([
            (String::from("count"), BindingType::SetupRef),
            (String::from("r"), BindingType::SetupConst),
        ]),
        BTreeMap::<String, String>::new(),
    );
    for body in [
        format!("{import}{declaration}"),
        format!("{declaration}{import}"),
    ] {
        let source = format!(
            "<!-- 日本🌸 --><script setup>{body}</script><template><p>{{{{ count }}}}</p></template>"
        );
        let descriptor = parse_sfc(&source, SfcParseOptions::default())
            .map_err(|error| cstr!("parse: {error:?}"))?;
        for (ssr, vapor) in [(false, false), (true, false), (false, true)] {
            let mut options = SfcCompileOptions::default();
            options.template.ssr = ssr;
            options.template.vapor = vapor;
            options.vapor = vapor;
            let result =
                compile_sfc(&descriptor, options).map_err(|error| cstr!("compile: {error:?}"))?;
            assert!(result.errors.is_empty(), "{:?}", result.errors);
            assert!(result.warnings.is_empty(), "{:?}", result.warnings);
            let metadata = result.bindings.ok_or_else(|| cstr!("missing bindings"))?;
            let actual = (
                metadata.is_script_setup,
                metadata
                    .bindings
                    .into_iter()
                    .map(|(name, kind)| (name.as_str().into(), kind))
                    .collect::<BTreeMap<String, BindingType>>(),
                metadata
                    .props_aliases
                    .into_iter()
                    .map(|(name, key)| (name.as_str().into(), key.as_str().into()))
                    .collect::<BTreeMap<String, String>>(),
            );
            assert_eq!(actual, expected, "{body}");
        }
    }
    Ok(())
}
