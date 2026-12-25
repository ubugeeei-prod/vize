use crate::ide::{IdeContext, hover::corsa::instance_return::ownership};
use crate::server::ServerState;
use tower_lsp::lsp_types::Url;

fn owns(source: &str, needle: &str) -> bool {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Panel.vue").unwrap();
    let offset = source.rfind(needle).unwrap() + 2;
    let ctx = IdeContext::testing(&state, &uri, offset, source.to_owned());
    ownership::at_context(&ctx)
}

fn source(script: &str, template: &str) -> vize_shared_lib::String {
    format!("<script setup lang=\"ts\">{script}</script><template>{template}</template>").into()
}

const IMPORTS: &str = "import { useTemplateRef } from 'vue'; import Child from './Child.vue'; ";
const TAG: &str = "<Child ref=\"child\" @click=\"child?.focus()\" />";

#[test]
fn exact_materialized_root_binding_and_vue_aliases_prove_the_instance() {
    let original = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/materialized-canon-root-12533/Panel.vue.txt"
    ));
    assert!(owns(original, "child?.focus"));
    assert!(owns(
        &source(
            &format!("{IMPORTS}const child = useTemplateRef('child');"),
            TAG
        ),
        "child?.focus"
    ));
    assert!(owns(
        &source(
            "import { useTemplateRef as pick } from 'vue'; import Child from './Child.vue'; const child = pick('target');",
            "<Child ref=\"target\" @click=\"child?.focus()\" />"
        ),
        "child?.focus"
    ));
}

#[test]
fn foreign_typed_reassigned_and_unbound_refs_do_not_claim_an_instance() {
    for script in [
        "import { useTemplateRef } from './authored'; import Child from './Child.vue'; const child = useTemplateRef('child');",
        "import type { useTemplateRef } from 'vue'; import Child from './Child.vue'; const child = useTemplateRef('child');",
        "import { type useTemplateRef } from 'vue'; import Child from './Child.vue'; const child = useTemplateRef('child');",
        "import Child from './Child.vue'; const useTemplateRef = make; const child = useTemplateRef('child');",
        "import { useTemplateRef } from 'vue'; import Child from './authored'; const child = useTemplateRef('child');",
        "import { useTemplateRef } from 'vue'; import type Child from './Child.vue'; const child = useTemplateRef('child');",
        "import { useTemplateRef } from 'vue'; const Child = make(); const child = useTemplateRef('child');",
        "import * as Vue from 'vue'; import Child from './Child.vue'; const child = Vue.useTemplateRef('child');",
    ] {
        assert!(!owns(&source(script, TAG), "child?.focus"), "{script}");
    }
    for declaration in [
        "const child: Authored = useTemplateRef('child');",
        "const child = useTemplateRef<Authored>('child');",
        "let child = useTemplateRef('child');",
        "const child = useTemplateRef(key);",
        "const child = useTemplateRef();",
        "const child = useTemplateRef('child', extra);",
        "const child = make();",
        "const child = useTemplateRef('other');",
    ] {
        let script = format!("{IMPORTS}{declaration}");
        assert!(
            !owns(&source(&script, TAG), "child?.focus"),
            "{declaration}"
        );
    }
}

#[test]
fn template_local_properties_callbacks_and_dynamic_refs_remain_unowned() {
    let script = format!("{IMPORTS}const child = useTemplateRef('child');");
    for template in [
        "<Child ref=\"child\" v-for=\"child in rows\" @click=\"child?.focus()\" />",
        "<Widget v-slot=\"{ child }\"><Child ref=\"child\" @click=\"child?.focus()\" /></Widget>",
        "<Child ref=\"child\" @click=\"(child) => child?.focus()\" />",
        "<Child ref=\"child\" @click=\"obj.child?.focus()\" />",
        "<Child ref=\"other\" @click=\"child?.focus()\" />",
        "<Child :ref=\"'child'\" @click=\"child?.focus()\" />",
        "<Child ref=\"child\"/><Child ref=\"child\" @click=\"child?.focus()\" />",
        "<div ref=\"child\" @click=\"child?.focus()\" />",
        "<Child ref=\"child\" v-bind=\"attrs\" @click=\"child?.focus()\" />",
    ] {
        assert!(
            !owns(&source(&script, template), "child?.focus"),
            "{template}"
        );
    }
}

#[test]
fn implicit_event_parameters_and_root_template_scopes_do_not_claim_setup_bindings() {
    let script = format!("{IMPORTS}const $event = useTemplateRef('child');");
    assert!(!owns(
        &source(
            &script,
            "<Child ref=\"child\" @click=\"$event?.focus()\" />"
        ),
        "$event?.focus"
    ));
    let script = format!("{IMPORTS}const child = useTemplateRef('child');");
    let scoped = source(&script, TAG).replace("<template>", "<template v-for=\"child in rows\">");
    assert!(!owns(&scoped, "child?.focus"));
}

#[test]
fn legacy_and_petite_template_scopes_cannot_claim_setup_refs() {
    let script = format!("{IMPORTS}const child = useTemplateRef('child');");
    for template in [
        r#"<Widget slot-scope="{ child }"><Child ref="child" @click="child?.focus()" /></Widget>"#,
        r#"<template scope="{ child }"><Child ref="child" @click="child?.focus()" /></template>"#,
        r#"<div v-scope="{ child: authored }"><Child ref="child" @click="child?.focus()" /></div>"#,
    ] {
        assert!(
            !owns(&source(&script, template), "child?.focus"),
            "{template}"
        );
    }
}

#[test]
fn runtime_builtin_names_cannot_claim_same_named_vue_imports() {
    for tag in [
        "Transition",
        "TransitionGroup",
        "KeepAlive",
        "Teleport",
        "Suspense",
        "BaseTransition",
        "Component",
    ] {
        let script = format!(
            "import {{ useTemplateRef }} from 'vue'; import {tag} from './Child.vue'; const child = useTemplateRef('child');"
        );
        let template = format!(r#"<{tag} ref="child" @click="child?.focus()" />"#);
        assert!(!owns(&source(&script, &template), "child?.focus"), "{tag}");
    }
}

#[test]
fn registry_selects_supported_template_grammar_before_ownership() {
    let script = format!("{IMPORTS}const child = useTemplateRef('child');");
    for language in ["", "html", "HTML"] {
        let input =
            source(&script, TAG).replace("<template>", &format!("<template lang=\"{language}\">"));
        assert!(owns(&input, "child?.focus"), "{language}");
    }
    for language in ["pug", "jade", "authored-unknown"] {
        let input =
            source(&script, TAG).replace("<template>", &format!("<template lang=\"{language}\">"));
        assert!(!owns(&input, "child?.focus"), "{language}");
    }
}
