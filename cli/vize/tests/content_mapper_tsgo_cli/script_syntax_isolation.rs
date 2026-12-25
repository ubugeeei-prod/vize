//! A script that does not parse is reported as the same text in a plain
//! module: the same errors, at the same positions, and none in generated code.

use std::path::{Path, PathBuf};

use vize_shared_lib::{String as CompactString, cstr};

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/script-syntax-isolation";

/// Each component, and the extension of its script's control module.
const COMPONENTS: [(&str, &str); 16] = [
    ("Block", "ts"),
    ("Blocks", "ts"),
    ("Call", "ts"),
    ("Class", "ts"),
    ("Element", "tsx"),
    ("ExtraBrace", "ts"),
    ("Fragment", "tsx"),
    ("GenericArrow", "ts"),
    ("Initializer", "ts"),
    ("Member", "ts"),
    ("OptionsDefault", "ts"),
    ("PlainElement", "tsx"),
    ("PlainScript", "ts"),
    ("PugTemplate", "ts"),
    ("Text", "ts"),
    ("TypeLiteral", "ts"),
];

/// vue-tsc reports the same position for `Call`, `Element:2`, `ExtraBrace`,
/// `Fragment:2`, `PlainElement:2`, `PlainScript` and `Text`, the next line for
/// `Initializer` and `Member`, and nothing for the other components.
const EXPECTED: [&str; 19] = [
    "src/Block.vue(4,1): error TS1005: '}' expected.",
    "src/Blocks.vue(3,1): error TS1005: '}' expected.",
    "src/Call.vue(3,1): error TS1005: ')' expected.",
    "src/Class.vue(3,1): error TS1005: '}' expected.",
    "src/Element.vue(2,34): error TS17008: JSX element 'a' has no corresponding closing tag.",
    "src/Element.vue(4,1): error TS1005: '</' expected.",
    "src/ExtraBrace.vue(2,37): error TS1128: Declaration or statement expected.",
    "src/Fragment.vue(2,32): error TS17014: JSX fragment has no corresponding closing tag.",
    "src/Fragment.vue(3,1): error TS1005: '</' expected.",
    "src/GenericArrow.vue(3,1): error TS1005: '}' expected.",
    "src/Initializer.vue(2,33): error TS1109: Expression expected.",
    "src/Member.vue(2,25): error TS1003: Identifier expected.",
    "src/OptionsDefault.vue(3,1): error TS1005: '}' expected.",
    "src/PlainElement.vue(2,34): error TS17008: JSX element 'a' has no corresponding closing tag.",
    "src/PlainElement.vue(3,1): error TS1005: '</' expected.",
    "src/PlainScript.vue(3,1): error TS1005: ']' expected.",
    "src/PugTemplate.vue(3,1): error TS1005: '}' expected.",
    "src/Text.vue(2,38): error TS1002: Unterminated string literal.",
    "src/TypeLiteral.vue(3,1): error TS1005: '}' expected.",
];

fn fixture(name: &str) -> CompactString {
    std::fs::read_to_string(workspace_root().join(FIXTURE).join(name))
        .unwrap()
        .into()
}

fn project(files: &[(CompactString, CompactString)]) -> tempfile::TempDir {
    let project = tempfile::tempdir().unwrap();
    std::fs::create_dir(project.path().join("src")).unwrap();
    std::fs::write(
        project.path().join("tsconfig.json"),
        fixture("tsconfig.json.txt").as_bytes(),
    )
    .unwrap();
    for (name, source) in files {
        std::fs::write(project.path().join("src").join(name.as_str()), source).unwrap();
    }
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    project
}

fn lines(tsgo: &Path, project: &Path) -> Vec<CompactString> {
    let output = check_project(tsgo, project, "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
    let mut lines = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .map(|line| CompactString::from(line.replace('\\', "/")))
        .collect::<Vec<_>>();
    lines.sort();
    lines
}

/// The first script, ending its module, at its authored line and column.
fn control(source: &str) -> CompactString {
    let end = source.find("</script>").unwrap();
    let start = source.find('>').unwrap() + 1;
    source
        .char_indices()
        .take_while(|(at, _)| *at < end)
        .map(|(at, character)| match character {
            '\n' | '\r' => character,
            _ if at < start => ' ',
            _ => character,
        })
        .collect()
}

#[test]
fn two_scripts_that_do_not_parse_are_both_reported() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let files = [(cstr!("BothBlocks.vue"), fixture("BothBlocks.vue.txt"))];
    // vue-tsc reports the first at (3,1) and not the second.
    assert_eq!(
        lines(&tsgo, project(&files).path()),
        [
            "src/BothBlocks.vue(2,33): error TS1109: Expression expected.",
            "src/BothBlocks.vue(6,1): error TS1005: '}' expected.",
        ]
    );
}

#[test]
fn script_syntax_errors_equal_the_same_text_in_a_module() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    for newline in ["\n", "\r\n"] {
        let mut components = Vec::new();
        let mut controls = Vec::new();
        for (name, extension) in COMPONENTS {
            let source: CompactString = fixture(&cstr!("{name}.vue.txt"))
                .replace('\n', newline)
                .into();
            controls.push((cstr!("{name}.{extension}"), control(&source)));
            components.push((cstr!("{name}.vue"), source));
        }
        let reported = lines(&tsgo, project(&components).path());
        assert_eq!(reported, EXPECTED, "{newline:?}");
        let mut expected = lines(&tsgo, project(&controls).path())
            .iter()
            .map(|line| {
                let (file, rest) = line.split_once('(').unwrap();
                let name = file.rsplit_once('.').unwrap().0;
                cstr!("{name}.vue({rest}")
            })
            .collect::<Vec<_>>();
        expected.sort();
        assert_eq!(reported, expected, "{newline:?}");
    }
}
