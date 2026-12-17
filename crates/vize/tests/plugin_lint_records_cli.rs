//! A typed API v2 rule end to end: the `no-missing-keys` port from the SDK
//! README lints the vue-i18n reproduction through `vize lint`, and each
//! missing key is reported on the call that names it, including one call of
//! a shared interpolation run.
#![expect(clippy::disallowed_types, reason = "complete CLI process packets")]

use serde_json::{Value, json};
use std::{fs, path::Path, process::Command};

const PROBE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/plugin-interpolation-14869/Probe.vue.txt"
);
const LOCALE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/plugin-interpolation-14869/locales/en.json.txt"
);

const CONFIG: &str = r#"import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { defineRule, defineVizePlugin } = await import(pathToFileURL(process.env.VIZE_TEST_PLUGIN_SDK).href);
const keyOf = (expression) => /^\$?t\(\s*(['"])([^'"]+)\1\s*[,)]/.exec(expression)?.[2];
const noMissingKeys = defineRule({
  id: "no-missing-keys",
  defaultLevel: "error",
  messages: { missing: "'{key}' does not exist in localization messages." },
  options: { keys: [] },
  visit: {
    ui: {
      interpolation(node, ctx) {
        for (const part of node.parts) {
          const key = part.dynamic ? keyOf(part.value) : undefined;
          if (key && !ctx.options.keys.includes(key))
            ctx.report({ node: part, messageId: "missing", data: { key } });
        }
      },
      bind(node, ctx) {
        const key = node.value && keyOf(node.value);
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, range: [0, node.value.length], messageId: "missing", data: { key } });
      },
    },
    vue: {
      directive(node, ctx) {
        const key = node.name === "t" ? /^'([^']+)'$/.exec(node.value ?? "")?.[1] : undefined;
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, messageId: "missing", data: { key } });
      },
    },
  },
});
const i18n = defineVizePlugin({
  apiVersion: 2, stability: "experimental", name: "i18n", version: "0.1.0",
  setup(api, options) {
    api.lint.rule(noMissingKeys, { keys: options.keys });
  },
});
const keys = Object.keys(JSON.parse(readFileSync(new URL("./locales/en.json", import.meta.url), "utf8")));
export default { vue: { plugins: [i18n({ keys })] } };
"#;

fn repo(path: &str) -> String {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(path)
        .canonicalize()
        .unwrap()
        .to_string_lossy()
        .into_owned()
}

#[test]
fn a_typed_rule_reports_each_missing_key_on_the_call_that_names_it() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("locales")).unwrap();
    fs::write(dir.path().join("locales/en.json"), LOCALE).unwrap();
    fs::write(dir.path().join("vite.config.mjs"), CONFIG).unwrap();
    fs::write(dir.path().join("Probe.vue"), PROBE).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(dir.path())
        .env("VIZE_TEST_PLUGIN_SDK", repo("npm/plugin-sdk/v2.js"))
        .env("VIZE_CONFIG_CACHE", "0")
        .args(["lint", "Probe.vue", "--format", "json"])
        .output()
        .unwrap();
    let results: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&output.stderr)));
    let found: Vec<Value> = results[0]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|message| message["ruleId"] == "i18n/no-missing-keys")
        .map(|message| {
            json!([
                message["message"],
                message["line"],
                message["column"],
                message["endLine"],
                message["endColumn"],
            ])
        })
        .collect();
    let missing = |key: &str| {
        [
            "[vize:i18n/no-missing-keys] '",
            key,
            "' does not exist in localization messages.",
        ]
        .concat()
    };
    assert_eq!(
        found,
        [
            json!([missing("template.missing"), 10, 9, 10, 30]),
            json!([missing("attribute.missing"), 11, 14, 11, 36]),
            json!([missing("directive.missing"), 12, 6, 12, 31]),
            json!([missing("blockKnown"), 13, 26, 13, 41]),
        ]
    );
}
