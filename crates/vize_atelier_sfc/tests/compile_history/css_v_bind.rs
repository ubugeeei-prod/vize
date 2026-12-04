//! Complete public target packets for the original CSS v-bind fix (#583).
//! Existing authored DOM and SSR cases remain unchanged.

use super::super::{Case, Observation, TestResult, observe};
use vize_atelier_sfc::{BindingType, SfcCompileResult};

const FIX: &str = "e9586daff99ae43ff1e3621829f63e647181a3f1";

fn authored_case(target: &str, production: bool) -> TestResult<Case> {
    let id = if production {
        "sfc-history-scoped-css-v-bind-production"
    } else {
        "sfc-history-scoped-css-v-bind"
    };
    let cases: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../fixtures/compile-history/cases.json"))?;
    let mut authored = cases
        .into_iter()
        .find(|case| case.get("id").and_then(serde_json::Value::as_str) == Some(id))
        .ok_or("original authored CSS v-bind case must remain registered")?;
    if authored.get("target").and_then(serde_json::Value::as_str) != Some("dom") {
        return Err("original CSS v-bind cases must remain DOM".into());
    }
    authored
        .as_object_mut()
        .ok_or("authored fixture object")?
        .insert("target".into(), target.into());
    // The already-pinned SSR development case has its own registration ID.
    // Verify its entire authored object before reusing that exact registration.
    if target == "ssr" && !production {
        authored
            .as_object_mut()
            .ok_or("authored fixture object")?
            .insert("id".into(), "sfc-history-scoped-css-v-bind-server".into());
        let cases: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../fixtures/compile-history/cases.json"))?;
        let registered = cases
            .into_iter()
            .find(|case| {
                case.get("id").and_then(serde_json::Value::as_str)
                    == Some("sfc-history-scoped-css-v-bind-server")
            })
            .ok_or("original SSR registration must remain present")?;
        if authored != registered {
            return Err("original SSR case differs beyond target and registration ID".into());
        }
    }
    let case: Case = serde_json::from_value(authored)?;
    if case.history != FIX
        || case.entry != "sfc"
        || case.filename != "App.vue"
        || case.options.prod.unwrap_or(false) != production
        || case.options.source_map != Some(true)
        || !case.files.is_empty()
    {
        return Err("original fix, SFC authority and options must remain pinned".into());
    }
    Ok(case)
}

fn assert_css_contract(target: &str, production: bool, result: &SfcCompileResult) {
    let color_key = if production {
        "v4e67d234"
    } else {
        "d165ab82-color"
    };
    // These names and expressions are independent requirements of #583: the
    // CSS custom property references must agree with the injected JS keys.
    assert_eq!(result.css.as_deref(), Some(format!(
        ".box[data-v-d165ab82]{{\n  height: var(--e45dfbee);\n  color: var(--{color_key});\n}}\n"
    ).as_str()), "{target}/{production}: complete scoped CSS");
    for (key, expression) in [("e45dfbee", "height + 'px'"), (color_key, "color")] {
        assert!(
            result
                .code
                .contains(format!("  \"{key}\": ({expression})").as_str()),
            "{target}/{production}: injected CSS variable {key}: {}",
            result.code
        );
    }
    let hook = if target == "vapor" {
        "_useVaporCssVars(_ctx => ({"
    } else {
        "_useCssVars(_ctx => ({"
    };
    assert_eq!(
        result.code.matches(hook).count(),
        1,
        "{target}/{production}: backend CSS hook"
    );
    if target == "ssr" {
        assert!(
            result.code.contains("function ssrRender("),
            "actual SSR backend"
        );
        for (key, expression) in [
            ("e45dfbee", "$setup.height + 'px'"),
            (color_key, "$setup.color"),
        ] {
            assert!(
                result
                    .code
                    .contains(format!("\":--{key}\": ({expression})").as_str()),
                "SSR attribute style must use the same CSS variable key"
            );
        }
    } else if target == "vapor" {
        assert!(
            result.code.contains("_defineVaporComponent({"),
            "actual Vapor backend"
        );
    } else {
        assert!(
            result.code.contains("_createElementBlock("),
            "actual DOM backend"
        );
    }
    let Some(bindings) = result.bindings.as_ref() else {
        panic!("{target}/{production}: authored setup bindings must be present");
    };
    assert!(bindings.is_script_setup);
    assert_eq!(bindings.bindings.len(), 2);
    for name in ["height", "color"] {
        assert_eq!(
            bindings.bindings.get(name),
            Some(&BindingType::LiteralConst)
        );
    }
}

#[test]
fn complete_css_v_bind_results_for_each_sfc_target() {
    for production in [false, true] {
        for target in ["dom", "ssr", "vapor"] {
            let case = authored_case(target, production).expect("strict original authored case");
            let first = observe(&case, None).expect("valid fixture authority");
            let Observation::Sfc(Ok(result)) = &first else {
                panic!("{target}/{production}: public SFC compilation failed: {first:#?}");
            };
            assert!(
                result.errors.is_empty(),
                "{target}/{production}: {:#?}",
                result.errors
            );
            assert!(
                result.warnings.is_empty(),
                "{target}/{production}: {:#?}",
                result.warnings
            );
            assert_css_contract(target, production, result);
            let first_bytes = format!("{case:#?}\n{first:#?}");
            let repeat = observe(&case, None).expect("valid repeated fixture authority");
            assert_eq!(
                first_bytes,
                format!("{case:#?}\n{repeat:#?}"),
                "{target}/{production}: complete repeat"
            );
            let original = match (target, production) {
                ("dom", false) => Some(include_str!(
                    "../snapshots/compile_history__sfc-history-scoped-css-v-bind.snap"
                )),
                ("dom", true) => Some(include_str!(
                    "../snapshots/compile_history__sfc-history-scoped-css-v-bind-production.snap"
                )),
                ("ssr", false) => Some(include_str!(
                    "../snapshots/compile_history__sfc-history-scoped-css-v-bind-server.snap"
                )),
                _ => None,
            };
            if let Some(original) = original {
                let (_, packet) = original.split_once("\n---\n").expect("Insta envelope");
                assert_eq!(
                    first_bytes,
                    packet.strip_suffix('\n').expect("envelope LF"),
                    "{target}/{production}: original complete packet must remain exact"
                );
                continue;
            }
            insta::with_settings!({
                snapshot_path => "../snapshots",
                prepend_module_to_snapshot => false,
            }, {
                insta::assert_snapshot!(
                    format!("compile_history__css_v_bind_583_{target}_{}", if production { "production" } else { "development" }),
                    first_bytes
                );
            });
        }
    }
}
