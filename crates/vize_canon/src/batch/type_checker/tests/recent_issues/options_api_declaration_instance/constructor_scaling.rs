//! Nested registrations must name constructors without expanding every child.

use std::path::Path;

use super::{
    create_case, emit_declarations, project_diagnostics, resolve_javascript_tsc,
    resolve_test_tsgo_binary, write_downstream, write_tsconfig,
};

const COMPONENTS: usize = 12;
/// Pinned authored inputs: a chain of Options API components, each
/// registering the next, sharing a mixin and a model module.
const FIXTURE: &str = "tests/_fixtures/differential/typechecker/options-api-registered-chain";

fn fixture_files() -> Vec<(String, String)> {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(FIXTURE);
    let read = |name: &str| std::fs::read_to_string(fixture.join(format!("{name}.txt"))).unwrap();
    let mut files = vec![
        ("src/model.ts".to_owned(), read("model.ts")),
        ("src/mixin.ts".to_owned(), read("mixin.ts")),
    ];
    files.extend((0..COMPONENTS).map(|index| {
        let name = format!("Component{index}.vue");
        (format!("src/{name}"), read(&name))
    }));
    files
}

fn consumer() -> String {
    let mut source = String::from("type IsAny<T> = 0 extends 1 & T ? true : false;\n");
    for index in [0, COMPONENTS / 2, COMPONENTS - 1] {
        source.push_str(&format!(
            r#"import Component{index} from '../types/Component{index}.vue';
declare const value{index}: InstanceType<typeof Component{index}>;
const label{index}: string = value{index}.display;
const metric{index}: number = value{index}.metric0;
const revision{index}: number = value{index}.revision;
const exact{index}: false = null as unknown as IsAny<typeof value{index}.value>;
const props{index}: InstanceType<typeof Component{index}>['$props'] = {{ value: {{ id: 1, label: 'one', details: {{ rank: 1 }} }}, modelValue: 'one' }};
value{index}.choose(props{index}.value);
// @ts-expect-error inherited data keeps its numeric type
const badRevision{index}: string = value{index}.revision;
// @ts-expect-error methods keep their authored parameter
value{index}.choose('wrong');
// @ts-expect-error required props survive the declaration graph
const missing{index}: InstanceType<typeof Component{index}>['$props'] = {{}};
// @ts-expect-error component props retain their object type
const badValue{index}: InstanceType<typeof Component{index}>['$props'] = {{ value: 1, modelValue: 'one' }};
// @ts-expect-error the public instance has no invented members
value{index}.nonexistent;
void [label{index}, metric{index}, revision{index}, exact{index}, props{index}, badRevision{index}, missing{index}, badValue{index}];
"#
        ));
    }
    source
}

pub(super) fn assert_strict_consumer(compiler: &Path, downstream: &Path) {
    let output = std::process::Command::new(compiler)
        .args([
            "--ignoreConfig",
            "--noEmit",
            "--strict",
            "--jsx",
            "preserve",
            "--module",
            "preserve",
            "--moduleResolution",
            "bundler",
            "--target",
            "ES2022",
            "--lib",
            "ES2022,DOM",
            "--skipLibCheck",
            "false",
            "--pretty",
            "false",
        ])
        .arg(downstream)
        .output()
        .expect("strict declaration consumer must run");
    assert!(
        output.status.success() && output.stdout.is_empty() && output.stderr.is_empty(),
        "{} rejected complete declarations:\n{}\n{}",
        compiler.display(),
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr),
    );
}

#[test]
fn registered_options_api_chains_emit_precise_declarations() {
    let Some(tsgo) = resolve_test_tsgo_binary() else {
        return;
    };
    let owned = fixture_files();
    let files: Vec<_> = owned
        .iter()
        .map(|(file, source)| (file.as_str(), source.as_str()))
        .collect();
    let root = create_case("options-api-registered-constructor-chain", &files);
    write_tsconfig(&root);
    assert!(project_diagnostics(&root, true).is_empty());
    let output = root.join("types");
    let declarations = emit_declarations(&root, &output, true, false);
    assert_eq!(declarations.len(), COMPONENTS + 3);
    for index in 0..COMPONENTS {
        assert!(output.join(format!("Component{index}.vue.d.ts")).is_file());
    }
    let downstream = write_downstream(&root, &consumer());
    assert_strict_consumer(&tsgo, &downstream);
    if let Some(tsc) = resolve_javascript_tsc() {
        assert_strict_consumer(&tsc, &downstream);
    }
    let _ = std::fs::remove_dir_all(root);
}
