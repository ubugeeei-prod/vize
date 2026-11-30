use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/recovered-jsx-syntax/",
            $name,
            ".txt"
        ))
    };
}

const NATIVE: &str = "error JSX attributes must only be assigned a non-empty 'expression'.";
const FALLBACK: &str =
    "error Script parse error: JSX attributes must only be assigned a non-empty 'expression'.";

/// A syntax error the parser recovers from is reported once: by TypeScript
/// where it checks the script, at vue-tsc's position, and by Vize elsewhere.
#[test]
fn a_recovered_jsx_syntax_error_is_reported_once() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    for (config, checked) in [
        (fixture!("tsconfig.json"), true),
        (fixture!("tsconfig.unchecked.json"), false),
    ] {
        let root = create_project_case(
            "recovered-jsx-syntax",
            &[
                ("tsconfig.json", config),
                ("src/Jsx.vue", fixture!("Jsx.vue")),
                ("src/OptIn.vue", fixture!("OptIn.vue")),
                ("src/Options.vue", fixture!("Options.vue")),
                ("src/Tsx.vue", fixture!("Tsx.vue")),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
        let mut diagnostics: Vec<_> = diagnostics
            .iter()
            .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
            .collect();
        diagnostics.sort_unstable();
        let native = |position: &str| vize_carton::cstr!("{position}:{NATIVE}");
        let unchecked = |position: &str| {
            if checked {
                (Some(17000), native(position))
            } else {
                (None, vize_carton::cstr!("{position}:{FALLBACK}"))
            }
        };
        let (jsx_code, jsx) = unchecked("2:41");
        let (options_code, options) = unchecked("2:51");
        assert_eq!(
            diagnostics,
            [
                ("src/Jsx.vue", jsx_code, jsx.as_str()),
                ("src/OptIn.vue", Some(17000), native("3:41").as_str()),
                ("src/Options.vue", options_code, options.as_str()),
                ("src/Tsx.vue", Some(17000), native("2:41").as_str()),
            ],
            "checkJs {checked}"
        );
    }
}
