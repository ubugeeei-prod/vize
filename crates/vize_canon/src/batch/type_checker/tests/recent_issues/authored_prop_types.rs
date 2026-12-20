use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/authored-prop-types/",
            $path
        ))
    };
}

const SOURCES: [(&str, &str); 7] = [
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/EmitsChild.vue", fixture!("EmitsChild.vue.txt")),
    ("src/ModelChild.vue", fixture!("ModelChild.vue.txt")),
    ("src/SlotChild.vue", fixture!("SlotChild.vue.txt")),
    ("src/GenericChild.vue", fixture!("GenericChild.vue.txt")),
    ("src/InterfaceChild.vue", fixture!("InterfaceChild.vue.txt")),
    ("src/Parent.vue", fixture!("Parent.vue.txt")),
];

/// A component's checked props print in authored terms: the props the child
/// declares, then Vue's public attrs, as vue-tsc prints them. No generated
/// alias names them for props, emits, models, slots, a generic child or an
/// authored props interface, under the open and the closed attribute tail.
#[test]
fn checked_props_print_in_authored_terms() {
    let Some(runtime) = resolve_test_tsgo_binary() else {
        return;
    };
    let version = std::process::Command::new(runtime)
        .arg("--version")
        .output()
        .unwrap();
    assert!(version.status.success());
    let compact = std::str::from_utf8(&version.stdout).unwrap().trim() == "Version 7.1.2";
    let cases: serde_json::Value = serde_json::from_str(fixture!("cases.json")).unwrap();
    for case in cases["cases"].as_array().unwrap() {
        let tsconfig = match case["id"].as_str().unwrap() {
            "open-attribute-tail" => fixture!("tsconfig.json.txt"),
            "strict-templates" => fixture!("tsconfig.strict.json.txt"),
            id => panic!("unknown case {id}"),
        };
        let mut files = vec![("tsconfig.json", tsconfig)];
        files.extend(SOURCES);
        let root = create_project_case(
            vize_carton::cstr!("authored-prop-types-{}", case["id"].as_str().unwrap()).as_str(),
            &files,
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
        let mut expected: Vec<_> = case["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .map(|diagnostic| {
                (
                    vize_carton::String::from(diagnostic["file"].as_str().unwrap()),
                    Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                    vize_carton::cstr!(
                        "{}:{}:error {}",
                        diagnostic["line"],
                        diagnostic["column"],
                        diagnostic["message"].as_str().unwrap()
                    ),
                )
            })
            .collect();
        // Keep the stored 7.0.2 rows intact. Only 7.1.2 shortens anonymous
        // intersection members in this fixture, including the strict tail.
        if compact {
            let count: usize = expected
                .iter()
                .map(|(_, _, row)| row.matches(" & { ...; }").count())
                .sum();
            assert_eq!(
                count,
                if case["id"] == "strict-templates" {
                    9
                } else {
                    1
                }
            );
            for (_, _, row) in &mut expected {
                *row = row.replace(" & { ...; }", " & ...").into();
            }
        }
        // snapshot_project_diagnostics orders complete tuples by file, code and message.
        expected.sort();
        assert_eq!(diagnostics, expected, "{}", case["id"]);
    }
    eprintln!("authored props compared both complete diagnostic vectors");
}
