use serde_json::json;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/computed-factory-provenance/",
            $name
        ))
    };
}

fn packet(source: &str, missing_return: bool) {
    let result = super::lint(source);
    let actual: Vec<_> = result.diagnostics.iter().map(|d| json!({
        "rule":d.rule_name,"severity":d.severity,"start":d.start,"end":d.end,
        "message":d.message.as_str(),"help":d.help.as_deref(),"fix":d.fix.as_ref(),
        "labels":d.labels.iter().map(|l|json!({"start":l.start,"end":l.end,"message":l.message.as_str()})).collect::<Vec<_>>(),
    })).collect();
    let expected = if missing_return {
        let getter = "() { readCount() }";
        let start = source.find(getter).unwrap();
        let end = start + getter.len();
        vec![json!({
            "rule":"script/return-in-computed-property","severity":"error","start":start,"end":end,
            "message":"Expected to return a value in this computed property.",
            "help":"A computed getter must return the derived value. Add a `return` that yields a value on every path through the getter.",
            "fix":null,"labels":[{"start":start,"end":end,"message":"computed getter without a return value"}]
        })]
    } else {
        vec![]
    };
    assert_eq!(
        json!({"errors":result.error_count,"warnings":result.warning_count,"diagnostics":actual}),
        json!({"errors":expected.len(),"warnings":0,"diagnostics":expected}),
        "{source}"
    );
}

#[test]
fn commonjs_named_factory_values_keep_computed_return_diagnostics() {
    for source in [
        fixture!("CjsDirect.cjs.txt"),
        fixture!("CjsDestructureAlias.cjs.txt"),
        fixture!("CjsMemberAlias.cjs.txt"),
        fixture!("CjsFactoryAlias.cjs.txt"),
        fixture!("CjsResolve.cjs.txt"),
        fixture!("CjsTypeOnlyRequire.ts.txt"),
    ] {
        packet(source, true);
    }
}

#[test]
fn commonjs_namespace_and_constant_aliases_keep_computed_return_diagnostics() {
    for source in [
        fixture!("CjsNamespace.cjs.txt"),
        fixture!("CjsNamespaceAlias.cjs.txt"),
        fixture!("CjsWrappedNamespace.ts.txt"),
    ] {
        packet(source, true);
    }
}

#[test]
fn immutable_esm_factory_values_keep_computed_return_diagnostics() {
    for source in [
        fixture!("EsmDirect.mjs.txt"),
        fixture!("EsmFactoryAlias.mjs.txt"),
        fixture!("EsmNamespaceAlias.mjs.txt"),
        fixture!("EsmAliasChain.mjs.txt"),
        fixture!("EsmNamespaceEscape.mjs.txt"),
    ] {
        packet(source, true);
    }
}

#[test]
fn commonjs_require_ownership_is_lexical_at_each_load() {
    packet(fixture!("CjsUnrelatedRequire.cjs.txt"), true);
    packet(fixture!("ShadowedRequire.cjs.txt"), false);
    packet(fixture!("ShadowedNamespace.cjs.txt"), false);
}

#[test]
fn foreign_reassigned_and_cyclic_factory_values_stay_clean() {
    for source in [
        fixture!("ForeignRequire.cjs.txt"),
        fixture!("ReassignedFactory.cjs.txt"),
        fixture!("CyclicFactory.cjs.txt"),
        fixture!("GlobalRequireWrite.cjs.txt"),
    ] {
        packet(source, false);
    }
}

#[test]
fn mutable_or_escaped_namespace_values_do_not_grant_factory_ownership() {
    packet(fixture!("NamespaceWrites.cjs.txt"), false);
    packet(fixture!("OtherLoadWrites.cjs.txt"), false);
}

#[test]
fn iteration_targets_can_replace_namespace_factory_members() {
    packet(fixture!("NamespaceLoopWrites.cjs.txt"), false);
}

#[test]
fn runtime_macro_aliases_do_not_become_component_factories() {
    packet(fixture!("MacroAliases.mjs.txt"), false);
}

#[test]
fn commonjs_valid_return_keeps_the_complete_empty_packet() {
    packet(fixture!("CjsValidReturn.cjs.txt"), false);
}
