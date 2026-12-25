//! JavaScript SFCs with JSDoc types under every option and pragma that decides
//! whether TypeScript checks them. The rows are what `vue-tsc` 3.3.9 with
//! TypeScript 6.0.3 reports for the same sources; it names a template binding
//! `__VLS_ctx.user`, and Vize names it `user`.

use std::path::Path;

use vize_shared_lib::{String, cstr};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/vue-javascript-modes/src/",
            $name
        ))
    };
}

pub struct Mode {
    pub name: &'static str,
    pub options: &'static str,
    /// The line that follows the opening `<script>` tag.
    pub pragma: &'static str,
    pub checked: bool,
}

const fn mode(
    name: &'static str,
    options: &'static str,
    pragma: &'static str,
    checked: bool,
) -> Mode {
    Mode {
        name,
        options,
        pragma,
        checked,
    }
}

/// Every mode that admits JavaScript into the program.
pub const MODES: &[Mode] = &[
    mode("check-js", r#""allowJs": true, "checkJs": true,"#, "", true),
    mode("implied-allow-js", r#""checkJs": true,"#, "", true),
    mode("allow-js", r#""allowJs": true,"#, "", false),
    mode(
        "check-js-off",
        r#""allowJs": true, "checkJs": false,"#,
        "",
        false,
    ),
    mode("ts-check", r#""allowJs": true,"#, "// @ts-check\n", true),
    mode(
        "ts-check-over-option",
        r#""allowJs": true, "checkJs": false,"#,
        "// @ts-check\n",
        true,
    ),
    mode(
        "ts-nocheck",
        r#""allowJs": true, "checkJs": true,"#,
        "// @ts-nocheck\n",
        false,
    ),
];

/// File, line without a pragma, column, code and message.
type Row = (&'static str, u32, u32, u32, &'static str);

const CHECKED: &[Row] = &[
    (
        "Options",
        5,
        14,
        2322,
        "Type 'string' is not assignable to type 'number'.",
    ),
    (
        "Options",
        19,
        14,
        2345,
        "Argument of type 'string' is not assignable to parameter of type 'number'.",
    ),
    (
        "Options",
        19,
        30,
        2339,
        "Property 'missing' does not exist on type 'number'.",
    ),
    (
        "Setup",
        5,
        7,
        2322,
        "Type 'string' is not assignable to type 'number'.",
    ),
    (
        "Setup",
        12,
        28,
        2322,
        "Type 'string' is not assignable to type 'number'.",
    ),
    (
        "Setup",
        15,
        7,
        2345,
        "Argument of type 'number' is not assignable to parameter of type 'string'.",
    ),
    (
        "Setup",
        19,
        20,
        2345,
        "Argument of type 'number' is not assignable to parameter of type 'string'.",
    ),
    ("Setup", 19, 31, 18047, "'user' is possibly 'null'."),
    (
        "Setup",
        19,
        53,
        2339,
        "Property 'missing' does not exist on type 'User'.",
    ),
    (
        "Setup",
        20,
        43,
        18048,
        "'row.label' is possibly 'undefined'.",
    ),
    (
        "Tags",
        4,
        17,
        2322,
        "Type 'number' is not assignable to type 'string'.",
    ),
    (
        "Tags",
        10,
        28,
        2339,
        "Property 'missing' does not exist on type 'string'.",
    ),
    ("Tags", 10, 42, 18048, "'title' is possibly 'undefined'."),
];

/// An importer reads the JSDoc types whether or not the SFC is checked.
const IMPORTER: [&str; 2] = [
    "src/script.ts:4:14 TS2322: Type 'number' is not assignable to type 'string'.",
    "src/script.ts:5:14 TS2322: Type 'string' is not assignable to type 'number'.",
];

/// Project types named like the types Vize generates for a component.
/// A barrel is an error if one of the components exports the same name.
const NAMES: &str = "export type SetupInstance = 1
export type SetupComponent = 1
export type OptionsInstance = 1
export type OptionsComponent = 1
export type $AttrValue = 1
export type $AuthoredComponent = 1
export type $AuthoredInstance = 1
export type $Ctor = 1
export type $DefaultProps = 1
export type $GlobalComponent = 1
export type $ShallowUnwrapRef = 1
export type $StaticEmitProps = 1
export type $VueComponentOptions = 1
";
const BARRELS: [(&str, &str); 2] = [
    (
        "setup.ts",
        "export * from './Setup.vue'\nexport * from './names'\n",
    ),
    (
        "options.ts",
        "export * from './Options.vue'\nexport * from './names'\n",
    ),
];

/// The sorted `path:line:column TScode: message` rows of `mode`.
pub fn expected(mode: &Mode) -> Vec<String> {
    let shift = u32::from(!mode.pragma.is_empty());
    let mut rows = IMPORTER.map(String::from).to_vec();
    if mode.checked {
        rows.extend(CHECKED.iter().map(|(file, line, column, code, message)| {
            cstr!(
                "src/{file}.vue:{}:{column} TS{code}: {message}",
                line + shift
            )
        }));
    }
    rows.sort();
    rows
}

/// Write the sources and `tsconfig.json`; `extra` follows the `include` entry.
pub fn write(root: &Path, mode: &Mode, extra: &str) {
    let source = root.join("src");
    std::fs::create_dir_all(&source).unwrap();
    for (name, text) in [
        ("Setup.vue", fixture!("Setup.vue.txt")),
        ("Options.vue", fixture!("Options.vue.txt")),
        ("Tags.vue", fixture!("Tags.vue.txt")),
    ] {
        let (tag, script) = text.split_once('\n').unwrap();
        let text = [tag, "\n", mode.pragma, script].concat();
        std::fs::write(source.join(name), text).unwrap();
    }
    std::fs::write(source.join("Types.ts"), fixture!("Types.ts.txt")).unwrap();
    std::fs::write(source.join("script.ts"), fixture!("script.ts.txt")).unwrap();
    std::fs::write(source.join("names.ts"), NAMES).unwrap();
    for (name, text) in BARRELS {
        std::fs::write(source.join(name), text).unwrap();
    }
    let config = cstr!(
        r#"{{ "compilerOptions": {{ {} "strict": true, "target": "ES2022", "module": "ESNext",
"moduleResolution": "bundler", "types": [], "noEmit": true }}, "include": ["src/**/*"]{extra} }}"#,
        mode.options
    );
    std::fs::write(root.join("tsconfig.json"), config).unwrap();
}

/// Link the Vue 3 that the fixture packages install.
pub fn link_vue(root: &Path, workspace: &Path) {
    let source = workspace.join("tests/node_modules/vue");
    assert!(source.join("package.json").is_file(), "{source:?}");
    let packages = root.join("node_modules");
    std::fs::create_dir_all(&packages).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(source, packages.join("vue")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(source, packages.join("vue")).unwrap();
}
