//! A typed API v2 rule end to end: the `no-missing-keys` port from the SDK
//! README lints the vue-i18n reproduction through `vize lint`, and each
//! missing key is reported on its call across script and template.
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
    script: { call: true },
    sfc: { customBlock: true },
    ui: { interpolation: true, bind: true },
    vue: { directive: true },
  },
  run(ctx) {
    const known = new Set(ctx.options.keys);
    for (const node of ctx.nodes) {
      if (node.kind !== "sfc.custom-block" || node.name !== "i18n") continue;
      const attrs = Object.fromEntries(node.attributes);
      if ("src" in attrs || (attrs.lang && attrs.lang !== "json")) continue;
      const messages = JSON.parse(node.value);
      const locales = attrs.locale ? [messages] : Object.values(messages);
      for (const locale of locales)
        for (const key of Object.keys(locale)) known.add(key);
    }
    for (const node of ctx.nodes) {
      if (node.kind === "script.call" && (node.name === "t" || node.name === "$t")) {
        const key = node.firstStringArgument;
        if (key && !known.has(key)) ctx.report({ node, messageId: "missing", data: { key } });
      } else if (node.kind === "ui.interpolation") {
        for (const part of node.parts) {
          const key = part.dynamic ? keyOf(part.value) : undefined;
          if (key && !known.has(key))
            ctx.report({ node: part, messageId: "missing", data: { key } });
        }
      } else if (node.kind === "ui.bind" && node.value) {
        const key = keyOf(node.value);
        if (key && !known.has(key))
          ctx.report({ node, range: [0, node.value.length], messageId: "missing", data: { key } });
      } else if (node.kind === "vue.directive" && node.name === "t") {
        const key = /^'([^']+)'$/.exec(node.value ?? "")?.[1];
        if (key && !known.has(key)) ctx.report({ node, messageId: "missing", data: { key } });
      }
    }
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

fn lint(source: &str, locale: &str) -> Vec<Value> {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("locales")).unwrap();
    fs::write(dir.path().join("locales/en.json"), locale).unwrap();
    fs::write(dir.path().join("vite.config.mjs"), CONFIG).unwrap();
    fs::write(dir.path().join("Probe.vue"), source).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(dir.path())
        .env("VIZE_TEST_PLUGIN_SDK", repo("linter/plugin-sdk/v2.js"))
        .env("VIZE_CONFIG_CACHE", "0")
        .args(["lint", "Probe.vue", "--format", "json"])
        .output()
        .unwrap();
    let results: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&output.stderr)));
    results[0]["messages"]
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
        .collect()
}

#[test]
fn a_typed_rule_reports_each_missing_key_on_the_call_that_names_it() {
    let missing = |key: &str| {
        [
            "[vize:i18n/no-missing-keys] '",
            key,
            "' does not exist in localization messages.",
        ]
        .concat()
    };
    let expected = [
        json!([missing("script.missing"), 3, 15, 3, 34]),
        json!([missing("nested.missing"), 5, 10, 5, 29]),
        json!([missing("template.missing"), 10, 9, 10, 30]),
        json!([missing("attribute.missing"), 11, 14, 11, 36]),
        json!([missing("directive.missing"), 12, 6, 12, 31]),
    ];
    assert_eq!(lint(PROBE, LOCALE), expected);
    let mut without_locale = expected.to_vec();
    without_locale.push(json!([missing("known"), 13, 9, 13, 19]));
    assert_eq!(lint(PROBE, "{}"), without_locale);
    let mut without_block = expected.to_vec();
    without_block.push(json!([missing("blockKnown"), 13, 26, 13, 41]));
    let template = PROBE.split_once("<i18n").unwrap().0;
    assert_eq!(lint(template, LOCALE), without_block);
}
