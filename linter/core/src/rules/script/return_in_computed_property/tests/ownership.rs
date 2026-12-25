use serde_json::json;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/computed-component-context/",
            $name
        ))
    };
}

fn packet(source: &str, getters: &[&str]) {
    let result = super::lint(source);
    let actual: Vec<_> = result.diagnostics.iter().map(|d|json!({
        "rule":d.rule_name,"severity":d.severity,"start":d.start,"end":d.end,"message":d.message.as_str(),
        "help":d.help.as_deref(),"fix":d.fix.as_ref(),
        "labels":d.labels.iter().map(|l|json!({"start":l.start,"end":l.end,"message":l.message.as_str()})).collect::<Vec<_>>(),
    })).collect();
    let expected: Vec<_> = getters.iter().map(|getter| {
        let start=source.find(getter).unwrap();let end=start+getter.len();
        json!({"rule":"script/return-in-computed-property","severity":"error","start":start,"end":end,
            "message":"Expected to return a value in this computed property.",
            "help":"A computed getter must return the derived value. Add a `return` that yields a value on every path through the getter.",
            "fix":null,"labels":[{"start":start,"end":end,"message":"computed getter without a return value"}]})
    }).collect();
    assert_eq!(
        json!({"errors":result.error_count,"warnings":result.warning_count,"diagnostics":actual}),
        json!({"errors":expected.len(),"warnings":0,"diagnostics":expected})
    );
}

#[test]
fn imported_aliases_keep_lexical_factory_ownership() {
    packet(
        fixture!("ReviewAlias.ts.txt"),
        &["() { actualRead() }", "() { namespaceRead() }"],
    );
}

#[test]
fn local_and_exported_registered_options_use_their_own_bindings() {
    packet(
        fixture!("ReviewRegistry.ts.txt"),
        &["() { localRead() }", "() { childRead() }"],
    );
}

#[test]
fn create_app_owns_the_first_argument_and_never_root_props() {
    packet(
        fixture!("ReviewApp.ts.txt"),
        &["() { rootRead() }", "() { aliasedRead() }"],
    );
}

#[test]
fn unchanged_let_options_survive_while_reassigned_and_cyclic_aliases_are_refused() {
    packet(fixture!("ReviewStable.ts.txt"), &["() { stableRead() }"]);
}
