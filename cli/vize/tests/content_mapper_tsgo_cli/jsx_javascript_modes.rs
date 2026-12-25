//! `tsc` reads a `.jsx` module itself; the mapper supplies only its `.vue`
//! importer, which must see the module's types and change nothing else.

use std::path::PathBuf;

use serde_json::json;

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/jsx-javascript-modes/src/",
            $name
        ))
    };
}

/// `allowJs`, `checkJs`, the leading pragma, and whether `tsc` checks the module.
const MODES: &[(bool, bool, &str, bool)] = &[
    (true, true, "", true),
    (true, false, "", false),
    (true, false, "// @ts-check\n", true),
    (true, true, "// @ts-nocheck\n", false),
    (false, false, "", false),
];

#[test]
fn a_vue_importer_leaves_jsx_checking_to_the_options() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    for &(allow_js, check_js, pragma, checked) in MODES {
        let project = tempfile::Builder::new()
            .prefix("content-mapper-jsx-modes-")
            .tempdir_in(&cases_root)
            .unwrap();
        install_mapper_manifest(project.path());
        install_vue_package(project.path());
        let source = project.path().join("src");
        std::fs::create_dir_all(&source).unwrap();
        let library = [pragma, fixture!("Library.jsx.txt")].concat();
        std::fs::write(source.join("Library.jsx"), library).unwrap();
        std::fs::write(source.join("Types.tsx"), fixture!("Types.tsx.txt")).unwrap();
        std::fs::write(source.join("Page.vue"), fixture!("Page.vue.txt")).unwrap();
        // The mapper-free project holds the same module without the SFC.
        for (name, mappers, include) in [
            ("tsconfig.json", true, vec!["src/**/*"]),
            ("tsconfig.plain.json", false, vec!["src/*.jsx", "src/*.tsx"]),
        ] {
            let mut config = json!({
                "compilerOptions": {
                    "allowJs": allow_js,
                    "checkJs": check_js,
                    "strict": true,
                    "module": "preserve",
                    "moduleResolution": "bundler",
                    "jsx": "preserve",
                    "jsxImportSource": "vue",
                    "types": [],
                },
                "include": include,
            });
            if mappers {
                config["contentMappers"] = json!([{ "package": "vize", "extensions": [".vue"] }]);
            }
            std::fs::write(project.path().join(name), config.to_string()).unwrap();
        }

        let mapped = output_text(&check_project(&tsgo, project.path(), "tsconfig.json"));
        let plain = output_text(&check_project(&tsgo, project.path(), "tsconfig.plain.json"));
        let rows = |text: &str, file: &str| {
            text.lines()
                .filter(|line| line.starts_with(file))
                .map(Into::into)
                .collect::<Vec<vize_shared_lib::String>>()
        };
        let library = rows(&plain, "src/Library.jsx(");
        assert_eq!(!library.is_empty(), checked, "{plain}");
        assert_eq!(rows(&mapped, "src/Library.jsx("), library, "{mapped}");

        let page = rows(&mapped, "src/Page.vue(");
        // `src/Page.vue(line,column): error TScode: message`, up to the message.
        let page = page
            .iter()
            .map(|row| row.splitn(3, ": ").take(2).collect::<Vec<_>>())
            .collect::<Vec<_>>();
        let expected = if allow_js {
            vec![
                ["src/Page.vue(3,7)", "error TS2322"],
                ["src/Page.vue(7,12)", "error TS2322"],
            ]
        } else {
            vec![["src/Page.vue(2,32)", "error TS7016"]]
        };
        assert_eq!(page, expected, "{mapped}");
    }
}
