//! The SDK's record declarations are rendered from [`RECORDS`] and pinned
//! here, together with every other list of public record kinds.
//!
//! `VIZE_UPDATE_PLUGIN_RECORDS=1` rewrites the SDK files instead of failing.

#![expect(
    clippy::disallowed_types,
    reason = "test-only rendering into std strings"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "test-only rendering into std strings"
)]

use super::{FieldType, RECORDS};

const HEADER: &str =
    "// DO NOT EDIT. Generated from crates/vize_patina/src/plugin_batch/records.rs.
// Run `VIZE_UPDATE_PLUGIN_RECORDS=1 cargo test -p vize_patina plugin_batch::records` to update it.
";

const SHARED_TYPES: &str = r#"
/** One static attribute as authored: its name and its value, `null` when it has none. */
export type StaticAttribute = readonly [name: string, value: string | null];

/** The authored text of a `v-for`'s alias positions. */
export interface ForAlias {
  /** The item alias. */
  readonly value: string;
  /** The second alias (Vue's key position), `null` when absent. */
  readonly key: string | null;
  /** The third alias (the index position), `null` when absent. */
  readonly index: string | null;
}

/** One mustache of an interpolation run. A report or fix on it covers its trimmed expression. */
export interface InterpolationExpressionPart {
  readonly dynamic: true;
  /** The trimmed expression between the braces. */
  readonly value: string;
}

/** Static text between the mustaches of an interpolation run. A report or fix on it covers the authored text. */
export interface InterpolationTextPart {
  readonly dynamic: false;
  /** The text as Vue renders it: entities decoded, whitespace condensed. */
  readonly value: string;
}

/** One part of an interpolation run, in document order. */
export type InterpolationPart = InterpolationExpressionPart | InterpolationTextPart;
"#;

fn namespaces() -> Vec<&'static str> {
    let mut found: Vec<&'static str> = Vec::new();
    for record in RECORDS {
        let namespace = record
            .kind
            .split_once('.')
            .map_or(record.kind, |(ns, _)| ns);
        if !found.contains(&namespace) {
            found.push(namespace);
        }
    }
    found
}

fn in_namespace(namespace: &str) -> impl Iterator<Item = &'static super::RecordSchema> + '_ {
    RECORDS.iter().filter(move |record| {
        record
            .kind
            .split_once('.')
            .is_some_and(|(ns, _)| ns == namespace)
    })
}

fn declarations() -> String {
    let mut out = String::from(HEADER);
    out.push_str(SHARED_TYPES);
    out.push_str("\n/** Kind-specific fields of every public template record. */\n");
    out.push_str("export interface RecordFields {\n");
    for record in RECORDS {
        out.push_str(&format!("  /** {} */\n", record.doc));
        if record.fields.is_empty() {
            out.push_str(&format!("  readonly \"{}\": {{}};\n", record.kind));
            continue;
        }
        out.push_str(&format!("  readonly \"{}\": {{\n", record.kind));
        for field in record.fields {
            out.push_str(&format!("    /** {} */\n", field.doc));
            out.push_str(&format!(
                "    readonly {}{}: {};\n",
                field.ty.key(),
                if field.required { "" } else { "?" },
                field.ty.typescript()
            ));
        }
        out.push_str("  };\n");
    }
    out.push_str(
        "}\n\n/** Visitor keys: each namespace maps a camelCase key to its record kind. */\n",
    );
    out.push_str("export interface RecordKeys {\n");
    for namespace in namespaces() {
        out.push_str(&format!("  readonly {namespace}: {{\n"));
        for record in in_namespace(namespace) {
            out.push_str(&format!(
                "    readonly {}: \"{}\";\n",
                record.key, record.kind
            ));
        }
        out.push_str("  };\n");
    }
    out.push_str("}\n");
    out
}

fn module() -> String {
    let mut out = String::from(HEADER);
    out.push_str(
        "\n/** Visitor keys: each namespace maps a camelCase key to its record kind. */\n",
    );
    out.push_str("export const RECORD_KEYS = Object.freeze({\n");
    for namespace in namespaces() {
        out.push_str(&format!("  {namespace}: Object.freeze({{\n"));
        for record in in_namespace(namespace) {
            out.push_str(&format!("    {}: \"{}\",\n", record.key, record.kind));
        }
        out.push_str("  }),\n");
    }
    out.push_str("});\n");
    out
}

fn pinned(relative: &str, rendered: &str) {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(relative);
    if std::env::var("VIZE_UPDATE_PLUGIN_RECORDS").as_deref() == Ok("1") {
        std::fs::write(&path, rendered).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap();
    assert_eq!(
        committed, rendered,
        "{relative} drifted from the record schema; rerun with VIZE_UPDATE_PLUGIN_RECORDS=1"
    );
}

#[test]
fn sdk_record_declarations_are_rendered_from_the_schema() {
    pinned("npm/plugin-sdk/v2-records.d.ts", &declarations());
    pinned("npm/plugin-sdk/v2-records.js", &module());
}

#[test]
fn every_kind_list_is_the_schema_kind_list() {
    let kinds: Vec<&str> = RECORDS.iter().map(|record| record.kind).collect();
    assert_eq!(kinds, crate::plugin_batch::batch::NODE_KINDS);
    let registry: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../vize_carton/src/config/loader/plugin-registry.json"
    ))
    .unwrap();
    let registered: Vec<&str> = registry["recordKinds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|kind| kind.as_str().unwrap())
        .collect();
    assert_eq!(kinds, registered);
    for record in RECORDS {
        let mut keys: Vec<&str> = record.fields.iter().map(|field| field.ty.key()).collect();
        let count = keys.len();
        keys.dedup();
        assert_eq!(keys.len(), count, "{} repeats a field", record.kind);
        assert_eq!(
            record
                .fields
                .iter()
                .any(|field| field.ty == FieldType::Parts),
            record.kind == "ui.interpolation"
        );
    }
}

/// Every record of a varied corpus matches its schema exactly: required
/// fields present, no field outside the schema.
#[test]
fn records_of_a_varied_corpus_match_their_schema() {
    let sources = [
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/plugin-interpolation-14869/Probe.vue.txt"
        )),
        r#"<template>
  <div id="a" class="b" :title="t" @click="go" v-model="m" v-focus.lazy="x" v-show="s" v-once v-cloak>
    <Comp v-for="(item, key, index) in items" :key="key" v-slot:head="{ row }" v-memo="[a]" v-html="h">
      <template #default="props">Hello {{ name }} &amp; {{ other }}</template>
    </Comp>
    <slot name="s" :x="1"><!-- c --></slot>
    <slot :name="dynamic" />
    <p v-if="a">x</p><p v-else-if="b" v-text="t" /><p v-else>z</p>
    <input :[key]="v" v-bind="obj" v-on="handlers" @[event]="h" v-model:title="t" />
  </div>
</template>"#,
    ];
    for source in sources {
        let document =
            crate::plugin_batch::document::PluginDocument::build(source, "C.vue").unwrap();
        for node in &document.nodes {
            let Some(schema) = super::schema(node.kind) else {
                continue;
            };
            let record = serde_json::to_value(super::V2Record {
                document: &document,
                node,
            })
            .unwrap();
            let members: Vec<&str> = record
                .as_object()
                .unwrap()
                .keys()
                .map(String::as_str)
                .filter(|key| !["id", "parent", "kind"].contains(key))
                .collect();
            for member in &members {
                assert!(
                    schema.fields.iter().any(|field| field.ty.key() == *member),
                    "{} carries `{member}` outside its schema",
                    node.kind
                );
            }
        }
    }
}
