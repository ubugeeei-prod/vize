use std::{fs, path::PathBuf};

use serde_json::json;

use super::super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
};

#[test]
fn direct_import_forwarded_by_plain_sfc_retains_generic_model_props() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec(&json!({
            "compilerOptions": {
                "strict": true, "noEmit": true, "skipLibCheck": true,
                "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler",
                "types": [], "lib": ["ES2022", "DOM"]
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "include": ["case.ts"]
        }))
        .unwrap(),
    )
    .unwrap();
    fs::write(
        project.join("external.ts"),
        r#"export declare const Radio: <T>(props: { value: T; modelValue?: T }) => import("vue").VNode;"#,
    )
    .unwrap();
    fs::write(
        project.join("RadioExport.vue"),
        "<script lang=\"ts\">\nimport { Radio } from './external';\nexport default Radio;\n</script>\n",
    )
    .unwrap();
    // Consumers such as Vue Test Utils prefer a constructor's $props when
    // given a value that is both callable and constructable.
    fs::write(
        project.join("case.ts"),
        r#"import RadioExport from "./RadioExport.vue";
type Props<T> = T extends abstract new (...args: any[]) => { $props: infer P }
  ? P : T extends (props: infer P) => unknown ? P : never;
const valid: Props<typeof RadioExport<string>> = { value: "a", modelValue: "b" };
const wrong: Props<typeof RadioExport<string>> = { value: "a", modelValue: 4 };
void [valid, wrong];
"#,
    )
    .unwrap();
    let output = check_project(&tsgo, project, "tsconfig.json");
    assert!(!output.status.success(), "{}", output_text(&output));
    assert_eq!(
        std::str::from_utf8(&output.stdout).unwrap().trim(),
        "case.ts(5,64): error TS2322: Type 'number' is not assignable to type 'string'.",
        "{}",
        output_text(&output)
    );
}
